---
name: done
description: The definition of done for a step, a fix or a plan. Covers verification, the update of the docs, the record of findings and the end of fix mode. Use before opening or updating a PR. The Stop hook asks for it while fix mode is active.
disable-model-invocation: true
owner: "@eng-quality"
---
"Done" means the user's goal is met and the next session can continue from the repository alone.

1. Verification. If the `verifier` agent has just answered `pass` for this work in this session and nothing has changed since, say so and go to step 3. Otherwise run the plan's Verification command (or the one in `CLAUDE.md`) and give the exit code and the last lines of output in your summary. A failing run means not done.
2. Independent check, unless step 1 was skipped for the reason above: launch the `verifier` agent on the plan, from a fresh context. `fail` means not done.
3. Knowledge. For every source module that changed (`git diff --name-only` against the default branch), look for the page under `docs/` that mentions it. The `doc-lint` hook gives the same note to whichever agent made the edit. Update that page, or add one, with whatever a later session would need, for example the behaviour, the decisions taken and the things that are easy to get wrong, set `last-verified` to today, and keep the `owner`. A new decision goes to `docs/adr/NNNN-<title>.md`. `node .claude/hooks/doc-lint.mjs --all` must list nothing for the pages you touched.
4. Artifacts. Tick the plan steps. If the spec had to change during the build, commit the change and note why. This is counted as spec rework. It is acceptable, and it is a useful signal.
5. Findings. If this work fixed a reviewer finding, mark it `"status":"fixed"` in `.sdlc/state/findings.jsonl`.
6. Leave fix mode: `rm -f .sdlc/state/FIX_MODE`.
7. Commit what is not committed yet (the fix, the docs) on the current branch.
8. Write the summary for the PR description: what changed, the criterion and the test that prove it, links to the spec and the plan, how to roll back, and what the reviewer should read first.

The work is not done if 1, 2 or 3 is missing. Say which one.
