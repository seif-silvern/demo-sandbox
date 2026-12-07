# Tickets: the practice backlog of the admin console

Each ticket is one work item for the chain (`/intent`, `/spec`, `/spec-done`, `/make-plan`, `/build`,
`/review`), or for `/fix` in the case of the incident. The tickets leave decisions out on purpose.
Finding the missing decisions is the exercise. You and the agent must raise them at the
gates (the spec-critic, a batched question, open questions with owners) and must not invent the
answers. What matters is the record of how the work was done, not the feature.

Two standing rules of this codebase (see `CLAUDE.md`):
- An order's status is computed from its facts (payments, settlements, refunds). It is never stored.
  A contract test checks this from the outside (`test/app/contract.test.mjs`). If that test fails,
  the design is wrong. Do not edit the test.
- `src/domain/` imports nothing. The rules do not depend on any framework.

---

**T-1: Find a customer's orders by date**
Support loses time scrolling through large accounts. They want to narrow the orders list on the
customer page to a date range. Start from `/intent`.

**T-2: Export a customer's orders as CSV**
The chain already holds this one from start to end: `intent/order-export.md` (accepted),
`spec/order-export.md` (approved), `plan/order-export.md` (accepted, every step has a `verify:`
command). Start at `/build order-export`. Until then the Export button in the UI answers 501.

**T-3: Record a refund from the console**
Compliance wants support to record full or partial refunds without engineering help. The domain
code already holds the rules (`applyRefund`, `refundBatch`, which applies all refunds or none), but
no route or screen uses them. `intent/record-refund.md` is waiting for a decision. Start from `/spec`
once it is accepted.

**T-4: Date range on the operations page**
The operations page shows recent requests only. The person on call wants to choose a range and see
the 95th-percentile latency for it. Start from `/intent`.

**T-5: Pages for large accounts**
Nordic Machine Parts (150 orders) is shown as one long table. Support wants pages. Start from `/intent`.

**INC-1: 95th-percentile latency left its control band**
This is a signal, not a ticket. Produce it with `npm run traffic`, then `npm run app:metrics`, then
`node scripts/bands.mjs --metric metrics/latency.csv --bands templates/bands.yaml --write-intent intent`,
or use the prepared `examples/metrics.csv`. Then: `/triage-signal`, a person accepts the intent,
`/fix`, `/review`, `/lessons`.
