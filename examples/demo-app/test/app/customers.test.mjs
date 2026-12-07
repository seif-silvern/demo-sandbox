import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customerOrders } from '../../src/api/customers.js';

test('customer orders: known customer, support role', async () => {
  const r = await customerOrders({ role: 'support', customerId: 'cust-1' });
  assert.equal(r.status, 200);
  assert.equal(r.body.orders.length, 3);
  assert.equal(r.body.orders[2].status, 'refunded');
});

test('customer orders: unknown role gets a response on the error path', async () => {
  const r = await customerOrders({ role: 'nobody', customerId: 'cust-1' });
  assert.equal(r.status, 401);
  assert.ok(r.body.error);
});

test('customer orders: unknown customer is an empty list, not an error', async () => {
  const r = await customerOrders({ role: 'admin', customerId: 'cust-404' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.orders, []);
});
