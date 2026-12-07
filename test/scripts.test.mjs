import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aggregate, trend } from '../scripts/findings.mjs';
import { calibrate } from '../scripts/calibration.mjs';
import { parseSeries, evaluate, westernElectric } from '../scripts/bands.mjs';
import { scoreRun, score, listExamples } from '../scripts/review-evals.mjs';
import { parseYaml, globToRegExp, matchesAny, readJsonl } from '../scripts/lib/common.mjs';

test('findings: recurring and deterministic gives push-left:hook, mostly dismissed gives do-not-report', () => {
  const rows = aggregate(readJsonl('examples/findings.jsonl'));
  const by = Object.fromEntries(rows.map((r) => [r.rule, r.recommendation]));
  assert.equal(by['unhandled-error'], 'push-left:hook');
  assert.equal(by['naming'], 'do-not-report');
  assert.equal(by['missing-test'], 'push-left:CLAUDE.md');
  assert.equal(by['sql-injection'], 'keep-in-review');
  const t = trend(readJsonl('examples/findings.jsonl'), 30, new Date('2026-08-27'));
  assert.equal(t.direction, 'down');
});

test('calibration: stages per path class, critical never trusted', () => {
  const rows = calibrate(readJsonl('examples/calibration.jsonl'), JSON.parse(readFileSync('.claude/sdlc.json', 'utf8')).review);
  const by = Object.fromEntries(rows.map((r) => [r.path_class, r.stage]));
  assert.equal(by['low-risk'], 'trusted');
  assert.equal(by['standard'], 'paired');
  assert.notEqual(by['critical'], 'trusted');
  const perfect = calibrate(Array.from({ length: 60 }, (_, i) => ({ pr: i, path_class: 'critical', claude: ['a'], dismissed: [], missed: [] })));
  assert.equal(perfect[0].stage, 'paired');
});

test('bands: Western Electric rules and tiers', () => {
  const flat = Array(30).fill(10);
  assert.equal(westernElectric([10, 10, 10], 10, 0).level, 0);
  assert.equal(westernElectric([10, 10, 14], 10, 1).level, 3);
  assert.equal(westernElectric([10, 12.5, 12.5], 10, 1).level, 2);
  assert.equal(westernElectric([11.5, 11.5, 11.5, 11.5, 10], 10, 1).level, 1);
  const bands = parseYaml(readFileSync('templates/bands.yaml', 'utf8'));
  const r = evaluate(parseSeries(readFileSync('examples/metrics.csv', 'utf8')), bands);
  assert.equal(r.sigma_level, 3);
  assert.equal(r.tier.action, 'propose');
  const quiet = evaluate(parseSeries(readFileSync('examples/metrics.csv', 'utf8')), bands, 3);
  assert.equal(quiet.band_needs_human_review, true);
  assert.throws(() => evaluate(flat.slice(0, 5).map((v, i) => ({ ts: String(i), value: v })), bands));
});

test('review evals: scoring and bands', () => {
  assert.equal(scoreRun({ must_flag: ['a'], must_not_flag: ['b'] }, { findings: [{ rule: 'a' }] }).pass, true);
  assert.equal(scoreRun({ must_flag: ['a'], must_not_flag: ['b'] }, { findings: [{ rule: 'a' }, { rule: 'b' }] }).pass, false);
  // only the four examples that ship with the kit: /lessons adds more
  const res = score(listExamples('review-examples').filter((e) => /^00[1-4]-/.test(e.name)), 'examples/runs', { pass: 0.9, warn: 0.7 });
  assert.equal(res.rows.length, 4);
  assert.equal(res.status, 'warn');
});

test('yaml subset parser and globs', () => {
  const y = parseYaml('a: 1\nb:\n  c: "x"\n  d: [1, 2]\nlist:\n  - k: v\n    n: 2\n  - k: w\n');
  assert.deepEqual(y, { a: 1, b: { c: 'x', d: [1, 2] }, list: [{ k: 'v', n: 2 }, { k: 'w' }] });
  assert.ok(globToRegExp('infra/prod/**').test('infra/prod/x/main.tf'));
  assert.ok(globToRegExp('**/*.test.*').test('test/a/b.test.js'));
  assert.ok(!globToRegExp('src/**').test('test/x.js'));
});

test('path matching: secrets by name anywhere, directory globs by path only', () => {
  // a pattern without a slash matches the file name in any directory, which is why it is useful for secrets
  assert.ok(matchesAny('services/api/.env', ['.env']));
  assert.ok(matchesAny('a/b/key.pem', ['**/*.pem']));
  // a glob that names a directory can only match a full path, because a file name alone contains no "/"
  assert.ok(matchesAny('test/a.test.js', ['test/**']));
  assert.ok(!matchesAny('src/fixtures/test', ['test/**']));
  assert.ok(!matchesAny('src/migrations/run.js', ['migrations/**']));
});

