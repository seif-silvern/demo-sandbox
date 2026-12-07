#!/usr/bin/env node
// Review-autonomy calibration: shadow, then paired, then trusted, per path class.
//
// Approval is never automated: a code owner approves through branch protection at
// every stage. What changes from one stage to the next is how much a human READS. This script
// computes three calibration rates per path class and says which stage the evidence supports.
//   false-positive rate  = findings humans dismissed / findings Claude raised
//   miss rate            = issues humans found that Claude missed, per PR
//   agreement            = accepted findings / (accepted + dismissed + missed)
//
// Record shape (one per reviewed PR, see examples/calibration.jsonl):
//   {"pr":101,"date":"2026-08-02","path_class":"low-risk","claude":["f1","f2"],"dismissed":["f2"],"missed":[]}
//
// Stages (thresholds under the "review" key of .claude/sdlc.json):
//   shadow:  Claude reviews alongside humans, and humans read the whole diff. This is the default.
//   paired:  humans read Claude's summary and risk call first, then the diff.
//   trusted: on this path class, humans read the summary and the risk call, and the diff only on demand.
//            Path classes listed in review.neverTrusted (auth, payments, migrations...) never reach trusted.
// Usage: node scripts/calibration.mjs <calibration.jsonl> [--json]
import fs from 'node:fs';
import path from 'node:path';
import { readJsonl, loadConfig, findRoot, parseArgs, table, isMain } from './lib/common.mjs';

const DEFAULTS = {
  window: 50,
  paired: { minPrs: 20, maxFpRate: 0.25, maxMissRate: 0.15 },
  trusted: { minPrs: 50, maxFpRate: 0.1, maxMissRate: 0.02 },
  neverTrusted: ['critical'],
};

export function calibrate(records, cfg = {}) {
  const c = { ...DEFAULTS, ...cfg, paired: { ...DEFAULTS.paired, ...(cfg.paired || {}) }, trusted: { ...DEFAULTS.trusted, ...(cfg.trusted || {}) } };
  const byClass = new Map();
  const sorted = [...records].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const r of sorted) {
    const cls = r.path_class || 'standard';
    const e = byClass.get(cls) || { path_class: cls, prs: [] };
    e.prs.push(r);
    byClass.set(cls, e);
  }
  const out = [];
  for (const e of byClass.values()) {
    const win = e.prs.slice(-c.window);
    let raised = 0, dismissed = 0, missed = 0;
    for (const r of win) {
      raised += (r.claude || []).length;
      dismissed += (r.dismissed || []).length;
      missed += (r.missed || []).length;
    }
    const accepted = raised - dismissed;
    const fpRate = raised ? dismissed / raised : 0;
    const missRate = win.length ? missed / win.length : 0;
    const agreement = accepted + dismissed + missed ? accepted / (accepted + dismissed + missed) : 0;
    let stage = 'shadow';
    let next = '';
    const meets = (t) => win.length >= t.minPrs && fpRate <= t.maxFpRate && missRate <= t.maxMissRate;
    if (c.neverTrusted.includes(e.path_class)) {
      stage = meets(c.paired) ? 'paired' : 'shadow';
      next = 'this path class never reaches the trusted stage: a person still reads the diff line by line';
    } else if (meets(c.trusted)) {
      stage = 'trusted';
      next = 'keep sampling: 1 in 10 PRs that pass their checks gets a full read, and every miss counts in the window';
    } else if (meets(c.paired)) {
      stage = 'paired';
      next = `trusted needs at least ${c.trusted.minPrs} PRs, FP rate at most ${c.trusted.maxFpRate * 100}%, misses at most ${c.trusted.maxMissRate} per PR`;
    } else {
      next = `paired needs at least ${c.paired.minPrs} PRs, FP rate at most ${c.paired.maxFpRate * 100}%, misses at most ${c.paired.maxMissRate} per PR`;
    }
    out.push({ path_class: e.path_class, prs: win.length, raised, dismissed, missed, fpRate, missRate, agreement, stage, next });
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['json'] });
  const file = args._[0];
  if (!file) {
    console.error('usage: calibration.mjs <calibration.jsonl> [--json]');
    process.exit(2);
  }
  // A new repository has no calibration history yet. That is the normal starting state, not an error:
  // say so plainly instead of failing with a stack trace the first time /review runs.
  if (!fs.existsSync(file)) {
    const msg = `No calibration history yet (${file} does not exist). Every path class is at the shadow stage: people read the whole diff and the AI review is advisory.`;
    if (args.json) return console.log(JSON.stringify({ history: false, stage: 'shadow', message: msg }, null, 2));
    return console.log(msg);
  }
  const cfg = loadConfig(findRoot(path.dirname(path.resolve(file)))).review || {};
  const rows = calibrate(readJsonl(file), cfg);
  if (args.json) return console.log(JSON.stringify(rows, null, 2));
  console.log(table(rows.map((r) => [r.path_class, r.prs, r.raised, r.dismissed, r.missed, `${(r.fpRate * 100).toFixed(0)}%`, r.missRate.toFixed(2), `${(r.agreement * 100).toFixed(0)}%`, r.stage]),
    ['path class', 'PRs', 'raised', 'dismissed', 'missed', 'FP rate', 'miss/PR', 'agreement', 'stage']));
  console.log('');
  for (const r of rows) console.log(`- ${r.path_class}: ${r.stage}; ${r.next}`);
  console.log('\nReminder: approval is never automated. Stages change what a human reads, not who approves.');
}

if (isMain(import.meta.url)) main();
