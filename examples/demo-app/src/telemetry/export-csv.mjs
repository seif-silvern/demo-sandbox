#!/usr/bin/env node
// Writes the `timestamp,value` CSV that scripts/bands.mjs reads, using the app's own request log
// as the source. There is one point per request to the orders route. This is the p95_latency_ms
// series that the control band checks, produced by real traffic instead of taken from
// examples/metrics.csv.
//
//   npm run app:metrics      -> metrics/latency.csv
//   node scripts/bands.mjs --metric metrics/latency.csv --bands templates/bands.yaml
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'metrics';
const src = path.join(dir, 'requests.jsonl');
if (!fs.existsSync(src)) {
  console.error(`${src} not found. Start the app (npm run app) and send it traffic (npm run traffic) first.`);
  process.exit(2);
}
const rows = fs.readFileSync(src, 'utf8').trim().split('\n').filter(Boolean)
  .map((l) => JSON.parse(l))
  .filter((e) => e.route === 'orders');
if (!rows.length) {
  console.error('No requests to the orders route have been recorded yet.');
  process.exit(2);
}
const out = path.join(dir, 'latency.csv');
fs.writeFileSync(out, 'timestamp,value\n' + rows.map((e) => `${e.ts},${e.ms}`).join('\n') + '\n');
console.log(`${out}: ${rows.length} points (orders route). Pass this file to scripts/bands.mjs with --metric.`);
