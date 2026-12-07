---
owner: @eng-leads
last-verified: 2026-08-31
adoption_level: L2
---
# Adoption levels, graduation criteria and limits

This file builds on the AI-native SDLC playbook (six stages, thirteen plays, the artifact chain,
six gates). It redefines nothing.
It says what the kit installs at each **adoption level** and which counters allow moving to the
next one.

The question "when is it manual, when is it autonomous?" has two separate parts. **The trigger** is
what starts a stage, and it gets automated as maturity grows. **The gate** is who approves, and in
this kit as it installs at L2 that is never automated. Hooks and the bands detector are a third case,
the **deterministic control**: they run automatically but make no judgement, which is why they
may run unattended.

## The four scales and the key the kit uses for each

An adoption level is not a fifth scale. It is a profile on the four scales, stored in
`.claude/sdlc.json > adoption` and printed by the `session-start` hook.

| scale | key | values |
|---|---|---|
| tooling autonomy (where the inner loop runs) | `tooling` | N0 suggests, N1 edits, N2 loops on one plan step, N3 loops on the whole plan and opens the PR, N4 runs a fleet of sessions with no person supervising |
| action autonomy (the heaviest action done alone) | `autonomy` | A0 reads, A1 diagnoses, A2 proposes (a branch, a PR, a draft), A3 acts after a named approval, A4 runs a logged runbook from the catalogue |
| trigger maturity (what starts a stage) | `trigger` | `manual`, `slash-command`, `commit`, `production-signal` |
| control strength (what enforces a rule) | `strength` | `advisory` (a skill, the repo instructions file); `deterministic` (a hook, a linter, a CI check); `structural` (managed settings, the sandbox, IAM) |
| **adoption level** (one label for the whole profile) | `adoption_level` | **L0 to L4**, described below |

## Adoption levels L0 to L4

| level | trigger | what the kit installs | profile |
|---|---|---|---|
| **L0: ad hoc** | out of scope | Nothing: individual use, no repo instructions file, no named gate, no measurement. Most teams start here. It is not a target. | N0 to N1, A0, no controls |
| **L1: manual, with tools** | `manual` | One pilot team, a `CLAUDE.md` under one page, the `intent`, `spec` and `plan` templates filled in by hand, a named holder for each of the six gates, `pre-commit-checklist`, the two timestamps per artifact (`metrics.mjs`), a measured baseline. | N1 to N2, A0 to A1, advisory controls plus the pre-commit hook |
| **L2: codified** | `slash-command` | **The kit as it ships**: the ten skills, each with an owner; the hooks (`protect-paths`, `loop-budget`, the kill switch); `REVIEW.md` and the AI review in shadow; `review-examples` and `review-evals` in CI; `config-inventory`; a sandbox enforced by managed settings; 2 to 3 sessions in worktrees. | N2 (N3 on docs and tests), A2, deterministic controls plus the sandbox |
| **L3: triggered by an artifact** | `commit` | The previous commit starts the next stage: an approved spec starts a session in plan mode, an accepted plan starts `/build` in a worktree, the agent opens the PR. The agent runs in the pipeline behind the existing gates, without production credentials. A scheduled detector job opens PRs at 3 sigma. An orchestrator holds the queue, across several repositories too. | N3, A2 (A3 with a named approval), structural controls |
| **L4: triggered by a signal** | `production-signal` | The outer loop runs without a person triggering any step: a crossed band writes the intent, a pre-approved runbook from the A4 catalogue runs and logs itself, auto-merge on low-risk categories where the code owner has explicitly delegated it, fleets of background sessions, a dashboard of cost, ROI, and perceived versus measured results. | N3 to N4, A4 (from the catalogue), structural controls plus continuous evals |

How to read the levels:
- A team moves up **per task type** (docs, tests, refactor, feature, fix, ops) and sets the action autonomy A **per environment** (dev, staging, prod). Being L3 on docs and L1 on migrations is normal.
- The organisation's level is **the lowest of the nine blocks** (listed in `KIT.md`). The `loop`, `verify` and `govern` blocks are never more than one level behind `spec`, `release` and `ops`.
- Two rules on A never change: the production gate is never A4, and a risk category does not go from A2 to A4 without having been held at A3.
- Graduation is reversible: a miss or an incident brings the category back to the previous level.

## What stays human at every level

