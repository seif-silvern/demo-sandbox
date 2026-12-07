// Read-only client for the orders service. In the demo it is a stub that keeps the orders in
// memory. In a real system it would wrap GET /customers/{id}/orders. The admin console never opens the
// orders database (a constraint stated in CLAUDE.md and repeated in every intent).
//
// Each order row holds facts (paidAt, settledAt, refunds). The status is computed by
// src/domain/orders.js and is never stored. The seed data below was written by hand to cover every
// case (pending, paid, settled, partially refunded, fully refunded), so each screen has an example
// of each.
import { orderStatus } from '../domain/orders.js';

const ORDERS = {
  // This customer matches the "Given" of AC-2: 3 orders, exactly 1 of them refunded.
  'cust-1': [
    { id: 'o-1', date: '2026-08-01', total: 49.9, currency: 'EUR', paidAt: '2026-08-01T10:00:00Z' },
    { id: 'o-2', date: '2026-08-14', total: 120.0, currency: 'EUR', paidAt: '2026-08-14T09:00:00Z', settledAt: '2026-08-16T08:00:00Z' },
    { id: 'o-3', date: '2026-08-20', total: 15.5, currency: 'EUR', paidAt: '2026-08-20T11:00:00Z', refunds: [{ amount: 15.5, at: '2026-08-22T09:30:00Z' }] },
  ],
  'cust-2': [{ id: 'o-9', date: '2026-07-02', total: 9.99, currency: 'EUR' }],
  // A medium-sized account with mixed statuses, including a partial refund (the status stays `paid`).
  'cust-4': [
    { id: 'o-20', date: '2026-08-03', total: 300, currency: 'EUR', paidAt: '2026-08-03T10:00:00Z', refunds: [{ amount: 120, at: '2026-08-10T10:00:00Z' }] },
    { id: 'o-21', date: '2026-08-05', total: 75, currency: 'EUR', paidAt: '2026-08-05T10:00:00Z', settledAt: '2026-08-07T10:00:00Z' },
    { id: 'o-22', date: '2026-08-09', total: 42, currency: 'EUR' },
    { id: 'o-23', date: '2026-08-11', total: 18, currency: 'EUR', paidAt: '2026-08-11T10:00:00Z' },
    { id: 'o-24', date: '2026-08-18', total: 96, currency: 'EUR', paidAt: '2026-08-18T10:00:00Z', settledAt: '2026-08-20T10:00:00Z' },
    { id: 'o-25', date: '2026-08-25', total: 54, currency: 'EUR', paidAt: '2026-08-25T10:00:00Z', refunds: [{ amount: 54, at: '2026-08-28T10:00:00Z' }] },
  ],
};

// The list of customers the console shows. The big account (cust-3) is added by src/server.mjs.
const CUSTOMERS = [
  { id: 'cust-1', name: 'Atelier Brun' },
  { id: 'cust-2', name: 'Petit Bureau' },
  { id: 'cust-4', name: 'Garage Moderne' },
];

export function listCustomers() {
  return CUSTOMERS.map((c) => ({ ...c, orderCount: (ORDERS[c.id] ?? []).length }));
}

// Call counters, of the kind a real client library would publish as a metric
// (orders_api_calls_total). Tests may read and reset them.
export const stats = { getOrders: 0, getOrderStatus: 0 };
export function resetStats() {
  stats.getOrders = 0;
  stats.getOrderStatus = 0;
}

// Each call costs one network round-trip to the orders service. The demo server sets
// ORDERS_API_DELAY_MS (tests leave it unset, which means 0 ms) so that an N+1 makes the page
// visibly slower in the browser and does not only show up in the call counters. Each extra call
// adds about 25 ms to the response time, and so to the p95.
const roundTrip = () => {
  const ms = Number(process.env.ORDERS_API_DELAY_MS ?? 0);
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
};

export async function getOrders(customerId) {
  stats.getOrders++;
  await roundTrip();
  return ORDERS[customerId] ?? [];
}

export async function getOrderStatus(orderId) {
  stats.getOrderStatus++;
  await roundTrip();
  for (const orders of Object.values(ORDERS)) {
    const o = orders.find((x) => x.id === orderId);
    if (o) return orderStatus(o);
  }
  return 'unknown';
}

// The orders API offers a count that costs a single call, so a caller can refuse a read that is
// too large before it fetches any orders (spec/order-export.md, R-4).
export async function countOrders(customerId) {
  await roundTrip();
  return (ORDERS[customerId] ?? []).length;
}

// Helper for tests and the demo: creates a customer with n generated orders (for example 10 001
// orders for AC-4, 5 000 for AC-5, and the 150-order big account in the demo server). The facts
// follow a fixed pattern with no randomness, so tests give the same result on every run. The
// pattern covers every status in realistic proportions: most orders are paid or settled, some are
// pending, and a few have a partial refund.
export function seedOrders(customerId, n, template = {}, name) {
  ORDERS[customerId] = Array.from({ length: n }, (_, i) => {
    const date = `2026-0${5 + (i % 4)}-${String(((i * 3) % 28) + 1).padStart(2, '0')}`;
    const o = { id: `${customerId}-o-${i + 1}`, date, total: 8 + ((i * 37) % 240), currency: 'EUR' };
    if (i % 7 !== 3) o.paidAt = `${date}T10:00:00Z`;
    if (o.paidAt && i % 3 === 0) o.settledAt = `${date}T15:00:00Z`;
    if (o.paidAt && i % 11 === 5) o.refunds = [{ amount: Math.min(o.total, 12), at: `${date}T18:00:00Z` }];
    return { ...o, ...template };
  });
  if (name && !CUSTOMERS.some((c) => c.id === customerId)) CUSTOMERS.push({ id: customerId, name });
}

// More customers of different sizes, so the console has a realistic amount of data to show.
seedOrders('cust-5', 34, {}, 'Müller Industrietechnik');
seedOrders('cust-6', 21, {}, 'Fournitures Bertrand');
seedOrders('cust-7', 9, {}, 'Delta Logistics');
seedOrders('cust-8', 4, {}, 'Atelier Vega');
