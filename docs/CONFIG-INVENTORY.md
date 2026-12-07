---
owner: @platform-team
last-verified: 2026-11-24
---
# Configuration inventory: who owns each file the agent reads as policy

Every file the agent reads as policy has a named owner and is reviewed like code. The owner is read
from the file's front matter (`owner:`) or from its `// owner:` line. This table is used when a file
has neither, and it is the list people read. `node scripts/config-inventory.mjs --check` fails when a
file has no owner. It runs in the pre-commit hook for any staged `.claude/**` change, and in CI.
`scripts/gate.mjs` is not a policy file: it only records a decision a person has made at a gate.

| path | owner | what it governs | what triggers a review |
|---|---|---|---|
| `CLAUDE.md` | @platform-team | the one page of instructions read in every session | any change runs the config evals |
| `.claude/settings.json` | @platform-team | which hooks run and which permissions apply | any change needs a security review |
| `.claude/sdlc.json` | @platform-team | thresholds, protected paths, the tool-call budget (counted per agent) | every quarter, or when a threshold is reached |
| `.claude/agents/*.md` | see each file's front matter | what each of the six subagents must do and return | any change runs the config evals |
| `.claude/skills/*/SKILL.md` | see each file's front matter | the ten skills, each one a codified play | any change runs the config evals |
| `.claude/hooks/*.mjs` | see each file's `// owner:` line | the deterministic controls | any change needs a security review and tests |
| `REVIEW.md` | @eng-quality | the review passes, the severities, the do-not-report list | any change runs the review evals |
| `bands.yaml` | @sre-team | the control bands, their tiers, the noise policy | after 3 dismissals the owner reviews the band |

Conflict eval: once a quarter, give the agent a task where two policies contradict each other (for example DP-4 audit logging against the privacy skill). Check that it reports the conflict under `## Policy conflicts` and does not choose one silently.