In this kit as it installs at L2, a person holds the six **artifact gates**: accept the intent,
approve the spec, accept the plan, approve the PR (the code owner, through branch protection),
authorise the release, triage the findings of the Maintain stage. A person also holds the
**action gates**: deployment, deletion, payment, outbound message. The L4 auto-merge applies only
where the code owner has explicitly delegated it. Approving is human. What graduates is what the
human reads: line by line at first, then a sample.

## Graduation criteria, measured with the kit's counters

The thresholds are starting points to calibrate to the team's context, not rules.

**From L1 to L2**
- For each targeted task type, 10 tasks where the loop reached the stop criterion without a manual restart.
- The repo instructions file has received at least one rule because a mistake was made twice, and is still under one page.
- Each of the six gates has a named holder and leaves a trace (a commit or an approval).
- The baseline has been measured over at least one release cycle (`metrics.mjs`).
- The AI review has run in shadow on at least 20 PRs, and `calibration.jsonl` is being filled.

**From L2 to L3**
- 20 slash-command runs of the targeted play, with `spec rework after plan` at most 1 over the window.
- The inner loop converges at N2 on the task type: proof of execution attached, tests hook active (fix mode), stable convergence rate.
- The AI review is **paired** on at least one low-risk class: at least 20 PRs, false positives at most 25 %, misses at most 0.15 per PR (`calibration.mjs`).
- The configuration evals run in CI and pass, with at least one incident turned into an eval (`review-examples/`).
- Managed settings are deployed, `config-inventory --check` passes, and no workstation holds production credentials.
- The agent has run in the pipeline in read-only mode (A0) for at least one release cycle, with its own identity in the logs.

**From L3 to L4**
- `bands.mjs` has been tested on 30 days of history without a false 3 sigma detection, and the noise policy is in place.
- The AI review is **trusted** and stable on the class: at least 50 PRs, false positives at most 10 %, misses at most 0.02 per PR. The 1-in-10 sampling (a sampling job in CI) produces findings, which shows that someone reads.
- Every runbook planned for the A4 catalogue has run at least once at A3 without incident.
- The kill switch has been tested in an exercise, the rollback rehearsed, and no incident over the window was caused by an agent action.
- An injection exercise on untrusted inputs has been run (`triage` agent) and its findings are closed.
- Cost is tracked per task and per loop, and a budget per trigger is set and respected.

## AI review graduation: from shadow to paired to trusted

`node scripts/calibration.mjs .sdlc/state/calibration.jsonl` measures it per path class with
three counters: false positives (dismissed findings), misses (found by the human, missed by the
agent) and agreement. The thresholds below are starting points to calibrate, not rules. Set them
in `.claude/sdlc.json > review` for the team's context.

| stage | what the human reads | condition (sliding window, `.claude/sdlc.json > review`) |
|---|---|---|
| shadow | the whole diff; the AI review is advisory | none, this is the default stage |
| paired | the summary and the risk call, then the diff | at least 20 PRs, false positives at most 25 %, misses at most 0.15 per PR |
| trusted | the summary and the risk call; the diff on demand | at least 50 PRs, false positives at most 10 %, misses at most 0.02 per PR |

The `critical` class (auth, payments, migrations, infra) never becomes trusted. Every miss counts
in the window. Even at the trusted stage, 1 PR in 10 is reread line by line, known defects are inserted
once a quarter, and we measure what humans find after the agent reported nothing.

## Limits on work in progress

- `wip.maxIntentsInFlight` is 5 by default. Above it, `/intent` refuses and asks which intent to close.
- An intent that spans several repositories is split into one intent per repository, linked by their slug. The orchestrator is introduced at L3.

## Noise policy for the control bands of the Maintain stage

- A dismissal never changes a band. After `dismissals.max_before_review` dismissals, the owner of `bands.yaml` reviews the band.
- The tool-call budget limits how much the loop can do. The kill switch stops it.
- Every incident produces an intent (the outer loop starts again), a line in `docs/lessons.md`, and a review example (the incident becomes an eval).

## Configuration evals

Any change to `CLAUDE.md`, `REVIEW.md`, the agents, the skills or the hooks runs `review-evals.mjs`
(3 runs per example, a pass band at 90 % and a warn band at 70 %) and
`check-spec` on the artifacts. Below the warn band, the PR does not merge. Once a quarter, run the
conflict eval: give the agent two policies that contradict each other and check that it flags the
conflict and does not decide.

## Graduation log

| date | play or path class | change | evidence |
|---|---|---|---|
| 2026-08-31 | (example) AI review on the `low-risk` class | from shadow to paired | 24 PRs, false positives 4 %, 0 misses (`calibration.jsonl`) |
