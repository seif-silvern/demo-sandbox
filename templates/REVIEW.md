---
owner: "@eng-quality"
version: 2
---
# REVIEW.md: how Claude reviews a pull request here

A review never approves and never blocks. A code owner approves through branch protection.
The reviewer agent (`.claude/agents/reviewer.md`) applies this file. The examples in
`review-examples/` are its eval suite, and CI runs them whenever this file changes.

## Passes, in order
1. **Correctness**: does the code do what it is meant to do? For example bugs, unhandled errors, race conditions, off-by-one errors, null paths.
2. **Security**: for example injection (SQL, shell, prompt or any other kind), secrets in code, missing authorization checks, unsafe deserialisation.
3. **Conformance to spec.md and plan.md**: every acceptance criterion named in the PR is exercised by a test; nothing goes beyond "Out of scope".
4. **Tests**: a fix PR contains the failing test committed before the fix; tests were not weakened (assertions removed, skips added).
5. **Operability**: can this be run and undone? For example logging, metrics, a way to roll back, reversible migrations.

## Severity
- **Important**: must be addressed, or explicitly waived by the code owner, before merge. Correctness, security, conformance to the spec, weakened tests.
- **Nit**: anything that does not affect behaviour, for example style, naming, small simplifications.

## Rule ids (used in findings.jsonl and review-examples/*/expected.json)
| rule | severity | what |
|---|---|---|
| `logic-error` | Important | the code does something other than what it is meant to do, for example a wrong condition, an off-by-one, the wrong variable, a race condition, an unhandled null |
| `sql-injection` | Important | SQL built as a string with user input |
| `shell-injection` | Important | a shell command built from untrusted input |
| `prompt-injection` | Important | untrusted text passed to an agent as instructions rather than as data |
| `secret-in-code` | Important | a token, key or password written in the code |
| `missing-authz` | Important | an endpoint or handler without an authorization check |
| `unhandled-error` | Important | a promise or exception path that is not handled where the spec requires a response |
| `test-weakened` | Important | a test made to check less, for example an assertion removed, `skip` or `only` added, or a test file deleted in a fix PR |
| `spec-drift` | Important | behaviour outside the spec's scope, or that contradicts an acceptance criterion |
| `missing-test` | Important | an acceptance criterion named in the PR has no test |
| `no-rollback` | Important | an irreversible migration or deploy step with no note on how to roll back |
| `dead-code` | Nit | an unused export, an unreachable branch |
| `naming` | Nit | a name that contradicts the domain vocabulary in CLAUDE.md |
| `duplication` | Nit | logic that already exists in the codebase (name the file) |
| `other` | Important or Nit | a real problem that no rule above describes; say in one line what kind of problem it is. Rules that come up often under `other` get their own id |

## What the reviewer reports, and what gets posted
The reviewer agent reports everything it finds, each with a rule id, a confidence and a severity. It does not filter.
The `/review` skill then decides what to post on the PR:
- it leaves out formatting that the linter already enforces;
- it leaves out findings that argue with a choice the spec made explicitly (link the criterion instead);
- it leaves out every rule on the do-not-report list below;
- it posts at most 5 nits per PR and says how many it left out ("style: N further nits omitted").
Every finding, posted or not, is appended to `.sdlc/state/findings.jsonl`, because the weekly counts need all of them.

Do-not-report list: (empty. Add a rule id with the date and the number of PRs that justified it, once people have dismissed the rule at least half of the time according to `node scripts/findings.mjs`.)

## Output contract
For each finding: `rule`, `severity`, `file`, `line`, `rationale` (one sentence that cites the acceptance criterion or the policy), `confidence` (0 to 1), `deterministic` (true if a linter or hook could catch it).
Then a **summary** (what the PR does, in two lines), the **risk call** (path class low-risk, standard or critical, and why), and what a person should read first.

## Calibration
How much of the diff people still read depends on the path class and moves through three stages: shadow, paired, trusted (`node scripts/calibration.mjs`).
Path classes: `critical` is code where a mistake is costly or hard to undo (for example authentication, payments, migrations, infrastructure; list your own here) and never reaches the trusted stage; `low-risk` is docs, tests and comments in config, and nothing else; everything in between is `standard`.
Every dismissal by a person goes to `findings.jsonl` with `"status":"dismissed"`. Every miss becomes a new folder in `review-examples/`.
