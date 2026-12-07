---
name: build
description: Runs the engineering loop on an accepted plan through the builder subagent, within the budget, with the simplifier and the verifier at the end (Build stage, block 0). Use when a plan is accepted.
disable-model-invocation: true
owner: "@eng-leads"
---
Argument: the plan slug. You coordinate. You launch agents and compare their results with the plan. You do not write code and you do not edit files.

1. Precondition: `plan/<slug>.md` is accepted, which means its acceptance commit exists. `scripts/gate.mjs` writes it as `plan: <slug> accepted by @name`, so `git log --oneline --grep "plan: <slug> accepted"` finds it. If the team records acceptance another way, look for that instead. If the session is on the default branch, create a branch first (`git checkout -b <slug>`): the change reaches the default branch only as a PR, and `/review` reads the diff between the two.
2. Say in one line which agent you are launching and why. Then launch the `builder` agent with exactly `Build plan/<slug>.md`. It starts from a fresh context and sees only the plan, the spec and CLAUDE.md. The plan passed the fresh-agent test, so it should be enough.
3. Read the builder's report.
   - A blocked step, or an entry under the builder's `Defects`, goes back to the person at the gate. Tell them. They either fix the plan and accept it again, or take the work over. Do not write code to get around it.
   - If all steps are done and `Defects` is none, continue. Entries under `Notes` do not stop the build: repeat them to the person in your last report, above the `next:` line.
4. Launch the `simplifier` agent on the diff. It applies its own edits.
5. Launch the `verifier` agent with `Verify plan/<slug>.md`. It starts from a fresh context with no access to this conversation. If it answers `fail`, go back to step 2 and name the failing step. If it answers `pass`, continue. Do not run the Verification command yourself as well: the builder ran it while working and the verifier has just run it independently.
6. Finish with this block and write nothing after it:
```
next: /done <slug>
```

Budget: `.claude/sdlc.json > budget` limits the tool calls of the main session and of each agent separately (a hook enforces it), and the builder stops a step after 3 failed attempts. Run two or three sessions in parallel worktrees at most, each on one plan. Tasks that share files belong in one session.

How this step is started, by adoption level: at L1 by hand; at L2 this command; at L3 the commit that accepts the plan. At every level a person accepted the plan and a person approves the PR.
