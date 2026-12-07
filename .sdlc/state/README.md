This folder holds runtime state. Git ignores everything in it except this README.

What is written here:
- `budget/`: one tool-call counter per agent, written by the `loop-budget` hook. The main session and each subagent have their own counter.
- `FIX_MODE`: created by `/fix` and removed by `/done`. While it exists, test files are read-only.
- `KILL_SWITCH`: while it exists, every tool call is refused.
- `RELEASE_APPROVAL`: a named person's approval of a production release, read by the `production-gate` hook.
- `CONTROL_EDIT_APPROVAL`: a named person's approval to change a control file.
- `findings.jsonl`, `calibration.jsonl`: the records that `/review` and `/lessons` fill in.
- `dismissals.json`: one count per metric, written by `gate.mjs close-intent` and read by `/triage-signal`. Once the owner has reviewed the band, they remove the metric's entry. Like the rest of this folder it is local to one clone, so a scheduled detector job does not see it.
- `spec-critic/<slug>.json`: the spec-critic reports, saved by `/spec-done`.
- `runs/`: the eval runs produced by `node scripts/review-evals.mjs run`.

Only a person writes KILL_SWITCH, RELEASE_APPROVAL and CONTROL_EDIT_APPROVAL. The protect-paths hook
refuses the agent on Edit and Write, and also on a shell redirection.

CONTROL_EDIT_APPROVAL holds one line, "approved-by: name". For 60 minutes it lets the agent change a
control file: a hook, an agent, a skill, sdlc.json, settings.json or REVIEW.md. Without it the agent
proposes the diff and stops. Delete the file when the change is done. An approval left in place would
also cover later changes that nobody looked at.

No approval unlocks KILL_SWITCH, RELEASE_APPROVAL or CONTROL_EDIT_APPROVAL itself. If one approval could
be used to write another, "approved to edit a skill" would also mean "approved to release", and the
agent could approve itself.

The folder is outside `.claude/` because Claude Code asks for permission on every write under `.claude/`,
and the hooks and skills write here during normal work.
