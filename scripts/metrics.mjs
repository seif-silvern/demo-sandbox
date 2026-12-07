#!/usr/bin/env node
// Metrics for the artifact chain, computed from the git history. Nothing new has to be recorded:
// the commit timestamps are enough.
//
// For every intent/<slug>.md:
//   intent to spec delay      first commit of intent/<slug>.md to first commit of spec/<slug>.md
//   spec to plan delay        first commit of spec to first commit of plan
//   spec rework               commits touching spec/<slug>.md AFTER the first plan commit
//                             (lagging metric: a high count means specs were approved before they were ready)
//   status                    intent-only | specced | planned
// Usage: node scripts/metrics.mjs [--json] [--root .]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs, table, isMain } from './lib/common.mjs';

function git(root, ...args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

export function commitTimes(root, file) {
  const out = git(root, 'log', '--format=%ct', '--', file);
  return out ? out.split('\n').map(Number).sort((a, b) => a - b) : [];
}

export function chainMetrics(root) {
  const intentDir = path.join(root, 'intent');
  if (!fs.existsSync(intentDir)) return [];
  const rows = [];
  for (const f of fs.readdirSync(intentDir).filter((n) => n.endsWith('.md') && !n.startsWith('_') && n !== 'README.md')) {
    const slug = f.replace(/\.md$/, '');
    const intentT = commitTimes(root, `intent/${f}`);
    const specT = commitTimes(root, `spec/${f}`);
    const planT = commitTimes(root, `plan/${f}`);
    const firstPlan = planT[0];
    const hours = (a, b) => (a && b ? +((b - a) / 3600).toFixed(1) : null);
    rows.push({
      slug,
      status: planT.length ? 'planned' : specT.length ? 'specced' : 'intent-only',
      intent_to_spec_h: hours(intentT[0], specT[0]),
      spec_to_plan_h: hours(specT[0], firstPlan),
      spec_rework: firstPlan ? specT.filter((t) => t > firstPlan).length : 0,
      spec_commits: specT.length,
    });
  }
  return rows;
}

function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['json'] });
  const root = path.resolve(args.root || '.');
  if (spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root }).status !== 0) {
    console.error(`${root} is not a git repository; the chain metrics read commit timestamps. Run "npm run demo" for a sandbox with history.`);
    process.exit(2);
  }
  const rows = chainMetrics(root);
  if (args.json) return console.log(JSON.stringify(rows, null, 2));
  if (!rows.length) return console.log('no intent/*.md found');
  console.log(table(rows.map((r) => [r.slug, r.status, r.intent_to_spec_h ?? '-', r.spec_to_plan_h ?? '-', r.spec_commits, r.spec_rework]),
    ['intent', 'status', 'intent to spec (h)', 'spec to plan (h)', 'spec commits', 'spec rework after plan']));
  console.log('\nLeading metric: delay from intent to spec. Lagging metric: spec rework after the first plan (it should fall towards zero as specs get better before they are approved).');
}

if (isMain(import.meta.url)) main();
