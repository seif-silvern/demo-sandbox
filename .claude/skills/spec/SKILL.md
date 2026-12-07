---
name: spec
description: Writes spec/<slug>.md from an accepted intent, within the limits set by the organisation's policy skills (Design stage, play 2). Use when an intent's Decision says accepted.
disable-model-invocation: true
owner: "@product-ops"
---
Argument: the intent slug. Precondition: the Decision in `intent/<slug>.md` starts with `accepted`.

1. Read the intent, `CLAUDE.md`, `docs/house-rules.md` (cite the id of each rule you apply under Constraints and policies, and turn it into a requirement when it changes the behaviour), and the organisation's policy skills (for example security, compliance, brand or UX, whichever are installed). Read the parts of the codebase the intent names. Do not redesign what exists.
2. Copy `templates/spec.md` (in the `templates/` folder at the repository root) to `spec/<slug>.md` and fill it. The rules that matter most:
   - Write the smallest spec that covers the intent. A requirement is something the requester asked for or a policy demands. It is never something you thought of while writing. As a rule of thumb, a change that fits on one screen has 3 to 6 requirements. One or two more is fine when each is something the requester or a policy asked for. If you need many more (`check-spec` points it out above 8), you are probably redesigning: cut, or split the intent.
   - Say what, not how. Requirements do not choose an implementation, for example a rendering strategy, a file layout or a component. Those belong in the plan. The exception is an interface that other code or a test depends on (a function signature, a route, an error format): state it, because leaving it out is an ambiguity. When you must state how the system behaves today, check it in the code first and state it as fact. The critic reads the code too, and a wrong statement about the existing system is a blocking finding that affects everything built on it.
   - Every requirement `R-n` is proven by at least one acceptance criterion that names it, written `AC-m (R-n)`. The two numbers need not match, and one criterion can name several requirements. Write each criterion as Given/When/Then or with a measurable value.
   - Every criterion must be provable by an automated test that the plan's verification command runs, because the verifier accepts no other proof. For behaviour in a page, state what a test can observe without a browser (the HTML returned, the request a function builds, the HTTP answer). A check by a person can be listed as an extra under Non-functional requirements. It is never a criterion.
   - Every open question from the intent is resolved here, or carries `owner: @x due: YYYY-MM-DD`. Reading the code can settle a fact about the system as it is. What the system should do is not yours to settle: ask the person who typed `/spec` (next rule), or leave the question open with its owner.
   - When a requirement can be read two ways, do not choose a reading yourself. Collect such cases while you draft and put them to the product owner in ONE `AskUserQuestion` call (up to 4 questions, one option per reading). The person who typed `/spec` expects these questions, so ask them in every permission mode, auto mode included. Record each choice in the spec. Anything beyond four goes to Open questions with an owner and a due date. A reading you guessed is exactly the defect the spec-critic looks for.
   - Where two policies contradict each other, write the conflict under `## Policy conflicts` with the owner of each policy. Do not choose between them silently. The product owner resolves it with the owners.
   - State the non-functional requirements, or write "n/a" with the reason.
   - Use "Out of scope" fully. List everything the intent excluded, and every neighbouring thing you were tempted to change while reading.
   - Leave `## Approval` as `pending`.
3. Run `node scripts/check-spec.mjs --stage draft spec/<slug>.md` until it passes.
4. Commit as `spec: <title> (draft)`.
5. If you asked no question, say so. If you had to choose a reading yourself all the same, list each one, one line each, so that the product owner can correct it before `/spec-done`. Then finish with this GATE block and write nothing after it:
```
GATE: the draft is committed. The judgement check comes next.
next: /spec-done <slug>
```
(Approval happens after /spec-done returns `done`. Its GATE block holds the approval line.)

How to measure: `node scripts/metrics.mjs` reports the delay from intent to spec, which is the early signal, and the number of spec changes after the first plan, which is the late signal that the bar for "done" was too low.
