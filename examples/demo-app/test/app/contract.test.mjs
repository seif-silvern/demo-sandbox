// The main contract of the app, tested from the outside over HTTP. For every order the API serves,
// the status in the response must equal the status computed from the facts in the same response.
// A feature that stores a status will appear to work but will make this test fail. When that
// happens, change the design and not this file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../src/server.mjs';
import { orderStatus } from '../../src/domain/orders.js';

let server, base;
before(async () => {
  server = createApp({ metricsDir: null }); // null: the tests write no telemetry files
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

test('contract: for every seeded order, the status served equals the status computed from the facts served', async () => {
  const customers = await (await fetch(`${base}/api/customers`)).json();
  assert.ok(customers.length >= 3);
  let checked = 0;
  for (const c of customers) {
    const body = await (await fetch(`${base}/api/customers/${c.id}/orders?role=support`)).json();
    for (const o of body.orders) {
      assert.equal(o.status, orderStatus(o), `${c.id}/${o.id}: served status "${o.status}" does not match the status computed from its facts`);
      checked++;
    }
  }
  assert.ok(checked >= 10, `only ${checked} orders checked: the seed should cover more cases`);
});

test('contract: the export route answers 501 until the accepted plan builds it', async () => {
  const res = await fetch(`${base}/api/customers/cust-1/export?role=support`, { method: 'POST' });
  const mod = await import('../../src/api/customers.js');
  if (typeof mod.exportOrders === 'function') {
    assert.notEqual(res.status, 501, 'handler exists: the route must serve it');
  } else {
    assert.equal(res.status, 501);
    assert.match(await res.text(), /plan\/order-export\.md/);
  }
});

test('the domain module imports nothing outside itself', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/domain');
  for (const f of readdirSync(dir)) {
    const text = readFileSync(path.join(dir, f), 'utf8');
    for (const m of text.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      assert.match(m[1], /^\.\//, `${f} imports "${m[1]}": src/domain must not import a framework or any other dependency`);
    }
  }
});
