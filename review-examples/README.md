# review-examples: the eval suite for the review, and the examples that teach the reviewer

Each example is one folder with two files. `diff.patch` is a small, realistic diff. `expected.json`
lists `must_flag` (the rule ids from REVIEW.md that a correct review raises on this diff) and
`must_not_flag` (the rules a correct review does NOT raise on this diff). A reviewer learns more
from examples than from prose, so this folder is how the organisation teaches its reviewer what it wants.

When to add an example:
- A human dismissed a finding: add an example with that rule in `must_not_flag`. At 50 % dismissals the rule also goes to the do-not-report list in REVIEW.md.
- Claude missed an issue that a human found: add an example with that rule in `must_flag`.
- An incident reached production: add an example that reproduces the diff that let it through.

Scoring: `node scripts/review-evals.mjs score` reads N runs per example from `examples/runs/<example>/*.json`
and reports a pass rate against the bands. `node scripts/review-evals.mjs run --claude --n 3` produces new runs in `.sdlc/state/runs`.
CI runs the scoring on every change to REVIEW.md, CLAUDE.md, .claude/agents or .claude/skills.
