---
name: fix
description: Fixes a bug by reproducing it first, through the builder subagent. The failing test is committed before the fix, and test files are read-only during the fix (a hook enforces this). Use for any bug report, any follow-up to an incident, or a failing CI run on the default branch.
disable-model-invocation: true
owner: "@eng-leads"
---
Argument: the bug in one line, or a link to the incident or the intent. You coordinate. You manage the fix-mode marker and the gates. The builder writes the code.

1. If the session is on the default branch, create a branch first (`git checkout -b fix-<slug>`): the fix reaches the default branch only as a PR. Say in one line what you are launching. Then launch the `builder` agent with `Reproduce: <the bug in one line, with the path of the intent or incident if there is one>`. It writes a test that fails because of the bug, commits it, and changes no source file.
2. Read its report. If it could not reproduce the bug, stop and tell the person what it tried.
3. Enter fix mode: `touch .sdlc/state/FIX_MODE`. From now on the `protect-paths` hook makes test files read-only for every agent, and the `stop-done` hook asks for `/done` before the session ends. Fix mode starts only now, after the reproduction test is committed, because the builder cannot write a test while tests are read-only.
4. Launch the `builder` agent with `Fix: <the same line>`. It states the root cause, makes the smallest fix, and runs the full Verification command.
5. Read its report.
   - "the reproduction test seems wrong": put it to the person with the `AskUserQuestion` tool (offer at least these options: correct the test as directed, or abandon the fix; add another if the report suggests one). Only that answer ends fix mode, and the PR explains it.
   - Three failed attempts: tell the person what was tried. They decide.
   - Fixed and verified: continue.
6. Launch the `verifier` agent with `Verify the fix for <bug>: run the Verification command in CLAUDE.md and check that the reproduction test now passes`.
7. Finish with this block and write nothing after it:
```
next: /done
```
(`/done` updates the docs, records findings and removes FIX_MODE. The PR description names the incident or intent and the test that now covers the bug.)

If the same kind of bug has happened before, run `/lessons` afterwards. A second occurrence is recorded as a line in CLAUDE.md. A kind of bug that must never come back becomes a hook or a lint rule.

How this step is started, by adoption level: at L1 by hand; at L2 this command; at L3 an accepted incident intent; at L4 a production signal opens the intent, always through triage first. At every level a person accepts the intent and a person approves the PR.
