# Spec: order export as CSV from the admin console

## Intent
[intent/order-export.md](../intent/order-export.md), accepted by @po-jean on 2026-08-21

## Problem
Support answers access requests by hand through an engineer: 14 requests last month, two days each. The admin console has no export.

## Outcome
A support agent opens a customer page, clicks "Export orders", and receives a CSV of that customer's orders. Each completed export is written to the audit log with the agent id, the customer id, the timestamp and the row count.

## Users and systems
- users / personas: support agent (role `support`), compliance officer (reads the audit log)
- systems, services, repositories touched: admin console (this repository), orders API `GET /customers/{id}/orders` (read-only, existing)
- data touched (classification): personal data by linkage, because the file is the order history of one identified customer (class C2 under policy DP-4); the file holds no name and no address

## Flow
```mermaid
sequenceDiagram
    actor A as Support agent
    participant C as Admin console
    participant O as Orders API
    participant L as Audit log
    A->>C: GET /api/customers/{id}/export (role, agent id)
    C->>C: agent id present (else 401), role check (support or admin, else 403)
    C->>O: count orders
    Note over C,O: either orders API call may fail
    alt more than 10 000 orders
        C-->>A: 422 too many orders to export (limit 10 000)
    else orders API fails
        C-->>A: 502 orders service unavailable
    else
        C->>O: GET /customers/{id}/orders
        O-->>C: orders, refunded included
        C->>L: entry (agent id, customer id, timestamp, row count)
        C-->>A: CSV (one line per order)
    end
```

## Requirements
- R-1: the export is available only to the `support` and `admin` roles. The console's known roles are `viewer`, `support` and `admin`. A caller whose role is not one of these, or who sends no agent id, gets 401 before any call to the orders API; `viewer` gets 403. The 401 check comes first, so `viewer` with no agent id gets 401. The handler is `exportOrders({role, customerId, agentId})`, exported from `src/api/customers.js`; the route `/api/customers/{id}/export` in `src/server.mjs` already calls it once it exists. Today `src/server.mjs` reads `role` from the `role` query parameter, with `support` as the default, and passes no agent id; this change adds reading `agentId` from the `agent` query parameter with no default, so a request without it reaches the handler with `agentId` undefined (demo wiring: a deployment takes both values from the session)
- R-2: the CSV is UTF-8 and follows RFC 4180; its header line is exactly `id,date,status,total,currency` and no other column is written; it has one line per order, in the order the orders API returns them; `id` and `currency` are the order's values unchanged; and every line including the last ends with CRLF; `date` is the order's `date` value unchanged (YYYY-MM-DD); `total` is the order's `total` value, not reduced by refunds, written with `toFixed(2)`, so two decimals and a dot; `status` is the value `orderStatus` in `src/domain/orders.js` computes from the order's facts, one of `pending`, `paid`, `settled`, `refunded`, so a fully refunded order reads `refunded` and a partly refunded order keeps `paid` or `settled`; a value that contains a comma, a double quote or a line break is wrapped in double quotes and a double quote inside it is doubled; the handler returns `{status: 200, body: <the whole CSV as text>}` and `src/server.mjs` already sends such a body as `text/csv`
- R-3: every export that answers 200 calls `write({agentId, customerId, rows})` of `src/lib/audit-log.js` once, including an export of zero orders; `write` adds the ISO-8601 timestamp `at` itself; a refused or failed export writes nothing
- R-4: exports of more than 10 000 orders are refused, and the response states the limit
- R-5: when either call to the orders API fails (the count or the read), the export answers with an error response; the CSV is built in full before anything is returned, so a partial file is never sent
- R-6: every refused or failed export returns `{status, body: {error: <message>}}`; the messages are `unauthenticated` (401), `forbidden` (403), `too many orders to export (limit 10 000)` (422) and `orders service unavailable` (502)
- R-7: tests control and observe the orders client through `src/lib/orders-api.js` itself, because handlers import it directly and the repository has no mocking convention. This change adds `failNext(name)` to that module: it makes the next call of the named function (`countOrders` or `getOrders`) throw `Error('orders service down')` once. It also adds a `countOrders` counter to `stats`, reset by `resetStats()`. An order with unusual field values is created with the existing `seedOrders(customerId, n, template)`

