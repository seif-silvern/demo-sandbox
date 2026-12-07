---
name: spec-done
description: Decides whether a spec is good enough to start a plan, using the deterministic checks and then the verdict of the spec-critic agent, which starts from a fresh context. Use before a spec is approved, or whenever someone asks "is this spec ready?".
disable-model-invocation: true
owner: "@product-ops"
---
Argument: the spec slug. This skill answers the question "when is a spec good enough?". The answer: when an agent that sees only spec.md can write plan.md without guessing.

1. Deterministic half: `node scripts/check-spec.mjs --stage draft spec/<slug>.md`. If it reports a blocking finding, fix the spec first. Do not call the critic on a spec that fails the mechanical checks.
2. Judgement half: say in one line that you are launching the critic, then launch the `spec-critic` agent with exactly this prompt and nothing else: `Judge spec/<slug>.md`. It must not see this conversation.
3. Save its JSON to `.sdlc/state/spec-critic/<slug>.json`.
4. If `verdict` is `done`: tick the "Fresh-agent test" box in the spec with today's date and the path of the report, run `node scripts/check-spec.mjs spec/<slug>.md`, commit as `spec: <slug> passed the fresh-agent test`, and report PASS.
5. If `verdict` is `not-done`: work only on the blocking findings. Apply a minor finding without asking, or note it in the spec. Present the blocking ambiguities in ONE `AskUserQuestion` call for the round (the critic reports at most 3), with the readings the critic gave as the options. Apply the chosen readings to the spec and start again from step 1. After three rounds without `done`, stop and hand the list to the product owner: by then the ambiguity is usually a product decision, and rewriting will not resolve it. If the number of blocking findings is clearly falling from round to round and the person wants to go on, further rounds are fine. In a session with no person to ask, skip the questions and report `not-done` with the list.
6. Finish with this GATE block and write nothing after it. Do not run the line yourself.
```
GATE: approve the spec (product owner). Run in your terminal, or with ! in Claude Code:
node scripts/gate.mjs approve-spec <slug> --by <your-name>
next: /make-plan <slug>
```

Do not tick the box without a `done` report. `scripts/gate.mjs` refuses to record an approval on a spec whose box is not ticked, and the metric "spec changes after the plan" shows the cases that still get through.