test('code-review regressions: parseArgs booleans, inferKind paths, autolinks, WE sides', async () => {
  const { parseArgs } = await import('../scripts/lib/common.mjs');
  // --json must not take the first file as its value (the pre-commit hook passes exactly these arguments)
  const a = parseArgs(['--json', 'intent/a.md', 'spec/b.md'], { boolean: ['json'] });
  assert.equal(a.json, true);
  assert.deepEqual(a._, ['intent/a.md', 'spec/b.md']);
  // the kind must be inferred from the paths relative to the root that every caller passes
  const { inferKind, check } = await import('../scripts/check-spec.mjs');
  assert.equal(inferKind('intent/x.md', '# Order export'), 'intent');
  assert.equal(inferKind('plan/x.md', '# Whatever title'), 'plan');
  // an autolink in angle brackets is prose, not a placeholder
  const spec = readFileSync('spec/order-export.md', 'utf8').replace('## Problem\n', '## Problem\nTicket: <https://tickets.example.com/42>\n');
  assert.ok(!check('spec/x.md', spec, { checkLinks: false }).findings.some((f) => f.id === 'C2'), 'autolink flagged as placeholder');
  // Western Electric runs count one side of the mean: +2.5 sigma then -2.5 sigma is oscillation, not a signal
  assert.equal(westernElectric([12.5, 7.5, 10], 10, 1, 'both').level, 0);
  assert.equal(westernElectric([10, 12.5, 12.5], 10, 1, 'both').level, 2);
});

test('bands: the baseline may not contain the points it judges', () => {
  const bands = parseYaml(readFileSync('templates/bands.yaml', 'utf8'));
  const series = (n) => Array.from({ length: n }, (_, i) => ({ ts: String(i), value: 10 }));
  // baseline_window 30 + eval_window 8: 37 points overlap, 38 do not
  assert.throws(() => evaluate(series(37), bands), /do not overlap/);
  assert.doesNotThrow(() => evaluate(series(38), bands));
});

test('entry points run from a path with a space and an accent', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const p = await import('node:path');
  const { copyTree, removeTree } = await import('../scripts/lib/common.mjs');
  const base = mkdtempSync(p.join(tmpdir(), 'kit path-'));
  const dir = p.join(base, 'D\u00e9veloppement kit');
  try {
    for (const e of ['scripts', 'spec', 'intent', 'examples']) copyTree(e, p.join(dir, e));
    const script = p.join(dir, 'scripts/check-spec.mjs');
    // Say which half failed: the copy into the folder, or the script started from it.
    assert.ok(existsSync(script), `the copy did not arrive in ${dir}: the fault is in the copy, not in the entry point`);
    const r = spawnSync(process.execPath, [script, 'examples/spec-draft-bad.md'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 1, `the bad draft must FAIL with exit 1 (exit 0 means main() did not run). status: ${r.status}, error: ${r.error?.message ?? 'none'}, stderr: ${r.stderr}`);
    assert.match(r.stdout, /FAIL/, `no FAIL line on stdout. stderr: ${r.stderr}`);
    // a folder is never copied into itself, which would not end
    assert.throws(() => copyTree(dir, p.join(dir, 'scripts', 'copy')), /lies inside/);
    removeTree(p.join(dir, 'scripts'));
    assert.ok(!existsSync(script) && existsSync(p.join(dir, 'spec')));
  } finally {
    // A virus scanner or an indexer may still hold a file on Windows. A temp folder left behind is not a fault of the kit.
    try { removeTree(base); } catch { /* left for the system's own clean-up */ }
  }
});

