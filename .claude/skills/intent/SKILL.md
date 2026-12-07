---
name: intent
description: Records an idea as intent/<slug>.md in the requester's own words (Plan stage, play 1). Use when someone describes a problem or a wish. It does not design a solution.
disable-model-invocation: true
owner: "@product-ops"
---
Record what the requester wants, not a solution. Argument: a short title, or nothing (then ask for the problem in one question).

1. Copy `templates/intent.md` (in the `templates/` folder at the repository root, not inside this skill's folder) to `intent/<slug>.md`. The slug is the title in kebab-case, five words at most.
2. Fill it from the conversation with the requester. Keep their words and do not add scope. Source = `trusted (conversation with @requester on <date>)`. Set Decision to `pending (<today>)`. If the input comes from anywhere other than a conversation with the requester (for example a ticket, a chat message, an email or an alert), stop and use `/triage-signal` instead.
3. Ask few questions. Make at most ONE `AskUserQuestion` call for the whole intent. Put into it the ambiguities that matter most (the tool takes up to 4), each with concrete options. Record the answers in the intent. Every remaining ambiguity becomes an open question with an owner. Do not ask a second round. This applies to interactive sessions. When a ticket or a form triggers this skill (adoption level L3), ask nothing and leave the questions open with owners.
4. Run `node scripts/check-spec.mjs --kind intent --stage draft intent/<slug>.md` and fix what it reports.
5. Check the work in progress. The number of files in `intent/` minus the number in `plan/` must stay at or below `wip.maxIntentsInFlight` in `.claude/sdlc.json`. If it is exceeded, say so and ask which intent to close or finish first.
6. Commit with the message `intent: <title>`. The Decision is still pending at this point. A product owner accepts or closes the intent at the gate below.
7. Finish with this GATE block and write nothing after it. It holds the exact line the person runs. Do not run it yourself: `scripts/gate.mjs` records a person's decision, and a hook refuses it when the agent tries.
```
GATE: accept the intent (product owner). Run in your terminal, or with ! in Claude Code:
node scripts/gate.mjs accept-intent <slug> --by <your-name>
next: /spec <slug>
```
(To close the intent instead: `node scripts/gate.mjs close-intent <slug> --by <your-name> --reason "<why>"`.)

How this step is started, by adoption level: at L1 a person writes the file by hand; at L2 a person types this command; at L3 an accepted ticket or form creates the file. At every level a person accepts the intent.
