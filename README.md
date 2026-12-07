# AI-native SDLC workshop (2 hours)

A guided hands-on with Claude Code, on a fictional bank. You take an idea to working code, then you fix an
incident. A person decides at each gate. Open `workshop/workshop.html` and follow it. It works offline.

## Notice

Reminder: the materials and information we share with you are Anthropic’s Confidential Information under the NDA between our companies. Please don’t forward or redistribute them outside your organization without our prior written permission.

The materials are provided as a reference implementation for demonstration purposes only and are not intended for production use. You are responsible for adapting them to your own use case before relying on them, and they should not be deployed as provided. You should ensure that any agent is appropriately sandboxed before running them. Further guidance is available at https://code.claude.com/docs/en/agent-sdk/secure-deployment

## Start

You need Node.js 22 or later, git and Claude Code 2.1.284 or later. The kit installs nothing and needs no network.

```
npm run preflight   # checks your machine
npm test            # tests the scripts and the hooks
npm start           # builds demo-sandbox/ and starts the application on http://localhost:8787
```

In a second terminal, go to `demo-sandbox/` and start Claude Code. Then follow the page.

`npm run demo:reset` deletes the practice folder, with your work, and builds it again.

## The SG skills

This kit is an example. For real projects, the reference is the SG AI SDLC.

| Step | Practice kit | SG skill |
|---|---|---|
| Intent | `/intent` | `sg-forge-idea` |
| Spec | `/spec` | `sg-spec` |
| Plan | `/make-plan` | `sg-build` (plan step) |
| Code | `/build` | `sg-build` |
| Review | `/review` | `sg-review` |
| Fix | `/fix` | `sg-build` |

## Make it yours

Replace the lines of `docs/house-rules.md` with your own standards, then run `npm run demo:reset`.
Keep the format: `- ID-01 (Topic): one sentence.`

## For the administrator

- The controls are project hooks. If managed settings set `allowManagedHooksOnly`, they do not run.
- All agents use the model of the session. The timings assume auto mode.
- In a sandbox, Claude Code needs write access to `demo-sandbox/` and to a temp folder.
- `npm start` runs the practice application, which includes code written by the agent. It listens on 127.0.0.1.
- Tested on Linux only.

## Limits

- This is teaching material, to adapt. It is not a supported product and not a security control.
- Anyone who can commit can change project hooks. The command checks catch clear cases only. Rules that must
  hold belong in managed settings, the sandbox, branch protection and the pipeline.
- A typed name at a gate is not proof of identity.

`KIT.md` is the reference for the scripts, hooks, agents and skills.
