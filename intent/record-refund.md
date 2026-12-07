# Intent: let support record a refund from the admin console

## Requester
@claire, compliance lead

## Source
trusted (conversation with the requester on 2026-08-25)

## Problem
When a customer is refunded, support asks an engineer to record it. Eleven such requests came in last month, each waited about a day, and compliance cannot see who recorded what.

## Desired outcome
A support agent records a full or partial refund for one order from the admin console, without engineering help, and every recorded refund can be traced to the person who recorded it.

## Users and systems affected
- users: support agents (12), compliance officers (2)
- systems / repositories: admin console (this repository); the refund rules already exist in `src/domain/orders.js` and no screen or route uses them yet

## Constraints
- an order's status stays computed from its facts (payments, settlements, refunds); recording a refund must not store a status
- every recorded refund is written to the audit log (compliance policy DP-4)

## Open questions
- which roles may record a refund? owner: @claire
- is a screen for refunding several orders at once needed now? owner: @claire

## Decision
pending (2026-08-25)
