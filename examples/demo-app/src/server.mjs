#!/usr/bin/env node
// HTTP server of the admin console. It has no dependencies. It connects the route handlers to the
// HTML pages. Run `npm run app` (or `node src/server.mjs`) and open http://localhost:8787.
// For another port: `npm run app 8788`, which is typed the same in every shell, or the PORT variable.
//
// ORDERS_API_DELAY_MS simulates the round-trip to the orders service (25 ms per call when this
// file is started directly; tests leave it at 0). customerOrders makes one extra call per order
// (an N+1, planted on purpose for the Maintain exercise), so the big account takes several seconds
// to load. You see the slow load in the browser, and can reload the page after the fix
// to see the difference.
//
// Every request is recorded in metrics/requests.jsonl (route, ms, status). The Latency page (/ops)
// and the bands detector (scripts/bands.mjs) read the same series, so the signal used in the
// Maintain exercise comes from real requests and not from a prepared file.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { customerOrders } from './api/customers.js';
import { listCustomers, getOrders, seedOrders } from './lib/orders-api.js';
import { orderStatus, refundedAmount } from './domain/orders.js';
import { dashboardPage, customersPage, customerPage, opsPage } from './ui/pages.mjs';
import { makeStore, p95 } from './telemetry/store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = {
  '/assets/app.css': { file: path.join(here, 'ui', 'app.css'), type: 'text/css; charset=utf-8' },
  '/assets/app.js': { file: path.join(here, 'ui', 'app.js'), type: 'text/javascript; charset=utf-8' },
};

export function createApp({ metricsDir = 'metrics' } = {}) {
  // The big account that makes the latency visible: 150 orders cost about 151 round-trips before
  // the fix.
  seedOrders('cust-3', 150, {}, 'Nordic Machine Parts');
  const telemetry = makeStore(metricsDir);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const t0 = performance.now();
    let route = 'other';
    const done = (status, type, body) => {
      // Telemetry must never make a request fail. Send the response first, record the timing
      // afterwards, and never send a second response. (A failing record() used to throw into the
      // catch block below, which then called json(500) on a response that had already been sent.)
      if (!res.headersSent) {
        res.writeHead(status, { 'content-type': type });
        res.end(body);
      }
      try {
        telemetry.record({ ts: new Date().toISOString(), route, ms: Math.round(performance.now() - t0), status });
      } catch { /* losing one metrics entry is acceptable, failing the request is not */ }
    };
    const html = (body) => done(200, 'text/html; charset=utf-8', body);
    const json = (status, obj) => done(status, 'application/json', JSON.stringify(obj));

    try {
      // static assets
      const asset = ASSETS[url.pathname];
      if (asset) { route = 'asset'; return done(200, asset.type, fs.readFileSync(asset.file)); }

      // API
      let m = url.pathname.match(/^\/api\/customers\/([\w-]+)\/orders$/);
      if (m) {
        route = 'orders';
        const out = await customerOrders({ role: url.searchParams.get('role') || 'support', customerId: m[1] });
        return json(out.status, out.body);
      }
      m = url.pathname.match(/^\/api\/customers\/([\w-]+)\/export$/);
      if (m) {
        route = 'export';
        // This route exists before the feature does. Until /build order-export adds the
        // exportOrders handler, it answers 501. In a demo, click "Export CSV" before the build and
        // again after it.
        const mod = await import('./api/customers.js');
        if (typeof mod.exportOrders !== 'function') {
          return done(501, 'text/plain; charset=utf-8', 'not implemented: the accepted plan plan/order-export.md builds this (/build order-export)');
        }
        const out = await mod.exportOrders({ role: url.searchParams.get('role') || 'support', customerId: m[1] });
        if (typeof out.body === 'string') return done(out.status, 'text/csv; charset=utf-8', out.body);
        return json(out.status, out.body);
      }
      if (url.pathname === '/api/customers') { route = 'customers'; return json(200, listCustomers()); }
      if (url.pathname === '/api/overview') {
        // Totals for the dashboard page. They are built with the same orders client and the same
        // domain rules as the other routes, with one getOrders call per customer.
        route = 'overview';
        const customers = listCustomers();
        const all = [];
        let refundedTotal = 0;
        for (const c of customers) {
          for (const o of await getOrders(c.id)) {
            all.push({ id: o.id, customerId: c.id, customerName: c.name, date: o.date, total: o.total, status: orderStatus(o) });
            refundedTotal += refundedAmount(o);
          }
        }
        const open = all.filter((o) => o.status === 'pending' || o.status === 'paid').length;
        const recent = [...all].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
        return json(200, { customers: customers.length, orders: all.length, open, refundedTotal, recent });
      }
      if (url.pathname === '/api/metrics/requests') {
        route = 'metrics';
        const entries = telemetry.recent(200).filter((e) => e.route === 'orders' || e.route === 'export');
        return json(200, { entries, p95: p95(entries.map((e) => e.ms)) });
      }

      // pages
      if (url.pathname === '/') { route = 'page'; return html(dashboardPage()); }
      if (url.pathname === '/customers') { route = 'page'; return html(customersPage()); }
      if (url.pathname === '/ops') { route = 'page'; return html(opsPage()); }
      m = url.pathname.match(/^\/customers\/([\w-]+)$/);
      if (m) {
        route = 'page';
        const customer = listCustomers().find((c) => c.id === m[1]);
        if (!customer) return json(404, { error: 'unknown customer' });
        return html(customerPage(customer));
      }

      return json(404, { error: 'not found' });
    } catch (e) {
      // Every route returns a response when an error is thrown (rule dated 2026-08-27 in CLAUDE.md).
      return json(500, { error: e.message });
    }
  });
}

// True when this file was started directly (not imported by a test). The check uses pathToFileURL
// and realpathSync because comparing with a plain `file://${process.argv[1]}` string fails on paths
// with spaces, accents, symlinks or Windows drive letters, and the app then exits without starting.
const startedDirectly = (() => {
  try { return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href; } catch { return false; }
})();
if (startedDirectly) {
  process.env.ORDERS_API_DELAY_MS ??= '25';
  const port = Number(process.argv[2] || process.env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`"${process.argv[2] || process.env.PORT}" is not a port number. Type: npm run app, or for another port: npm run app 8788`);
    process.exit(1);
  }
  // Listen on 127.0.0.1 only, unless HOST is set. Listening on every network interface makes the
  // operating system show a firewall dialog in the middle of a demo.
  const host = process.env.HOST || '127.0.0.1';
  createApp().listen(port, host, () => {
    console.log(`Admin console running at http://localhost:${port} (simulated round-trip to the orders service: ${process.env.ORDERS_API_DELAY_MS} ms per call)`);
  }).on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.error(`Port ${port} is already in use, probably by a copy of this application in another terminal. Press Ctrl+C here if the prompt does not come back. Then stop the other copy, or choose another port: npm run app ${port < 65535 ? port + 1 : 8788}`);
    process.exit(1);
  });
}
