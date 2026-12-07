---
name: make-plan
description: Writes plan/<slug>.md from an approved spec and applies the fresh-agent test to it (Build stage, play 3). Use when a spec's Approval says approved.
disable-model-invocation: true
owner: "@eng-leads"
---
Argument: the spec slug. Precondition: `node scripts/check-spec.mjs --stage approved spec/<slug>.md` passes.

1. Read first and write nothing: the spec, the relevant code, the pages under `docs/`, the ADRs, and anything else the spec points to. Do not write code. Do not enter Claude Code's plan mode. The file you are writing is the plan, and the person's acceptance at the gate below is the approval. A plan-mode approval on top of that would ask the person to approve the same thing twice.
2. Copy `templates/plan.md` (in the `templates/` folder at the repository root) to `plan/<slug>.md`. Write every step as `- [ ] S-n <what> (AC-x). verify: <command in backticks>`. The first step of any change in behaviour is the failing test, committed before the implementation. Every criterion gets an automated test that the Verification command runs, and every `verify:` is such a command: move logic out of browser-only code if that is what makes it testable. If a criterion cannot be tested that way, stop and send it back to `/spec-done`. Order the steps so that each `verify:` can pass with only that step and the ones before it. State the Verification command and the budget for the loop. State how to roll back.
3. Ask few questions. Make at most ONE `AskUserQuestion` call for the whole plan. Put into it the trade-offs the spec does not settle (up to 4, one option per approach, with the cost of each). Record each choice under Approach. Anything beyond four becomes an open note on the plan with an owner. This applies to interactive sessions. When a commit triggers this skill (adoption level L3 and above), every trade-off becomes an open note.
4. Fresh-agent test, two rounds at most. Launch a fresh subagent (general-purpose; tell it to use only Read, Grep and Glob) with the prompt `Read plan/<slug>.md and spec/<slug>.md only. List every question you would have to ask before implementing the first two steps.` (Two steps keep the test short. Use more if the first two are trivial.) Put the answers into the plan and run it once more. If it has no questions, tick the "Fresh-agent test" box with the date. If questions remain after the second round, stop. Write them under the plan as `Open points for the plan gate`, tick the box with `2 rounds, N points left for the human`, and let the person at the gate decide. Further rounds tend to add contradictions rather than remove them.
5. `node scripts/check-spec.mjs plan/<slug>.md` must pass. Commit as `plan: <title>`.
6. Finish with this GATE block and write nothing after it. Do not run the line yourself.
```
GATE: accept the plan (product owner or tech lead). Run in your terminal, or with ! in Claude Code:
node scripts/gate.mjs accept-plan <slug> --by <your-name>
next: /build <slug>
```

How this step is started, by adoption level: at L1 by hand; at L2 this command; at L3 the commit that approves the spec. At every level a person accepts the plan.
