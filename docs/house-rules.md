---
owner: @platform-team
last-verified: 2026-12-01
---
# House rules of the Acme Bank API team

One line per rule. Every new spec applies the rules that fit, and cites their ids.
These rules are examples. Replace them with the standards of your own organisation.

- API-01 (Errors): every error answers with the right HTTP status and a JSON body that has an `error` field.
- API-02 (Input): every new query parameter is checked before any call to another service. A wrong value answers 400.
- API-03 (Compatibility): a change never removes or renames a field of an existing response.
- API-04 (Limits): a date range covers 90 days at most. A longer range answers 400.
- SEC-01 (Access): a route checks the role before it does anything else.
- DATA-01 (Privacy): an error message never repeats customer data.
