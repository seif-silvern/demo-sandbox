# Spec: <title>

<!--
A spec is done when an agent that sees ONLY this file can write plan.md without guessing.
Deterministic half (`node scripts/check-spec.mjs spec/<slug>.md`):
- every section is filled and no placeholder is left
- every requirement R-n is proven by at least one acceptance criterion AC-n "(R-n)"
- every criterion can be proven by an automated test (a manual check is only an extra): Given/When/Then, or a measurable value, and no vague word (fast, robust, easy, appropriate...)
- an unresolved open question carries an owner and a due date; a policy conflict carries a decision and an owner
- the non-functional requirements are stated (or "n/a" with the reason)
- Approval holds exactly one of: "pending", "approved by @name on YYYY-MM-DD"
Judgement half (the spec-critic agent, run by `/spec-done`): no blocking ambiguity, and the path of its report recorded below.
A person approves with `node scripts/gate.mjs approve-spec <slug> --by <name>`, which refuses while the box below is not ticked.
Late signal: spec commits made after the first plan commit (scripts/metrics.mjs). A high count means the bar for "done" was too low.
-->

## Intent
[intent/<slug>.md](../intent/<slug>.md), accepted by @name on YYYY-MM-DD

## Problem
Restated from the intent, with the evidence.

## Outcome
The observable result, in one paragraph.

## Users and systems
- users / personas:
- systems, services, repositories touched:
- data touched (classification):

## Flow
<!-- Optional. Include a diagram when it removes an ambiguity the text leaves (a sequence across systems, a
state machine, a lifecycle). Use Mermaid source only: it renders on GitHub, stays in git, and never leaves
the repository. Leave the section out when the text is already unambiguous, because a diagram that repeats
the text adds nothing. The diagram is part of the spec and the spec-critic reads it too. -->
```mermaid
sequenceDiagram
  actor U as user or role
  participant S as this system
  participant X as external system
  U->>S: action
  S->>X: call
  X-->>S: result
  S-->>U: observable outcome
```

## Requirements
- R-1: ...
- R-2: ...

## Acceptance criteria
- AC-1 (R-1): Given ..., when ..., then ...
- AC-2 (R-2): ... within 300 ms at p95 under 100 req/s

## Non-functional requirements
- performance:
- security / privacy:
- accessibility:
- observability:
(or: n/a, with the reason)

## Constraints and policies
- skills / policies that constrained this spec (brand, security, compliance, UX):

## Policy conflicts
- [x] conflict between <policy A> and <policy B>. decision: ... owner: @policy-owner
- none

## Open questions
- [x] resolved: ...
- [ ] question. owner: @x due: YYYY-MM-DD

## Out of scope
- things that are explicitly excluded, so the agent does not work on them

## Fresh-agent test
- [ ] spec-critic returned zero blocking ambiguities, run YYYY-MM-DD, report: .sdlc/state/spec-critic/<slug>.json

## Approval
pending | approved by @name on YYYY-MM-DD
