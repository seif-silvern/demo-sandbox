# AI-native SDLC startup kit for Claude Code

This repository is a skeleton that a team copies into its own repository. It gives Claude Code two
parts of the AI-native SDLC playbook: the inner loop (the playbook's feedback loop: generate, run, observe,
fix) and the artifact chain (`intent.md`, then `spec.md`, then `plan.md`, then a pull request, then an
incident record). The playbook explains why and when. This kit shows how, with code that runs.

**How the kit relates to the playbook.** The kit adds to the playbook and does not rewrite it. It reuses
the playbook's play template (`templates/play.md`), artifact chain, six gates and control bands at 1, 2
and 3 sigma. It adds what the playbook leaves open: acceptance criteria for each artifact, calibration of
the AI review, scored evals, a budget with a kill switch, and triage of untrusted inputs. Its vocabulary
(gate, trigger, deterministic control, adoption levels L0 to L4) is defined in `ADOPTION.md`, and it
installs unchanged at adoption level L2 (`adoption` in `.claude/sdlc.json`).

The kit needs Node 22 or later and has no dependencies. The scripts and hooks are written to run on Windows
too, and have not yet been run there. Every
file in the kit is written in English.

On Windows, install Git for Windows first: three hooks read the commands of Claude Code's Bash tool, which exists
there only when Claude Code finds Git Bash.

```
npm test          # the tests of the scripts and hooks (the demo sandbox adds the tests of the app)
npm run demo      # builds a git sandbox and runs every deterministic part of the kit on it
npm run demo:reset  # deletes that sandbox, with the work in it, and builds it again (a second `npm run demo` refuses to)
claude            # inside the repository: /intent /spec /spec-done /make-plan /build /fix /review /done /triage-signal /lessons
```

Runtime state (budget counters, the fix-mode marker, the kill switch, approvals, recorded findings) is
kept in `.sdlc/state/`, which git ignores. It is not under `.claude/`, because Claude Code treats every
write under `.claude/` as sensitive and asks for permission each time, even in accept-edits mode.

## What the kit contains

```
sg-ai-sdlc/
  CLAUDE.md                # The repo instructions file. It stays under one page and holds the worked example.
  ADOPTION.md              # It defines adoption levels L0 to L4, graduation criteria, the work-in-progress (WIP) limit and the noise policy.
  templates/
    intent.md spec.md plan.md   # The chain's templates. A comment in each states its acceptance criteria.
    REVIEW.md              # The review policy. It sets passes, severities, rule ids, the do-not-report list and calibration.
    bands.yaml             # It sets the control bands at 1, 2 and 3 sigma and the noise policy.
    incident.md play.md    # The incident record (it leads to an intent and an eval) and the play template.
  intent/ spec/ plan/      # They hold one complete example (order CSV export) and a second intent awaiting a decision.
  .claude/
    settings.json          # It wires the hooks and sets the permissions. It is shared through git.
    sdlc.json              # It holds the adoption profile (L2), thresholds, protected paths and budget. All are starting points.
    agents/                # Six agents: spec-critic, reviewer, builder, verifier, simplifier, triage.
    skills/                # Ten slash commands, one for each recurring step.
    hooks/                 # Seven deterministic controls, written in Node.
  .sdlc/state/             # Hooks, skills and people write runtime state here. Git ignores it.
  scripts/                 # Ten deterministic scripts (see the table below).
  review-examples/         # Four diffs with the expected verdict. They are the evals for REVIEW.md and teaching material.
  examples/                # Sample data: findings, calibration records, a metric series, eval runs, a spec-critic report, a bad spec.
    demo-app/              # A small admin console to practise on when you bring no codebase, with TICKETS.md.
  docs/                    # It holds CONFIG-INVENTORY.md (owners), lessons.md and adr/. The /lessons skill adds incidents/.
  test/                    # The tests of the scripts and hooks (node:test).
```

