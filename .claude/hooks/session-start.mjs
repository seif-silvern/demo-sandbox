#!/usr/bin/env node
// owner: @platform-team
// SessionStart: tell the agent the state of the artifact chain, computed by code, before it reads anything else.
//  - whether the kill switch is on, and the tool-call budget
//  - intents in flight compared with the WIP limit (.claude/sdlc.json > wip)
//  - whether fix mode is active
//  - artifacts that fail their deterministic checks (so the session starts by fixing the artifact, not the code)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readEvent, config, root, context } from './_lib.mjs';

readEvent();
const cfg = config();
const lines = [];
const kill = path.join(root, cfg.budget?.killSwitchFile || '.sdlc/state/KILL_SWITCH');
if (fs.existsSync(kill)) lines.push('KILL SWITCH is active: every tool call will be refused until a person deletes the file. Tell the person and stop.');
if (fs.existsSync(path.join(root, '.sdlc/state/FIX_MODE'))) lines.push('Fix mode is active: test files are read-only until the person types /done.');
const list = (d) => (fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.md') && f !== 'README.md') : []);
const intents = list('intent');
const specs = new Set(list('spec'));
const plans = new Set(list('plan'));
const inFlight = intents.filter((f) => !plans.has(f));
const wip = cfg.wip?.maxIntentsInFlight || 5;
// "3 intents", "1 spec": a count followed by the word, with an "s" unless the count is 1
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
lines.push(`Artifact chain: ${count(intents.length, 'intent')}, ${count(specs.size, 'spec')}, ${count(plans.size, 'plan')}. ${inFlight.length} ${inFlight.length === 1 ? 'is' : 'are'} in flight (the limit is ${wip}).${inFlight.length > wip ? ' That is over the limit: finish or close an intent before starting a new one.' : ''}`);
const files = [...intents.map((f) => `intent/${f}`), ...[...specs].map((f) => `spec/${f}`), ...[...plans].map((f) => `plan/${f}`)];
if (files.length && fs.existsSync(path.join(root, 'scripts/check-spec.mjs'))) {
  const r = spawnSync(process.execPath, ['scripts/check-spec.mjs', '--json', '--stage', 'draft', ...files], { cwd: root, encoding: 'utf8' });
  try {
    const failing = JSON.parse(r.stdout).filter((x) => !x.ok).map((x) => x.file);
    if (failing.length) lines.push(`These artifacts fail their deterministic checks: ${failing.join(', ')}. Fix the artifact before the code. To see the findings, run: node scripts/check-spec.mjs <file>`);
  } catch {}
}
const ad = cfg.adoption || {};
// the trigger value from sdlc.json, written as the end of the sentence "stages are started ..."
const startedBy = { manual: 'by hand', 'slash-command': 'by slash commands', commit: 'by the previous commit', 'production-signal': 'by a signal from production' };
if (ad.adoption_level) lines.push(`Adoption profile: level ${ad.adoption_level}, tooling ${ad.tooling}, autonomy ${ad.autonomy}, stages are started ${startedBy[ad.trigger] || `by ${ad.trigger}`}, controls are ${ad.strength}. What starts a stage can be automated. Who approves is always a person.`);
lines.push(`Budget: ${cfg.budget?.maxToolCallsPerSession || 300} tool calls for the main session and for each agent. Commands the person can type: /intent /spec /spec-done /make-plan /build /fix /review /done /triage-signal /lessons. You cannot start them yourself: when one is the next step, ask the person to type it.`);
context('SessionStart', lines.join('\n'));