test('demo.mjs leaves an existing folder alone: its own sandbox without --reset, any other folder always', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const p = await import('node:path');
  const dir = mkdtempSync(p.join(tmpdir(), 'demo-'));
  const demo = (...flags) => spawnSync(process.execPath, ['scripts/demo.mjs', '--dir', dir, ...flags], { encoding: 'utf8' });
  try {
    writeFileSync(p.join(dir, 'my-work.md'), 'not committed');
    const other = demo('--reset');
    assert.equal(other.status, 2, other.stderr);
    // these tests also run in the sandbox, where the copy of the script refuses to start at all
    if (existsSync('.git/SANDBOX')) return assert.match(other.stderr, /inside the sandbox/);
    assert.match(other.stderr, /not a sandbox that this script built/);
    mkdirSync(p.join(dir, '.git'));
    writeFileSync(p.join(dir, '.git', 'SANDBOX'), '');
    const ours = demo();
    assert.equal(ours.status, 2, ours.stderr);
    assert.match(ours.stderr, /nothing was changed.*\n.*--reset/);
    assert.ok(existsSync(p.join(dir, 'my-work.md')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('gate.mjs records a decision, refuses an artifact that is not ready, and works without sed', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, rmSync, readFileSync, writeFileSync } = await import('node:fs');
  const { copyTree } = await import('../scripts/lib/common.mjs');
  const { tmpdir } = await import('node:os');
  const p = await import('node:path');
  const dir = mkdtempSync(p.join(tmpdir(), 'gate-'));
  const g = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  const gate = (args) => spawnSync(process.execPath, [p.join(dir, 'scripts/gate.mjs'), ...args], { cwd: dir, encoding: 'utf8' });
  try {
    for (const e of ['scripts', 'spec', 'intent', 'plan', 'package.json']) copyTree(e, p.join(dir, e));
    g(['init', '-q', '-b', 'main']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't']); g(['config', 'commit.gpgsign', 'false']);
    g(['add', '-A']); g(['commit', '-q', '-m', 'seed']);
    // a named person is required
    assert.equal(gate(['accept-intent', 'record-refund']).status, 1);
    // accepting writes one line and commits it
    const ok = gate(['accept-intent', 'record-refund', '--by', 'claire', '--date', '2026-09-17']);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(readFileSync(p.join(dir, 'intent/record-refund.md'), 'utf8'), /## Decision\naccepted by @claire on 2026-09-17/);
    assert.match(g(['log', '-1', '--format=%s']).stdout, /intent: record-refund accepted by @claire/);
    // a spec whose fresh-agent box is not ticked cannot be approved
    const spec = p.join(dir, 'spec/order-export.md');
    writeFileSync(spec, readFileSync(spec, 'utf8').replace(/- \[x\] spec-critic/, '- [ ] spec-critic').replace(/## Approval\n.*\n?/, '## Approval\npending\n'));
    g(['commit', '-qam', 'unready']);
    const no = gate(['approve-spec', 'order-export', '--by', 'jean']);
    assert.equal(no.status, 1);
    assert.match(no.stderr, /S7/);
    assert.match(readFileSync(spec, 'utf8'), /## Approval\npending/);
    // closing an intent that a signal opened counts as one dismissal of that metric
    copyTree(p.join(dir, 'intent/record-refund.md'), p.join(dir, 'intent/2026-09-17-p95_latency_ms.md'));
    assert.equal(gate(['close-intent', '2026-09-17-p95_latency_ms', '--by', 'claire', '--reason', 'noise']).status, 0);
    assert.equal(gate(['close-intent', '2026-09-17-p95_latency_ms', '--by', 'claire', '--reason', 'noise']).status, 1); // nothing new to commit, so nothing is counted
    assert.equal(JSON.parse(readFileSync(p.join(dir, '.sdlc/state/dismissals.json'), 'utf8')).p95_latency_ms, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('gate.mjs accepts a plan only on the spec as it was last approved', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, cpSync, rmSync, readFileSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const p = await import('node:path');
  const dir = mkdtempSync(p.join(tmpdir(), 'gate-spec-'));
  const git = (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  const gate = (action) => spawnSync(process.execPath, [p.join(dir, 'scripts/gate.mjs'), action, 'order-export', '--by', 'jean', '--date', '2026-09-17'], { cwd: dir, encoding: 'utf8' });
  const refused = () => {
    const head = git('rev-parse', 'HEAD').stdout;
    const r = gate('accept-plan');
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /approve-spec order-export/);
    assert.equal(git('rev-parse', 'HEAD').stdout, head, 'a refusal records nothing');
  };
  const approveAndAccept = () => {
    for (const action of ['approve-spec', 'accept-plan']) { const r = gate(action); assert.equal(r.status, 0, r.stderr); }
  };
  try {
    for (const e of ['scripts', 'spec', 'plan', 'package.json']) cpSync(e, p.join(dir, e), { recursive: true });
    git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'commit.gpgsign', 'false'); git('config', 'core.autocrlf', 'false');
    git('add', '-A'); git('commit', '-q', '-m', 'seed');
    refused(); // the Approval line alone is not a recorded approval
    git('commit', '-q', '--allow-empty', '-m', 'spec: order-export-v2 approved by @jean');
    refused(); // another spec's approval does not count
    approveAndAccept();
    const spec = p.join(dir, 'spec/order-export.md');
    const edit = () => writeFileSync(spec, readFileSync(spec, 'utf8').replace('## Out of scope', '<!-- changed -->\n## Out of scope'));
    edit();
    refused(); // an edit that is not committed
    git('commit', '-qam', 'spec: change');
    refused(); // a committed edit
    approveAndAccept(); // the remedy works on the same date, when the Approval line does not change
    const approved = readFileSync(spec);
    edit();
    git('add', 'spec/order-export.md');
    writeFileSync(spec, approved);
    refused(); // a staged edit, which the acceptance commit would carry
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('calibration and findings say so plainly when there is no history yet', async () => {
  const { spawnSync } = await import('node:child_process');
  for (const script of ['scripts/calibration.mjs', 'scripts/findings.mjs']) {
    const r = spawnSync(process.execPath, [script, '.sdlc/state/does-not-exist.jsonl'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^No (calibration history|findings recorded) yet/);
    assert.equal(r.stderr, '');
  }
});

test('a signature may contain accents', async () => {
  const { setSection } = await import('../scripts/gate.mjs');
  const { check } = await import('../scripts/check-spec.mjs');
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const intent = readFileSync(fileURLToPath(new URL('../intent/order-export.md', import.meta.url)), 'utf8');
  const signed = setSection(intent, 'Decision', 'accepted by @po-l\u00e9a on 2026-12-11');
  const res = check('intent/x.md', signed, { kind: 'intent', stage: 'draft', checkLinks: false });
  assert.deepEqual(res.findings.filter((f) => f.severity === 'blocking'), []);
});
