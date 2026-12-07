#!/usr/bin/env node
// Aggregates review findings and recommends which ones to prevent earlier than review.
//
// A finding that recurs on every PR should be prevented when the code is written, not caught in
// review, which is the last check before merge. This script reads the findings log written by the
// reviewer agent (one JSON object per line) and, for each rule, recommends one of:
//   keep-in-review       rare, and still worth a person's attention
//   push-left:CLAUDE.md  recurring: an advisory rule in CLAUDE.md makes it rare
//   push-left:hook       recurring and deterministic: a hook or linter makes it impossible
//   do-not-report        mostly dismissed by humans: add it to the do-not-report list in REVIEW.md
//
// Record shape (see examples/findings.jsonl):
//   {"pr":42,"date":"2026-08-01","rule":"sql-injection","severity":"Important",
//    "file":"src/db.js","status":"fixed|accepted|dismissed","deterministic":true}
//
// Usage: node scripts/findings.mjs <findings.jsonl> [--config .claude/sdlc.json] [--json] [--days 30]
import fs from 'node:fs';
import path from 'node:path';
import { readJsonl, loadConfig, findRoot, parseArgs, table, isMain } from './lib/common.mjs';

export function aggregate(records, cfg = {}) {
  const th = { recurrencePrs: 3, hookPrs: 5, dismissRate: 0.5, minForDismiss: 3, ...cfg };
  const byRule = new Map();
  for (const r of records) {
    const e = byRule.get(r.rule) || { rule: r.rule, count: 0, prs: new Set(), dismissed: 0, deterministic: false, severity: r.severity, last: '' };
    e.count++;
    e.prs.add(r.pr);
    if (r.status === 'dismissed') e.dismissed++;
    if (r.deterministic) e.deterministic = true;
    if ((r.date || '') > e.last) e.last = r.date || '';
    byRule.set(r.rule, e);
  }
  const rows = [...byRule.values()].map((e) => {
    const dismissRate = e.count ? e.dismissed / e.count : 0;
    let recommendation = 'keep-in-review';
    let why = 'seen on fewer PRs than the recurrence threshold';
    if (e.count >= th.minForDismiss && dismissRate >= th.dismissRate) {
      recommendation = 'do-not-report';
      why = `${Math.round(dismissRate * 100)}% dismissed by humans: the rule is noise for this codebase`;
    } else if (e.prs.size >= th.hookPrs && e.deterministic) {
      recommendation = 'push-left:hook';
      why = `recurs on ${e.prs.size} PRs and can be checked mechanically: a hook or linter makes it impossible`;
    } else if (e.prs.size >= th.recurrencePrs) {
      recommendation = 'push-left:CLAUDE.md';
      why = `recurs on ${e.prs.size} PRs: a one-line rule in CLAUDE.md makes it rare`;
    }
    return { ...e, prs: e.prs.size, dismissRate, recommendation, why };
  });
  rows.sort((a, b) => b.prs - a.prs || b.count - a.count);
  return rows;
}

/**
 * Recurring findings should fall towards zero. Compares the number of findings in the last window
 * with the number in the window before it.
 */
export function trend(records, days = 30, now = new Date()) {
  const ms = days * 86400e3;
  const t1 = now.getTime() - ms;
  const t0 = t1 - ms;
  let recent = 0, previous = 0;
  for (const r of records) {
    const t = Date.parse(r.date || '');
    if (Number.isNaN(t)) continue;
    if (t >= t1) recent++;
    else if (t >= t0) previous++;
  }
  return { days, recent, previous, direction: recent < previous ? 'down' : recent > previous ? 'up' : 'flat' };
}

function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['json'] });
  const file = args._[0];
  if (!file) {
    console.error('usage: findings.mjs <findings.jsonl> [--json] [--days 30] [--today YYYY-MM-DD]');
    process.exit(2);
  }
  const root = findRoot(path.dirname(path.resolve(file)));
  const cfg = (args.config ? JSON.parse(fs.readFileSync(args.config, 'utf8')) : loadConfig(root)).findings || {};
  // No findings recorded yet is the normal state before the first /review.
  if (!fs.existsSync(file)) {
    const msg = `No findings recorded yet (${file} does not exist). Run /review first. examples/findings.jsonl shows what this report looks like once there is history.`;
    if (args.json) return console.log(JSON.stringify({ rows: [], trend: null, message: msg }, null, 2));
    return console.log(msg);
  }
  const records = readJsonl(file);
  const rows = aggregate(records, cfg);
  // --today fixes the reference date. Without it, the demo's fixed data would leave the window as
  // the calendar advances.
  const tr = trend(records, Number(args.days || 30), args.today ? new Date(`${args.today}T12:00:00Z`) : new Date());
  if (args.json) {
    console.log(JSON.stringify({ rows, trend: tr }, null, 2));
    return;
  }
  console.log(table(rows.map((r) => [r.rule, r.count, r.prs, `${Math.round(r.dismissRate * 100)}%`, r.deterministic ? 'yes' : 'no', r.recommendation]),
    ['rule', 'findings', 'PRs', 'dismissed', 'deterministic', 'recommendation']));
  console.log('');
  for (const r of rows.filter((x) => x.recommendation !== 'keep-in-review')) console.log(`- ${r.rule}: ${r.why}`);
  console.log(`\nTrend over ${tr.days} days: ${tr.recent} findings vs ${tr.previous} in the previous window (${tr.direction}). The count should go down.`);
}

if (isMain(import.meta.url)) main();