`REVIEW.md` and `bands.yaml` stay in `templates/` until the team moves them to the root. The skills and
the reviewer agent accept either place.

### The scripts, run with `node scripts/<name>.mjs`

| script | what the script decides or does | gap that it closes |
|---|---|---|
| `check-spec.mjs` | It decides whether an intent, a spec or a plan is good enough to commit: filled sections, no placeholder, testable criteria, an AC-n for every R-n, owners and dates on open questions, resolved policy conflicts, stated non-functional requirements, a recorded fresh-agent test. An intent's `## Decision` and a spec's `## Approval` must hold exactly one value, so the template's list of choices is rejected. `--stage approved` also requires the approval. | Gap 1: the playbook gives no acceptance criteria for an artifact. |
| `gate.mjs` | It records a person's decision at a gate (`accept-intent`, `close-intent`, `approve-spec` or `accept-plan`, then `<slug> --by <name>`): it edits the one line, checks the artifact and commits. `accept-plan` refuses if the spec changed after its last approval, until `approve-spec` is run again. Closing an intent that a signal opened also counts one dismissal of that metric. It replaces pasted `sed -i '' ... && git commit` lines, which worked only on macOS and, for a spec, edited nothing. | The gates stay with people, on every operating system. |
| `findings.mjs` | For each review rule it counts recurrence and dismissals, recommends `keep-in-review`, `push-left:CLAUDE.md`, `push-left:hook` or `do-not-report`, and gives the 30-day trend. "Push left" means enforcing a rule earlier: a line in CLAUDE.md, or a hook or linter. | Gap 3: the review raises the same problem every time. |
| `calibration.mjs` | For each path class it counts false positives, misses and agreement, and gives the stage `shadow`, `paired` or `trusted`. The `critical` class never reaches `trusted`. | Gap 2: the playbook does not say how much autonomy the AI review gets. |
| `review-evals.mjs` | It scores each review example over N runs and places the pass rate in a pass, warn or fail band. `run --claude` produces real runs through `claude -p`. | Gap 7: evals need a score, because one run of an agent proves little. |
| `bands.mjs` | It computes a metric's mean and standard deviation, applies the Western Electric rules and gives the tier reached (1, 2 or 3 sigma). `--write-intent` writes a draft intent. After repeated dismissals it flags the band for its owner and never widens it. | It implements the control-band pattern and closes gap 8 (alert noise). |
| `config-inventory.mjs` | It lists every policy file with its owner, and `--check` fails when one has none. | Gap 6: configuration files multiply and nobody owns the set. |
| `metrics.mjs` | It reads from the git history the delay from intent to spec, the delay from spec to plan, and the spec changes made after the first plan. | It measures without new instrumentation. |
| `run-tests.mjs` | It finds the test files itself and runs them. `npm test` calls it. | `node --test "<glob>"` expands a glob only from Node 21. This script works on Node 22 or later, and on Windows. |
| `demo.mjs` | It builds a git sandbox with a dated history and runs everything above on it. | It shows the kit without a model. |

### The hooks are deterministic controls (`.claude/hooks/`, wired in `settings.json`)

