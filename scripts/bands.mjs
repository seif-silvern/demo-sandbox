#!/usr/bin/env node
// Deterministic control-band detection for the Maintain stage. No model is involved.
//
// Reads a metric series (CSV: timestamp,value) and bands.yaml, computes the baseline
// mean and standard deviation, applies the Western Electric rules, and returns the
// tier reached:
//   1 sigma: log         (nothing runs)
//   2 sigma: diagnose    (Claude, read-only, writes a draft intent.md)
//   3 sigma: propose     (Claude may open a PR toward the review gate, or run a pre-approved runbook)
// It also applies the noise policy: a dismissal never widens a band automatically, and a band that
// has been dismissed bands.dismissals.max_before_review times is flagged for human review.
//
// Usage: node scripts/bands.mjs --metric examples/metrics.csv --bands templates/bands.yaml [--json] [--write-intent intent/]
import fs from 'node:fs';
import path from 'node:path';
import { readText, loadYaml, parseArgs, mean, stddev, readJson, isMain } from './lib/common.mjs';

export function parseSeries(csv) {
  return csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(timestamp|date|time)/i.test(l) && !l.startsWith('#'))
    .map((l) => {
      const [ts, v] = l.split(',');
      return { ts: ts.trim(), value: Number(v) };
    })
    .filter((p) => Number.isFinite(p.value));
}

/**
 * Applies the Western Electric rules to the last points of a series, given the baseline mean and
 * standard deviation. Returns the highest sigma level at which a rule fired.
 */
export function westernElectric(values, m, sd, direction = 'both') {
  if (!sd) return { level: 0, rule: 'baseline has zero variance' };
  const z = values.map((v) => (v - m) / sd);
  const last = z.slice(-1)[0];
  // A Western Electric run counts points on ONE side of the mean. With direction "both" each side
  // is evaluated separately and the higher level is reported. Math.abs would count +2.5 sigma
  // followed by -2.5 sigma (a series that only oscillates) as one signal.
  const oneSide = (sign) => {
    const side = (x) => sign * x;
    const rules = [
      { level: 3, name: 'WE1: one point beyond 3 sigma', test: () => side(last) > 3 },
      { level: 2, name: 'WE2: two of three consecutive points beyond 2 sigma', test: () => z.slice(-3).filter((x) => side(x) > 2).length >= 2 },
      { level: 1, name: 'WE3: four of five consecutive points beyond 1 sigma', test: () => z.slice(-5).filter((x) => side(x) > 1).length >= 4 },
      { level: 1, name: 'WE4: eight consecutive points on one side of the mean', test: () => z.length >= 8 && z.slice(-8).every((x) => side(x) > 0) },
    ];
    for (const r of rules) if (r.test()) return { level: r.level, rule: r.name };
    return { level: 0, rule: 'none' };
  };
  const signs = direction === 'up' ? [1] : direction === 'down' ? [-1] : [1, -1];
  const best = signs.map(oneSide).sort((a, b) => b.level - a.level)[0];
  return { ...best, z: last };
}

export function evaluate(series, bands, dismissals = 0) {
  const baselineN = bands.baseline_window ?? 30;
  const evalN = bands.eval_window ?? 8;
  // The baseline must not contain the points it is used to judge. If the two windows overlap, the
  // recent excursion raises the mean and the standard deviation, and the band stops detecting it.
  if (series.length < baselineN + evalN) {
    throw new Error(`need at least baseline_window + eval_window = ${baselineN + evalN} points so the windows do not overlap, got ${series.length}`);
  }
  const baseline = series.slice(0, baselineN).map((p) => p.value);
  const recent = series.slice(-evalN).map((p) => p.value);
  const m = mean(baseline);
  const sd = stddev(baseline);
  const we = westernElectric(recent, m, sd, bands.direction || 'both');
  const tiers = (bands.tiers || []).sort((a, b) => b.sigma - a.sigma);
  const tier = tiers.find((t) => we.level >= t.sigma) || null;
  const maxDismiss = bands.dismissals?.max_before_review ?? 3;
  const bandNeedsReview = dismissals >= maxDismiss;
  return {
    metric: bands.metric,
    baseline: { n: baselineN, mean: +m.toFixed(3), sd: +sd.toFixed(3) },
    last: series.slice(-1)[0],
    sigma_level: we.level,
    rule: we.rule,
    z: we.z === undefined ? null : +we.z.toFixed(2),
    tier,
    dismissals,
    band_needs_human_review: bandNeedsReview,
    next: bandNeedsReview
      ? `band dismissed ${dismissals} times: a human must re-evaluate bands.yaml (no automatic widening)`
      : tier
        ? tier.action === 'log'
          ? 'log only, nothing runs'
          : tier.action === 'diagnose'
            ? 'start a read-only diagnosis session and write a draft intent.md (source: untrusted, triaged-by required)'
            : 'diagnosis and proposal: the agent may open a PR toward the review gate or run a pre-approved runbook. It never deploys.'
        : 'within bands, nothing to do',
  };
}

export function intentDraft(result, date = new Date().toISOString().slice(0, 10)) {
  return `# Intent: ${result.metric} left its control band (${result.sigma_level} sigma)

## Requester
bands.mjs (deterministic detector), on behalf of the on-call owner

## Source
untrusted (production signal), triaged-by: pending

## Problem
${result.metric} fired "${result.rule}" on ${result.last.ts}: value ${result.last.value}, baseline mean ${result.baseline.mean} +/- ${result.baseline.sd} (z = ${result.z}).

## Desired outcome
Root cause identified and either a fix proposed as a PR or the band re-evaluated by its owner.

## Users and systems affected
To be established by the read-only diagnosis session.

## Constraints
Diagnosis is read-only. Any action goes through the review gate. No deploy.

## Open questions
- Is this a regression, a load change, or a measurement artefact? owner: @oncall

## Decision
pending (${date})
`;
}

function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['json'] });
  if (!args.metric || !args.bands) {
    console.error('usage: bands.mjs --metric <series.csv> --bands <bands.yaml> [--json] [--write-intent <dir>] [--dismissals <state.json>]');
    process.exit(2);
  }
  const series = parseSeries(readText(args.metric));
  const bands = loadYaml(args.bands);
  const dismissals = args.dismissals ? readJson(args.dismissals, {})[bands.metric] || 0 : 0;
  const result = evaluate(series, bands, dismissals);
  if (args['write-intent'] && result.tier && result.tier.action !== 'log' && !result.band_needs_human_review) {
    const file = path.join(args['write-intent'], `${new Date().toISOString().slice(0, 10)}-${bands.metric}.md`);
    fs.mkdirSync(args['write-intent'], { recursive: true });
    fs.writeFileSync(file, intentDraft(result));
    result.intent_written = file;
  }
  if (args.json) return console.log(JSON.stringify(result, null, 2));
  console.log(`${result.metric}: last=${result.last.value} (${result.last.ts})  baseline=${result.baseline.mean} +/- ${result.baseline.sd}  z=${result.z}`);
  console.log(`rule fired: ${result.rule}; sigma level ${result.sigma_level}; tier: ${result.tier ? `${result.tier.sigma} sigma / ${result.tier.action}${result.tier.mode ? ` (${result.tier.mode})` : ''}` : 'none'}`);
  console.log(`next: ${result.next}`);
  if (result.intent_written) console.log(`draft intent written: ${result.intent_written}`);
}

if (isMain(import.meta.url)) main();