## Acceptance criteria
- AC-1 (R-1, R-6): Given a user with role `viewer`, when they request an export, then the response is 403 with `body.error` equal to `forbidden` and no CSV is produced; and given a request with role `intern`, and separately a request with no agent id, then the response is 401 with `body.error` equal to `unauthenticated` and `stats.countOrders` and `stats.getOrders` are both 0
- AC-2 (R-2, R-1): Given a customer with 3 orders including 1 refunded, when a support agent exports, and separately when an admin exports, then the CSV has the header line and 3 data lines and the refunded order has status `refunded`; and given order `o-20` of `cust-4` (total 300, one refund of 120), then its status column reads `paid`
- AC-3 (R-3): Given the export of AC-2 (a customer with 3 orders) has answered 200, when the compliance officer reads the audit log, by agent `agent-7` for `cust-1`, then `readAll()` holds exactly one new entry with `agentId: 'agent-7'`, `customerId: 'cust-1'`, `rows: 3` and an ISO-8601 `at`
- AC-4 (R-4, R-3, R-6): Given a customer with exactly 10 000 orders, when a support agent exports, then the response is 200 and one audit entry with `rows: 10000` is written; and given a customer with 10 001 orders, when a support agent exports, then the response is 422 with `body.error` equal to `too many orders to export (limit 10 000)`, no CSV is produced and no audit entry is written
- AC-5 (R-2, R-7): Given a customer with 5 000 orders, when a support agent exports, then the CSV is complete within 5 s, measured by the AC-5 test in `npm test` against the in-memory orders client, and after that one export the client's counters read `stats.getOrders === 1` and `stats.getOrderStatus === 0` and `stats.countOrders === 1`
- AC-6 (R-5, R-3, R-6, R-7): Given `failNext('countOrders')`, and in a separate test given `failNext('getOrders')`, when a support agent exports, then the response is 502 with `body.error` equal to `orders service unavailable`, no CSV is produced and no audit entry is written
- AC-7 (R-2, R-3): Given a customer id with no orders, including an id the orders API does not know, when a support agent exports, then the response is 200, the body is exactly `id,date,status,total,currency` followed by CRLF, and one audit entry with `rows: 0` is written
- AC-8 (R-2, R-7): Given a customer seeded with `seedOrders('cust-q', 1, {currency: 'EU,"R', total: 49.9})`, when a support agent exports, then that field is written as `"EU,""R"` and a total of 49.9 is written as `49.90`

## Non-functional requirements
- performance: 5 000 orders exported within 5 s (AC-5)
- security / privacy: role check server-side; audit entry mandatory (DP-4); file not stored server-side
- accessibility: n/a, because this repository is the console's API; the button (keyboard reach, `Export orders` label) ships from the console UI repository
- observability: the audit entry; this change adds no metric (see Out of scope)

## Constraints and policies
- compliance skill DP-4 (audit of personal-data access) constrained R-3
- brand skill: button label vocabulary ("Export", never "Download")

## Policy conflicts
- [x] DP-4 requires logging the customer id; the privacy skill discourages ids in logs. decision: the audit log is a separate, access-controlled store, ids allowed there. owner: @dpo-claire

## Open questions
- [x] resolved: refunded orders are included, with `refunded` in the status column (@marie, 2026-08-22)

## Out of scope
- the console UI (button and screens): separate repository, released behind the `orders_export` flag
- choosing a date range for the export: a separate intent; until then an account above the limit cannot be exported from the console
- exporting the beneficiary details of each order: separate intent
- scheduling recurring exports
- an `orders_export_total` counter: the repository has no metrics registry yet, so a separate intent
- a file name or a `Content-Disposition` header for the download: the console UI repository names the file
- rate limiting of exports, and retention of the audit entries (owned by the audit service)
- any change to the orders service

## Fresh-agent test
- [x] spec-critic returned zero blocking ambiguities, run 2026-08-22 (fifth round; the earlier rounds returned 3, 3, 2 and 1), report: examples/spec-critic/order-export.json

## Approval
approved by @po-jean on 2026-08-23
