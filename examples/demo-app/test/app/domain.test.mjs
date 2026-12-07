import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderStatus, refundedAmount, assertOrderInvariants, applyRefund, refundBatch } from '../../src/domain/orders.js';

const order = (over = {}) => ({ id: 'o-t', date: '2026-08-01', total: 100, currency: 'EUR', ...over });

test('status is derived from facts, not stored', () => {
  assert.equal(orderStatus(order()), 'pending');
  assert.equal(orderStatus(order({ paidAt: 't' })), 'paid');
  assert.equal(orderStatus(order({ paidAt: 't', settledAt: 't' })), 'settled');
  assert.equal(orderStatus(order({ paidAt: 't', refunds: [{ amount: 100, at: 't' }] })), 'refunded');
  // a partial refund does not change the status: the order is still paid
  assert.equal(orderStatus(order({ paidAt: 't', refunds: [{ amount: 40, at: 't' }] })), 'paid');
});

test('invariants: facts may not contradict each other', () => {
  assert.throws(() => assertOrderInvariants(order({ settledAt: 't' })), /settled before/);
  assert.throws(() => assertOrderInvariants(order({ refunds: [{ amount: 10, at: 't' }] })), /unpaid/);
  assert.throws(() => assertOrderInvariants(order({ paidAt: 't', refunds: [{ amount: 150, at: 't' }] })), /exceeds/);
  assert.doesNotThrow(() => assertOrderInvariants(order({ paidAt: 't', refunds: [{ amount: 60, at: 't' }, { amount: 40, at: 't' }] })));
});

test('applyRefund validates before recording the fact', () => {
  assert.throws(() => applyRefund(order(), 10, 't'), /unpaid/);
  assert.throws(() => applyRefund(order({ paidAt: 't' }), 0, 't'), /must be > 0/);
  const o = order({ paidAt: 't' });
  applyRefund(o, 60, 't');
  assert.throws(() => applyRefund(o, 50, 't'), /exceeds the remaining 40/);
  assert.equal(refundedAmount(o), 60);
});

test('refundBatch is all or nothing: when one refund fails, no refund of the batch is kept', () => {
  const a = order({ id: 'o-a', paidAt: 't' });
  const b = order({ id: 'o-b', paidAt: 't' });
  const c = order({ id: 'o-c' }); // unpaid: this one fails
  assert.throws(() => refundBatch([a, b, c], { 'o-a': 10, 'o-b': 20, 'o-c': 5 }, 't'), /unpaid/);
  assert.equal(refundedAmount(a), 0, 'the refund already applied to a must be removed');
  assert.equal(refundedAmount(b), 0, 'the refund already applied to b must be removed');
});

test('refundBatch applies every named refund when all are valid', () => {
  const a = order({ id: 'o-a', paidAt: 't' });
  const b = order({ id: 'o-b', paidAt: 't' });
  const applied = refundBatch([a, b], { 'o-a': 100, 'o-b': 25 }, 't');
  assert.equal(applied.length, 2);
  assert.equal(orderStatus(a), 'refunded');
  assert.equal(orderStatus(b), 'paid');
});
