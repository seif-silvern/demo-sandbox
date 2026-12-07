# Intent: <one line, in the words of the person who has the idea>

<!--
What makes an intent acceptable (checked by `node scripts/check-spec.mjs --kind intent`):
- every section is filled and no placeholder is left (<...>, TBD, ???)
- Source says trusted or untrusted; an untrusted source (a ticket, a chat message, an alert) carries "triaged-by:"
- open questions may stay open here (the spec resolves them), but each one has an owner
- Decision holds exactly one of: "pending", "accepted by @name on YYYY-MM-DD", "closed by @name on YYYY-MM-DD (reason)".
  `node scripts/gate.mjs accept-intent <slug> --by <name>` writes it and commits. The accepted commit starts the spec stage.
The product owner accepts or closes the intent. An agent never does.
-->

## Requester
@who, role

## Source
trusted (conversation with the requester) | untrusted (ticket #, chat message, production signal), triaged-by: <the agent or person who read it as data>

## Problem
What is wrong or missing today, for whom, with what evidence.

## Desired outcome
What will be observably different when this is done. Not a solution.

## Users and systems affected
- users:
- systems / repositories:

## Constraints
- policies, deadlines, budgets, things that cannot change

## Open questions
- question. owner: @x
- none

## Decision
pending | accepted by @name on YYYY-MM-DD | closed by @name on YYYY-MM-DD (reason)
