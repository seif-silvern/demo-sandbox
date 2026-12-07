// Route handlers of the admin console. There is no framework: a handler is a function that takes
// {role, params} and returns {status, body}. src/server.mjs connects the handlers to HTTP. Every
// handler returns a response on the error path (rule dated 2026-08-27 in CLAUDE.md).
import { getOrders, getOrderStatus } from '../lib/orders-api.js';

export const ROLES = ['viewer', 'support', 'admin'];

export async function customerOrders({ role, customerId }) {
  if (!ROLES.includes(role)) return { status: 401, body: { error: 'unauthenticated' } };
  const orders = await getOrders(customerId);
  // keep every status fresh: re-read it per order so the console never shows a stale value
  const fresh = [];
  for (const o of orders) fresh.push({ ...o, status: await getOrderStatus(o.id) });
  return { status: 200, body: { customerId, orders: fresh } };
}

// The order CSV export (spec/order-export.md) is not implemented yet. /build order-export adds it.