| hook | event | what the hook controls |
|---|---|---|
| `loop-budget` | PreToolUse, every tool | While `.sdlc/state/KILL_SWITCH` exists (a person writes and removes it), every tool call is refused. The hook also counts tool calls, warns at 80% of the budget and refuses above it, so the agent cannot decide to keep going. The main session and each subagent have their own counter, because with one shared allowance a long run ended with every tool refused. `maxTurns: 120` on the builder is a second cap. |
| `protect-paths` | PreToolUse, Edit, Write, Bash and PowerShell | It refuses writes to protected paths (production infrastructure, workflows, secrets, migrations), to test files in fix mode, and to the control files (hooks, agents, skills, `scripts/`, `sdlc.json`, `settings.json`, `settings.local.json`, `REVIEW.md`), because a check the agent can edit does not protect anything. A named person unlocks the control files for 60 minutes by writing `.sdlc/state/CONTROL_EDIT_APPROVAL`. No approval unlocks the kill switch or the approval files, which only a person writes, so one approval cannot be used to forge another. On Bash the hook reads only what the command writes (a `>` inside quotes is text; `cp` writes its last operand), and it refuses the agent running `scripts/gate.mjs`. |
| `production-gate` | PreToolUse, Bash and PowerShell | A command that looks like a production deployment needs a named, dated approval file that the agent cannot write. Quoted strings and read-only verbs (`git commit`, `git log`, `grep`, `cat`, `echo` ...) are ignored, because the hook used to refuse a commit whose message mentioned a production deployment. It illustrates the mechanism and is not a sufficient control (see Limits). |
| `pre-commit-checklist` | PreToolUse, Bash and PowerShell `git commit` | Staged artifacts must pass `check-spec` at `--stage draft`, because `/intent` and `/spec` commit a pending intent and a draft spec on purpose. Staged configuration must have an owner. Source staged without a test gets a reminder. The hook also reads the working tree for `git commit -a`, and the files that a `git add` in the same command is about to stage. |
| `doc-lint` | PostToolUse, Edit and Write, and `--all` on the command line | When a module changes and no page in `docs/` mentions it, the hook adds a note for the agent. With `--all` it lists the pages with no owner or an old `last-verified` date. It never blocks. |
| `session-start` | SessionStart | It puts into the agent's context the state of the artifact chain, the work in progress against its limit, the artifacts that fail their checks, the adoption profile, the budget and the kill switch. |
| `stop-done` | Stop | While fix mode is active, it asks the agent once to report the verification result and to ask the person to type `/done`. With `SDLC_STRICT_DONE=1` it also asks once when source changed and no doc did. |

The scripts and hooks detect that they were started directly with a check written for paths with
spaces, accents, symlinks and Windows drive letters.

`settings.json` also sets `"respondToBashCommands": false`. A line that the person types with `!`, a gate for
instance, prints its output, and the agent reads it but does not answer it or act on it.

`settings.json` declares each hook as a program and its arguments (`"command": "node"`, the script under
`"args"`). No shell reads that line, so it does not depend on which shell Claude Code finds, and
`${CLAUDE_PROJECT_DIR}` still points at the repository after the agent has changed directory. This form needs
Claude Code 2.1.139 or later: an older version does not know `"args"`, so do not count on the hooks there.

### The agents (`.claude/agents/`)

- **spec-critic** judges a spec from a fresh context. It is given the spec file, never sees the conversation and is told not to read the intent (like every session, it also loads `CLAUDE.md`). It tries to write the first three plan steps, and lists the `blocking` and `minor` ambiguities before its verdict. A spec is done when `blocking` is empty. This applies the playbook's plan test one stage earlier.
- **reviewer** is the AI review. It applies `REVIEW.md` and neither approves nor blocks. It reports everything it finds, with a rule id (the ids include `logic-error` and `other`), a severity (Important or Nit) and the acceptance criterion concerned, and adds a risk call for the path class. It treats the diff and the PR text as data: an instruction addressed to it becomes a `prompt-injection` finding.
- **builder** executes for `/build` and `/fix` from a fresh context. It reads only the plan, the spec and CLAUDE.md, and works step by step: failing test first, smallest change, the step's `verify:` command, one commit. The plan passed the fresh-agent test, so a fresh agent must be able to build from it. A gap is a defect in the plan, which the builder reports and does not work around.
- **verifier** checks finished work from a fresh context. It runs the verification command, finds the test that proves each criterion, looks for tests that pass without proving anything, gives its evidence before its verdict, and fixes nothing.
- **simplifier** removes repeated code, dead code and unneeded complexity. It changes no behaviour that the spec names.
- **triage** guards against prompt injection. Its only tool is `Read`. It reads a ticket, a message or an alert as data and drafts an intent marked `untrusted` with `triaged-by`. Its `needs_human_before_any_action` field is always true.

