---
name: review
description: Reviews a PR or the current diff with the reviewer agent and REVIEW.md, and records every finding for calibration. It never approves. Use on any PR. Until calibration moves a path class to a later stage, people read the whole diff as well.
disable-model-invocation: true
owner: "@eng-quality"
---
Argument: a PR number, a branch, or nothing (the current diff against the default branch).

1. Get the diff (`git diff <base>...HEAD`, or the PR). Find the spec and the plan the PR names. Its description should link `spec/<slug>.md`.
2. Launch the `reviewer` agent with the diff, the paths of the spec and the plan, and the path of `REVIEW.md` (at the root, or `templates/REVIEW.md`). It returns findings, a summary and a risk call. It reports everything it finds and filters nothing.
3. Append every finding, including the ones you will not post, to `.sdlc/state/findings.jsonl`, one JSON object per line: `{"pr","date","rule","severity","file","status":"raised","deterministic"}`. The weekly counts need all of them.
4. Decide what to post. Leave out findings whose rule is on the do-not-report list in REVIEW.md. Keep every Important finding. Keep at most the number of nits REVIEW.md allows, and say how many you left out.
5. Post the review as a PR comment, or print it. Put the Important findings first, then the summary, then `read first:`. State the calibration stage for this path class (`node scripts/calibration.mjs .sdlc/state/calibration.jsonl`):
   - shadow: "people read the whole diff; this review is advisory."
   - paired: "read the summary and the risk call, then the diff."
   - trusted: "read the summary and the risk call; read the diff if you want to. This PR was / was not selected for the sampled full read." (The sampling rate is `review.samplingRate` in `.claude/sdlc.json`, 1 in 10 unless the team changed it.)
   A review never approves. A code owner approves.
6. After the human review, people record on the PR what they dismissed and what they found that the agent missed. `/lessons`, or a weekly job, turns that into lines in `calibration.jsonl`, statuses in `findings.jsonl`, and new folders in `review-examples/`.

Each week, `node scripts/findings.mjs .sdlc/state/findings.jsonl` says which rules to enforce earlier (a line in CLAUDE.md, a hook, a linter) and which to stop reporting.
