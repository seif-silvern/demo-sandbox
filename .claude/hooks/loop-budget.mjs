#!/usr/bin/env node
// owner: @platform-team
// PreToolUse (all tools): two limits on the loop itself, so that a run that goes wrong is stopped.
//  1. Kill switch: if .sdlc/state/KILL_SWITCH exists, every tool call is refused. A person creates the
//     file (`touch .sdlc/state/KILL_SWITCH`) and deletes it. No agent may delete it (protect-paths).
//  2. Budget: counts tool calls, warns at 80% of the cap and refuses every call above the cap. The agent
//     has no control over the cap, so the loop cannot decide to keep going. The main session and each
//     subagent have their own counter (see below). `maxTurns` in an agent's front matter is the other
//     deterministic cap.
// Real spending limits are set in the API or organisation settings. This hook is a local, visible limit only.
import fs from 'node:fs';
import path from 'node:path';
import { readEvent, config, statePath, root, deny, allow } from './_lib.mjs';

const ev = readEvent();
const cfg = config().budget || {};
const kill = path.join(root, cfg.killSwitchFile || '.sdlc/state/KILL_SWITCH');
if (fs.existsSync(kill)) {
  const who = fs.readFileSync(kill, 'utf8').trim();
  deny(`KILL SWITCH is active (${kill}${who ? `: ${who}` : ''}). Every tool call is refused until a person deletes that file. Stop, and tell the person what you were doing.`);
}
const max = cfg.maxToolCallsPerSession || 300;
// A subagent's tool calls arrive with the parent's session_id plus an agent_id. When the counter was
// keyed on session_id alone, the builder, the verifier, the reviewer and the main session all shared one
// allowance, so a long run reached the cap and every tool call was refused from then on. Hence one
// counter per agent.
const safe = (s) => String(s).replace(/[^\w-]/g, '_');
const who = ev.agent_id ? `${safe(ev.session_id || 'unknown')}--${safe(ev.agent_id)}` : safe(ev.session_id || 'unknown');
const file = statePath('budget', `${who}.json`);
fs.mkdirSync(path.dirname(file), { recursive: true });
let state = { calls: 0, started: new Date().toISOString() };
try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
state.calls++;
state.last = ev.tool_name;
fs.writeFileSync(file, JSON.stringify(state));
if (state.calls > max) deny(`Tool-call budget used up: this is call ${state.calls} and the limit is ${max} (counted separately for the main session and for each agent). This call is refused. Stop, summarise what is done and what is not, and hand over to the person. Only a person can raise the limit (in .claude/sdlc.json) or start a new session.`);
const warnAt = Math.floor(max * (cfg.warnAt || 0.8));
if (state.calls === warnAt) allow(`Tool-call budget: ${state.calls} of ${max} calls used. Finish the current step, run the verification command and report the result. Do not start anything new.`);
allow();