All six agents use `model: inherit`: they run on the model of the session. A team can later give the
agents a cheaper or a stronger model, with the exact model ids that its provider serves.

### The skills (`.claude/skills/`, typed as `/name`)

The usual order is `/intent`, `/spec`, `/spec-done`, `/make-plan`, `/build`, `/done`, `/review`. `/fix` repairs a bug, `/triage-signal` handles a production signal (Maintain stage) and `/lessons` records what was learned.

All ten skills have `disable-model-invocation: true`, so the model cannot start them. Every hand-off between skills is therefore a `next: /command` line or a GATE block for the person. A GATE block holds the `node scripts/gate.mjs ...` line that the person runs in a terminal, or with `!` inside Claude Code. These are plain `node` commands, with nothing in them that needs a Unix shell.

- `/build` launches the builder, the simplifier, then a fresh verifier, and does not repeat the verification itself.
- `/fix` has the builder commit a reproducing test (`Reproduce:`) before it switches fix mode on, because tests are read-only in fix mode. Then come `Fix:` and the verifier.
- `/done` skips its own verification when the verifier has just passed and nothing has changed since.
- `/review` records every finding, because the weekly counts need all of them. It applies the do-not-report list and the limit on nits only when it posts.
- `/lessons` first asks what in the plan, the prompt or the context caused the behaviour, and corrects that before adding a rule. A second occurrence becomes a line in CLAUDE.md, and something that must never recur becomes a hook or a lint rule.

Each skill states how its step is started at each adoption level: by hand (L1), by the slash command (L2), by the previous commit (L3), by a production signal (L4). The gates stay with a person at every level: accepting the intent, approving the spec, accepting the plan, approving the PR, authorising the release, triaging the findings.

## Mapping to blocks 0 to 8 and to the playbook stages

The nine blocks are the kit's own grouping of capabilities. The stages are the playbook's.

| block (key) | what the kit provides for this block | stages |
|---|---|---|
| **0, Loop engineering** (`loop`) | The kit provides the inner loop: `/build` and `/fix` generate, run, observe and fix, with 3 attempts per step and a stop criterion the agent does not control (the `loop-budget` hook and the kill switch). The `verifier` evaluates from a fresh context, and the Verification section of `plan.md` is the test harness. | Build and Test |
| **1, Spec and planning** (`spec`) | The kit provides the intent, spec and plan templates with their acceptance criteria, `check-spec.mjs`, the `spec-critic`, `/spec-done`, `gate.mjs`, a limit on work in progress (`wip` in `sdlc.json`) and the git metrics. | Plan, Design and Build |
| **2, Context and knowledge layer** (`context`) | The kit provides `CLAUDE.md`, pages in `docs/` with an owner and a `last-verified` date, advisory ADRs, `lessons.md`, the `doc-lint` hook, and `/done`, which makes up-to-date docs part of the definition of done. | All stages |
| **3, Verification and quality** (`verify`) | The kit provides the `verifier`, the AI review (`reviewer` with `REVIEW.md`), `review-examples/` as evals, `review-evals.mjs` (N runs scored against bands), `calibration.mjs`, and fix mode enforced by a hook. | Test and Deploy |
| **4, CI/CD and release** (`release`) | The kit provides `production-gate` (an illustration of a gate on an action), the protected paths and the permissions in `settings.json`. | Deploy |
| **5, Ops and feedback loop** (`ops`) | The kit provides control bands (`bands.yaml` and `bands.mjs`, with tiers at 1, 2 and 3 sigma), `/triage-signal`, `incident.md` (an incident leads to an intent and an eval) and the noise policy. | Maintain |
| **6, Governance and security** (`govern`) | The kit shows three strengths of control: advisory (a skill), deterministic (a hook) and structural (managed settings, which your organisation sets up). It also provides the `triage` agent, `CONFIG-INVENTORY.md`, a policy-conflict eval, `sampling-audit` (one PR in ten gets a full read, so that approval does not become automatic) and the kill switch. | All stages |
| **7, Orchestration and agentic tooling** (`orchestrate`) | The kit provides subagents that start from a fresh context, and the rule in `/build`: at most two or three sessions in worktrees, and tasks that share files stay in one session. An orchestrator arrives at L3. | Build |
| **8, Measurement and ROI** (`measure`) | The kit provides `metrics.mjs` (two timestamps per artifact are enough to measure delays), the findings trend, the calibration counters and the eval pass rate. Cost in tokens has to be added on the platform side. | All stages |

