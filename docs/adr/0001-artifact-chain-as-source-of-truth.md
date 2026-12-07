---
owner: @platform-team
status: accepted
date: 2026-08-27
last-verified: 2026-11-24
---
# ADR 0001: The committed artifact chain is the source of truth

## Context
The organisation tracks work in Jira. Agents read and write markdown files in the repository.

## Decision
The repository holds the authoritative copy of intent.md, spec.md and plan.md. Jira holds only an ID and the commit SHA of each accepted artifact, as links. A stage starts when the previous artifact is committed.

## Consequences
- The audit trail is `git log` on intent/, spec/ and plan/.
- Metrics come from commit timestamps (scripts/metrics.mjs).
- Rejected alternative: Jira holds the authoritative copy and agents synchronise the files. That would create two sources of truth.
