# Plan: <title>

<!--
What makes a plan acceptable: an engineer who never saw the conversation can implement it alone.
Checked by `node scripts/check-spec.mjs plan/<slug>.md`: every step names an acceptance criterion and carries
a "verify:" command; one verification command exits non-zero on failure; the way to roll back is stated; the
fresh-agent test is ticked.
The plan is what the build loop works against: the loop stops when Verification passes or when the budget is spent.
A person accepts the plan with `node scripts/gate.mjs accept-plan <slug> --by <name>`.
-->

## Spec
[spec/<slug>.md](../spec/<slug>.md), approved by @name on YYYY-MM-DD

## Approach
Two or three paragraphs: the shape of the change, and the alternatives that were rejected and why.

## Steps
- [ ] S-1 write the failing test for AC-1 and commit it (AC-1). verify: `npm test -- --grep AC-1` fails
- [ ] S-2 implement ... (AC-1). verify: `npm test -- --grep AC-1`
- [ ] S-3 ... (AC-2). verify: `npm run bench -- --p95 300`

## Verification
One command that exits non-zero on failure: `npm test && npm run lint`
Budget for the loop: 40 tool calls per step, 3 attempts per failing verification, then tell the person at the gate.

## Rollback
How to undo the change: revert the commit, switch feature flag `x` off, reverse the data migration with `...`.

## Fresh-agent test
- [ ] a fresh agent (or an engineer) implemented S-1 from this file alone without asking a question, run YYYY-MM-DD
