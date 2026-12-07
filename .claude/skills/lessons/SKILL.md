---
name: lessons
description: Records what was learned after an incident, a review round or a retrospective. Updates lessons.md, adds a line to CLAUDE.md on a second occurrence, proposes a hook or a lint rule when something must never happen again, and adds a review example and an eval. Use after every incident, and weekly on the findings.
disable-model-invocation: true
owner: "@eng-quality"
---
Argument: an incident file, a PR, or nothing (the weekly pass).

1. Before you add any rule, ask what caused the behaviour. Was there something in the plan, the prompt or the context that led the agent to do this? If so, fix that first. Add a rule only when nothing earlier in the chain explains the behaviour. A rule added without removing the cause tends to be ignored, and a long CLAUDE.md is followed less reliably than a short one.
2. Incident. Fill `templates/incident.md` and save it as `docs/incidents/<date>-<slug>.md` (create the folder if it does not exist). Add the lesson to `docs/lessons.md`: one line, dated, linking the incident. Add a review example that reproduces the diff that let the problem through (`review-examples/NNN-<slug>/`). The incident then serves as an eval, once it has runs: `node scripts/review-evals.mjs run --claude` stores them in `.sdlc/state/runs`; copy the new example's folder from there to `examples/runs/`, where `score` and CI read them. `score` fails on an example with no runs.
3. Findings. Run `node scripts/findings.mjs .sdlc/state/findings.jsonl`. With fewer than about 20 recorded findings nothing recurs yet; `examples/findings.jsonl` shows what the output looks like once there is history. For each recommendation:
   - `push-left:CLAUDE.md`: add one dated line under "Rules added after repeated mistakes".
   - `push-left:hook`: propose a hook in `.claude/hooks/` or a lint rule, with an owner. Once it exists, remove the CLAUDE.md line it replaces, so that CLAUDE.md stays under a page.
   - `do-not-report`: add the rule id, the date and the number of PRs to the do-not-report list in REVIEW.md.
   Hooks, agents, skills and REVIEW.md are control files. The `protect-paths` hook refuses your edit unless a named person has written `.sdlc/state/CONTROL_EDIT_APPROVAL`. Without that file, write the proposed diff in your answer and stop.
4. Calibration. Turn the notes people left on PRs into lines in `.sdlc/state/calibration.jsonl` (dismissed, missed). `node scripts/calibration.mjs` gives the stage per path class. If a stage changes, write it in the log at the end of `ADOPTION.md`.
5. A change to the configuration needs evals. Any change to CLAUDE.md, REVIEW.md, the agents or the skills runs `node scripts/review-evals.mjs score` in CI, once the team has added that job. Below the warn band, the change does not merge.
6. Inventory. `node scripts/config-inventory.mjs --check` must pass: every asset has an owner.

Signs that this is working: recurring findings fall towards zero; spec changes after the plan fall towards zero; the do-not-report list grows slowly; hooks are added more slowly than lines are removed from CLAUDE.md.
