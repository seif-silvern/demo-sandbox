# Plan: order export as CSV from the admin console

## Spec
[spec/order-export.md](../spec/order-export.md), approved by @po-jean on 2026-08-23

## Approach
Add an `exportOrders` handler in `src/api/customers.js`, with the same shape as the existing `customerOrders`
(`{role, customerId, agentId}` in, `{status, body}` out; `src/server.mjs` passes `agentId` from the `agent` query parameter the way it passes `role`). It answers 401 when the role is unknown or the agent id is missing, checks the role, then calls `countOrders` and refuses more
than 10 000 rows before reading anything, so a refused export produces no file. It reads the orders once
through the existing client, builds the CSV (header line, one line per order, `refunded` in the status column),
and writes the audit entry (`src/lib/audit-log.js`) just before returning. Any failure of the orders client
is caught and answered with 502; nothing is written to the audit log in that case.
Rejected: generating the file in a background job. It would store personal data server-side, which the
non-functional requirements forbid.

## Steps
- [ ] S-1 write failing tests for AC-1 to AC-8 in `test/app/export.test.mjs`, using `seedOrders` for the large and the unusual customers, each with its own customer id; first add `failNext(name)` and the `countOrders` counter to `src/lib/orders-api.js` (R-7) so the tests can make a call fail and count calls; commit them (AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8); this commit is the failing-test commit of every later step. verify: `node --test test/app/export.test.mjs` fails, because `exportOrders` does not exist yet
- [ ] S-2 add the `exportOrders` handler with the role check: a role outside `ROLES` or a missing `agentId` gets `{status: 401, body: {error: 'unauthenticated'}}` with no call to the orders client, `viewer` gets `{status: 403, body: {error: 'forbidden'}}`; pass `agentId` through in `src/server.mjs` (AC-1). verify: `node --test --test-name-pattern "AC-1" test/app/export.test.mjs`
- [ ] S-3 build the CSV: header `id,date,status,total,currency`, one line per order ending with CRLF, `status` from `orderStatus(o)` so a partly refunded order keeps `paid` (AC-2). verify: `node --test --test-name-pattern "AC-2" test/app/export.test.mjs`
- [ ] S-4 call `write({agentId, customerId, rows})` of `audit-log.js` once before returning 200, and prove it with `readAll()` (AC-3). verify: `node --test --test-name-pattern "AC-3" test/app/export.test.mjs`
- [ ] S-5 accept exactly 10 000 orders and refuse 10 001 with `{status: 422, body: {error: 'too many orders to export (limit 10 000)'}}`, using `countOrders` before reading, and write no audit entry (AC-4). verify: `node --test --test-name-pattern "AC-4" test/app/export.test.mjs`
- [ ] S-6 answer `{status: 502, body: {error: 'orders service unavailable'}}` when `countOrders` or `getOrders` throws, produce no CSV and write no audit entry (AC-6). verify: `node --test --test-name-pattern "AC-6" test/app/export.test.mjs`
- [ ] S-7 answer 200 with the header line only, and write one audit entry with row count 0, for a customer id with no orders or an unknown id; apply the RFC 4180 quoting and the two-decimal total (AC-7, AC-8). verify: `node --test --test-name-pattern "AC-7|AC-8" test/app/export.test.mjs`
- [ ] S-8 performance check, with the test that S-1 committed: `seedOrders` a 5 000-order customer and assert the export completes within 5 s and that `stats.getOrders === 1` and `stats.getOrderStatus === 0` afterwards (AC-5). verify: `node --test --test-name-pattern "AC-5" test/app/export.test.mjs`

## Verification
One command, non-zero on failure: `npm test`
Budget for the inner loop: 40 tool calls per step, 3 attempts per failing verification, then escalate to @po-jean.

## Rollback
Revert the PR. The console UI keeps the button behind the `orders_export` flag (separate repository), so reverting this handler only brings back the 501 answer. No migration.

## Fresh-agent test
- [x] a fresh agent implemented S-1 and S-2 from this file alone without asking a question, run 2026-08-23
