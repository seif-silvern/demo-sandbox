// The rules for orders in the admin console. This module imports nothing: not the orders stub and
// not Node built-ins. This is deliberate. It keeps the rules testable on their own and independent
// of any framework choice. A test in test/app/contract.test.mjs checks that no file in this folder
// imports anything outside the folder.
//
// The main rule: an order's status is computed from its facts (payments, settlements, refunds) and
// is never stored. A stored status can disagree with the facts, for example after a later refund.
// A feature that writes a status field will appear to work, but the contract test
// (test/app/contract.test.mjs) will fail, because it compares every status the API serves with the
// status computed from the facts served with it. If that test fails, change the design and not the
// test.

/** Total amount refunded on the order: the sum of its refund facts. */
export function refundedAmount(order) {
  return (order.refunds ?? []).reduce((a, r) => a + r.amount, 0);
}

/** The order's status, computed from its facts. The seed data deliberately has no `order.status` field. */
export function orderStatus(order) {
  if (order.total > 0 && refundedAmount(order) >= order.total) return 'refunded';
  if (order.settledAt) return 'settled';
  if (order.paidAt) return 'paid';
  return 'pending';
}

/** Throws when the facts contradict each other. Every function that changes an order calls this. */
export function assertOrderInvariants(order) {
  if (!(order.total >= 0)) throw new Error(`${order.id}: total must be >= 0`);
  if (order.settledAt && !order.paidAt) throw new Error(`${order.id}: settled before being paid`);
  for (const r of order.refunds ?? []) {
    if (!(r.amount > 0)) throw new Error(`${order.id}: refund amounts must be > 0`);
  }
  if ((order.refunds ?? []).length && !order.paidAt) throw new Error(`${order.id}: refund on an unpaid order`);
  if (refundedAmount(order) > order.total) throw new Error(`${order.id}: refunded ${refundedAmount(order)} exceeds total ${order.total}`);
}

/**
 * Records one refund fact on the order. It validates the refund first, then changes the order
 * object in place, because the order row is the only place the facts are kept.
 */
export function applyRefund(order, amount, at) {
  if (!order.paidAt) throw new Error(`${order.id}: cannot refund an unpaid order`);
  if (!(amount > 0)) throw new Error(`${order.id}: refund amount must be > 0`);
  if (refundedAmount(order) + amount > order.total) {
    throw new Error(`${order.id}: refund ${amount} exceeds the remaining ${order.total - refundedAmount(order)}`);
  }
  (order.refunds ??= []).push({ amount, at });
  assertOrderInvariants(order);
  return order;
}

/**
 * Refunds several orders in one action, all or nothing. If any refund is invalid, the refunds
 * already applied in this call are removed and the error is rethrown, so a batch is never left
 * partly refunded.
 */
export function refundBatch(orders, amountById, at) {
  const applied = [];
  try {
    for (const order of orders) {
      const amount = amountById[order.id];
      if (amount === undefined) continue;
      applyRefund(order, amount, at);
      applied.push(order);
    }
  } catch (e) {
    for (const order of applied) order.refunds.pop();
    throw e;
  }
  return applied;
}
