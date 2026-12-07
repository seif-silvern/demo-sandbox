---
owner: @eng-quality
last-verified: 2026-11-24
---
# Lessons: one dated line per lesson, with its source

A lesson is written here first. When the same mistake happens a second time, it gets a line in
`CLAUDE.md`. A lesson that must never happen again becomes a hook or a lint rule, and its
`CLAUDE.md` line is then removed.

| date | lesson | source | status |
|---|---|---|---|
| 2026-08-27 | a route handler that sends no response on the error path leaves the client waiting | finding `unhandled-error` on 6 PRs | now the lint rule `require-error-response` (deterministic, like a hook) |
| 2026-08-27 | an acceptance criterion named in a PR without its test is not caught by review | finding `missing-test` on 3 PRs | a line in CLAUDE.md |
| 2026-08-27 | a fix PR that skipped a test also changed the limit set by the spec | review-examples/003 | a review example, scored by the evals |
