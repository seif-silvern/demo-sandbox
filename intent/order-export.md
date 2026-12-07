# Intent: let support export a customer's orders as CSV

## Requester
@marie, support lead

## Source
trusted (conversation with the requester on 2026-08-20)

## Problem
Support answers GDPR access requests by hand: an engineer runs a SQL query and mails a spreadsheet. Each request takes two days, and 14 requests came in last month.

## Desired outcome
A support agent exports a customer's orders as a CSV from the admin console without engineering help, and every export is logged.

## Users and systems affected
- users: support agents (12), the customer receiving the file
- systems / repositories: admin console (this repo), orders service (read-only API)

## Constraints
- personal data: every export must be logged with who ran it, when, and for which customer (compliance policy DP-4)
- no new dependency on the orders database; use the orders API
- ship before the next audit

## Open questions
- should refunded orders be included? owner: @marie
- none other

## Decision
accepted by @po-jean on 2026-08-21
