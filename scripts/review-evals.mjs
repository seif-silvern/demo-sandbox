#!/usr/bin/env node
// Evals for the review configuration (REVIEW.md and the reviewer agent).
//
// Each folder under review-examples/ is one eval: a small diff and the expected verdict
// ("must flag X, must not flag Y"). An agent is not deterministic, so an eval is scored over
// N runs and reported as a pass rate compared with two thresholds (pass and warn). A single run
// never decides the result. Runs are JSON files: runs/<example>/<n>.json with {"findings":[{"rule":...}]}.
//
//   node scripts/review-evals.mjs score [--examples review-examples] [--runs examples/runs] [--json]
//   node scripts/review-evals.mjs run --claude [--n 3] [--examples review-examples] [--runs .sdlc/state/runs]
//       (`run` invokes `claude -p` with the reviewer agent on each example, N times, and stores the runs)
//
// CI runs `score` whenever REVIEW.md, CLAUDE.md, .claude/agents or .claude/skills change
//. A dismissed finding becomes a must_not_flag entry, and a
// miss becomes a new example. The set of examples is both the eval suite and the teaching material.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readJson, loadConfig, findRoot, parseArgs, table, walk, isMain } from './lib/common.mjs';

export function listExamples(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'expected.json')))
    .map((e) => ({ name: e.name, dir: path.join(dir, e.name), expected: readJson(path.join(dir, e.name, 'expected.json')) }));
}

export function scoreRun(expected, run) {
  const rules = new Set((run.findings || []).map((f) => f.rule));
  const missing = (expected.must_flag || []).filter((r) => !rules.has(r));
  const forbidden = (expected.must_not_flag || []).filter((r) => rules.has(r));
  return { pass: missing.length === 0 && forbidden.length === 0, missing, forbidden };
}

export function score(examples, runsDir, bands = { pass: 0.9, warn: 0.7 }) {
  const rows = examples.map((ex) => {
    const dir = path.join(runsDir, ex.name);
    const runs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
    const results = runs.map((f) => scoreRun(ex.expected, readJson(path.join(dir, f))));
    const passes = results.filter((r) => r.pass).length;
    const rate = runs.length ? passes / runs.length : 0;
    const status = !runs.length ? 'no-runs' : rate >= bands.pass ? 'pass' : rate >= bands.warn ? 'warn' : 'fail';
    const detail = results.filter((r) => !r.pass).map((r) => [...r.missing.map((m) => `missed ${m}`), ...r.forbidden.map((m) => `flagged ${m}`)].join(', '));
    return { name: ex.name, runs: runs.length, passes, rate, status, detail: [...new Set(detail)].join(' | ') };
  });
  const scored = rows.filter((r) => r.runs);
  const overall = scored.length ? scored.reduce((a, r) => a + r.rate, 0) / scored.length : 0;
  return { rows, overall, status: !scored.length ? 'no-runs' : overall >= bands.pass ? 'pass' : overall >= bands.warn ? 'warn' : 'fail' };
}

function runWithClaude(examples, runsDir, n, root) {
  for (const ex of examples) {
    const diff = fs.readFileSync(path.join(ex.dir, 'diff.patch'), 'utf8');
    const prompt = `You are the reviewer agent defined in .claude/agents/reviewer.md. Apply REVIEW.md to the diff below and answer ONLY with JSON: {"findings":[{"rule":"<rule id from REVIEW.md>","severity":"Important|Nit","file":"...","line":0,"rationale":"..."}]}\n\n<diff>\n${diff}\n</diff>`;
    fs.mkdirSync(path.join(runsDir, ex.name), { recursive: true });
    for (let i = 1; i <= n; i++) {
      // A shell is used on Windows because `claude` is installed there as a .cmd shim, which spawnSync cannot start directly.
      const r = spawnSync('claude', ['-p', prompt, '--output-format', 'json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24, shell: process.platform === 'win32' });
      if (r.error || r.status !== 0) {
        console.error(`claude -p failed for ${ex.name} run ${i}: ${r.error?.message || r.stderr}`);
        process.exit(1);
      }
      let out = r.stdout;
      try {
        const env = JSON.parse(out);
        out = env.result ?? out;
      } catch {}
      const m = String(out).match(/\{[\s\S]*\}/);
      fs.writeFileSync(path.join(runsDir, ex.name, `${String(i).padStart(2, '0')}.json`), m ? m[0] : '{"findings":[]}');
      console.log(`${ex.name} run ${i}: stored`);
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['json', 'claude'] });
  const cmd = args._[0] || 'score';
  const root = findRoot();
  const cfg = loadConfig(root).evals || {};
  const examplesDir = path.resolve(root, args.examples || 'review-examples');
  // `run` writes real model output. By default it is stored with the other runtime state, so it never
  // overwrites the hand-written example runs that `score` reads by default.
  const runsDir = path.resolve(root, args.runs || (cmd === 'run' ? '.sdlc/state/runs' : cfg.runsDir || 'examples/runs'));
  const examples = listExamples(examplesDir);
  if (!examples.length) {
    console.error(`no examples with expected.json under ${examplesDir}`);
    process.exit(2);
  }
  if (cmd === 'run') {
    if (!args.claude) {
      console.error('run needs --claude (it invokes the `claude` CLI); otherwise put run JSON files under the runs dir and use `score`');
      process.exit(2);
    }
    runWithClaude(examples, runsDir, Number(args.n || cfg.runsPerExample || 3), root);
    console.log(`\nscore these runs with: node scripts/review-evals.mjs score --runs ${path.relative(root, runsDir)}`);
    return;
  }
  const bands = { pass: cfg.passBand ?? 0.9, warn: cfg.warnBand ?? 0.7 };
  const res = score(examples, runsDir, bands);
  if (args.json) console.log(JSON.stringify(res, null, 2));
  else {
    console.log(table(res.rows.map((r) => [r.name, r.runs, r.passes, `${Math.round(r.rate * 100)}%`, r.status, r.detail]), ['example', 'runs', 'passes', 'pass rate', 'status', 'failures']));
    console.log(`\noverall pass rate ${Math.round(res.overall * 100)}%, status: ${res.status} (bands: pass >= ${bands.pass * 100}%, warn >= ${bands.warn * 100}%)`);
  }
  // "no runs" is not a pass. A policy change that reaches CI without any eval run must fail with an
  // error message, so that it cannot merge when nothing was checked.
  const unscored = res.rows.filter((r) => r.status === 'no-runs');
  if (unscored.length) console.error(`no runs for: ${unscored.map((r) => r.name).join(', ')}. Produce them (\`run --claude\`) or put run files under the runs dir.`);
  process.exit(res.status === 'fail' || res.status === 'no-runs' || unscored.length ? 1 : 0);
}

if (isMain(import.meta.url)) main();
