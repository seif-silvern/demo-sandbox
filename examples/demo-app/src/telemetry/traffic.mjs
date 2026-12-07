#!/usr/bin/env node
// Traffic generator for the Maintain exercise. It needs a running app (npm run app). It first
// sends baseline requests to the small accounts, which answer quickly. It then sends requests to
// the big account, where the N+1 planted in customerOrders makes every request spend several
// seconds on round-trips to the orders service.
//
//   npm run traffic            (defaults: 30 baseline + 10 big-account requests)
//   APP_URL=http://localhost:8787 node src/telemetry/traffic.mjs --baseline 30 --big 10
const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : dflt;
};
const base = process.env.APP_URL || 'http://localhost:8787';
const baseline = flag('baseline', 30);
const big = flag('big', 10);

const hit = async (customerId) => {
  const t0 = performance.now();
  const res = await fetch(`${base}/api/customers/${customerId}/orders?role=support`);
  await res.text();
  return Math.round(performance.now() - t0);
};

try {
  console.log(`baseline: ${baseline} requests across the small accounts...`);
  const smalls = ['cust-1', 'cust-2', 'cust-4'];
  for (let i = 0; i < baseline; i++) {
    const ms = await hit(smalls[i % smalls.length]);
    process.stdout.write(`${ms}ms `);
  }
  console.log(`\nbig account: ${big} requests to cust-3...`);
  for (let i = 0; i < big; i++) {
    const ms = await hit('cust-3');
    process.stdout.write(`${ms}ms `);
  }
  console.log('\ndone. Next: npm run app:metrics, then node scripts/bands.mjs --metric metrics/latency.csv --bands templates/bands.yaml');
} catch (e) {
  console.error(`\ncould not reach ${base}. Is the app running? (npm run app)  [${e.message}]`);
  process.exit(2);
}