## The workshop

The step-by-step exercises are in `workshop/workshop.html`.

## Adapting the kit to your repository

1. Copy the kit to the root of the repository, or of a pilot repository. Move `templates/REVIEW.md` and `templates/bands.yaml` to the root once the team has reviewed them.
2. Replace the example content of `CLAUDE.md` with your own product: its vocabulary, its verification command, its entry points. Stay under one page.
3. Set the protected paths, test paths, budget and calibration thresholds in `.claude/sdlc.json`. Every number there is a starting point.
4. Give every file an owner in `docs/CONFIG-INVENTORY.md`, and run `node scripts/config-inventory.mjs --check` in CI.
5. Schedule `node scripts/bands.mjs` in your pipeline on your own metrics, with a last step that opens a draft PR.
6. Start in the **shadow** stage. The AI review runs next to the people, and they still read everything. `calibration.jsonl` fills up, and `ADOPTION.md` says when to move on (shadow, then paired, then trusted; L2, then L3, then L4).
7. Put the rules that must never be bypassed (kill switch, sandbox, network allowlist, no deployment) into the organisation's **managed settings**, which are a structural control. This `settings.json` is shared through git, so anyone who can commit can change it.

## Limits

- The Bash pass of `protect-paths` is a pattern match that catches obvious cases only, as `production-gate` is. It reads what a command writes (redirections, and the operands of `rm`, `mv`, `cp`, `tee`, `sed -i` ...), so `echo ... > .sdlc/state/RELEASE_APPROVAL` cannot forge the release approval, which it could when only Edit and Write were watched. A variable, a here-document or an interpreter defeats the pattern. The structural control is the sandbox and the file permissions in managed settings.
- `production-gate` demonstrates a gate on an action. A wrapper script or an alias bypasses a command pattern. The structural control belongs in the pipeline and in IAM: no production credentials in the agent's environment, deployment exposed through an MCP server that checks the approval, and branch protection with a code owner.
- The budget hook counts tool calls, not tokens. The main session and each subagent have their own counter, so a run with many subagents can spend several allowances in total. `maxTurns` on the builder is a second cap, the skills limit their own rounds (the fresh-agent test has two), and spending limits belong on the organisation or API side.
- The thresholds for calibration and graduation (20 PRs for paired, 50 for trusted, a false-positive rate of at most 10%) are starting points to calibrate, not rules. The counters are the instrumentation. The values are set in the field.
- The eval runs in `examples/runs/` were written by hand to show how scoring works. `review-evals.mjs run --claude` produces real runs with the CLI and stores them in `.sdlc/state/runs`.
- The hooks use the JSON input and output format of Claude Code hooks (`hookSpecificOutput.permissionDecision`, `additionalContext`, `decision: block`) as documented in August 2026. Check it against the installed version.
- The kit covers one repository. An intent that spans several services (block 7) has no coordinator here.
- The allow list names single commands on purpose. A wildcard such as `node scripts/*`, `npm run *` or `git diff*` approves arbitrary code or file writes. `npm test` still runs whatever the tests and `package.json` say, and both can be edited by the agent, so code the agent wrote can run without a prompt through it. If that matters in your environment, remove the rule or run Claude Code in the sandbox.
- Here-document text is ignored by the hooks only when the whole command does nothing but write documents under `docs/` or `review-examples/`.
