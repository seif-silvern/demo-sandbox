#!/usr/bin/env node
// Deterministic acceptance checks for the artifact chain (intent.md, spec.md, plan.md).
//
// The playbook says when a stage starts (when the previous artifact is committed) but not when an
// artifact is good enough to be committed. This script runs the checks that need no judgement.
// The checks that need judgement belong to the spec-critic agent (.claude/agents/spec-critic.md).
// Its verdict is recorded in the "Fresh-agent test" section, and this script checks that record.
//
// Usage:
//   node scripts/check-spec.mjs spec/my-feature.md                # kind inferred from path or title
//   node scripts/check-spec.mjs --kind intent intent/x.md
//   node scripts/check-spec.mjs --stage draft spec/x.md           # downgrades the fresh-agent test to minor
//   node scripts/check-spec.mjs --stage approved spec/x.md        # also requires the recorded approval (what /make-plan checks)
//   node scripts/check-spec.mjs --json spec/x.md
// Exit code: 0 = no blocking finding, 1 = at least one blocking finding, 2 = usage error.
import fs from 'node:fs';
import path from 'node:path';
import { readText, sections, parseArgs, table, isMain } from './lib/common.mjs';

const PLACEHOLDERS = /\b(TBD|TODO|FIXME|XXX|lorem ipsum)\b|\?\?\?|<[^>\n]{2,60}>/i;
const VAGUE = [
  'fast', 'quickly', 'robust', 'user-friendly', 'intuitive', 'easy', 'simple', 'scalable', 'appropriate',
  'reasonable', 'as needed', 'if necessary', 'properly', 'efficiently', 'seamless', 'performant', 'etc',
];
const VAGUE_RE = new RegExp(`\\b(${VAGUE.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i');
const NUMERIC_RE = /\b\d+(\.\d+)?\s*(%|ms|s|sec|seconds?|min|minutes?|h|hours?|days?|req|rps|kb|mb|gb|users?|items?|x)\b/i;
const GWT_WORDS = ['given', 'when', 'then'];
/**
 * An acceptance criterion is testable when it carries a measurable value, or when it is written as a
 * scenario. A single "when" does not make a scenario: at least two of given/when/then must be present.
 */
export function isTestable(ac) {
  if (NUMERIC_RE.test(ac)) return true;
  return GWT_WORDS.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(ac)).length >= 2;
}

const REQUIRED = {
  intent: ['Requester', 'Source', 'Problem', 'Desired outcome', 'Users and systems affected', 'Constraints', 'Open questions', 'Decision'],
  spec: ['Intent', 'Problem', 'Outcome', 'Users and systems', 'Requirements', 'Acceptance criteria', 'Non-functional requirements', 'Constraints and policies', 'Policy conflicts', 'Open questions', 'Out of scope', 'Fresh-agent test', 'Approval'],
  plan: ['Spec', 'Approach', 'Steps', 'Verification', 'Rollback', 'Fresh-agent test'],
};

export function inferKind(file, text) {
  const t = text.match(/^#\s*(intent|spec|plan)\b/im);
  if (t) return t[1].toLowerCase();
  const p = file.replace(/\\/g, '/').replace(/^\.\//, '');
  // Every caller passes a path relative to the root ("intent/x.md"). `startsWith` matches that form,
  // which a search for "/intent/" alone does not.
  for (const k of ['intent', 'spec', 'plan']) if (p.startsWith(`${k}/`) || p.includes(`/${k}/`) || path.basename(p).startsWith(k)) return k;
  return 'spec';
}

const DECIDED = /^(accepted|closed|approved) by @[\p{L}\p{N}_.-]+ on \d{4}-\d{2}-\d{2}\b/iu;
/**
 * A gate field (an intent's Decision, a spec's Approval) holds exactly one of "pending" or
 * "<verb> by @name on YYYY-MM-DD". The template's list of choices ("pending | accepted by @po on ...")
 * is a placeholder. An earlier version of this check accepted the unedited list, because the list
 * contains the word "accepted".
 */
export function gateState(body) {
  const line = (body || '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  if (line.includes('|')) return { state: 'template', line };
  if (/^pending\b/i.test(line)) return { state: 'pending', line };
  if (DECIDED.test(line)) return { state: 'decided', line };
  return { state: 'unclear', line };
}

function bullets(sectionText, { nestedNotes = false } = {}) {
  return (sectionText || '')
    .split(/\r?\n/)
    // with nestedNotes, an indented bullet is a note on the item above it, unless it is itself a step
    .filter((l) => !nestedNotes || !/^\s{2,}[-*]\s+(?!(?:\[[ xX]\]\s*)?S-\d)/.test(l))
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+/.test(l))
    .map((l) => l.replace(/^[-*]\s+/, ''));
}

/** Run all checks. Returns { kind, findings: [{id, severity, message}], ok } */
export function check(file, text, opts = {}) {
  const kind = opts.kind || inferKind(file, text);
  const stage = opts.stage || 'done';
  const sec = sections(text);
  const f = [];
  const blocking = (id, message) => f.push({ id, severity: 'blocking', message });
  const minor = (id, message) => f.push({ id, severity: 'minor', message });
  const get = (name) => sec.get(name) ?? '';
  const isEmpty = (name) => !get(name).replace(/<!--[\s\S]*?-->/g, '').trim();

  // C1: the required sections are present and not empty
  for (const s of REQUIRED[kind] || []) {
    if (!sec.has(s)) blocking('C1', `missing section "## ${s}"`);
    else if (isEmpty(s)) blocking('C1', `section "## ${s}" is empty`);
  }

  // C2: no placeholder is left. Comments and code spans are replaced by spaces CHARACTER BY
  // CHARACTER, so the line numbers reported are those of the file. Autolinks and e-mail addresses
  // in angle brackets are prose, not placeholders, and are blanked the same way.
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  const body = text
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/<https?:\/\/[^>\s]+>/g, blank)
    .replace(/<[^<>@\s]+@[^<>\s]+>/g, blank);
  const lines = body.split(/\r?\n/);
  lines.forEach((l, i) => {
    if (PLACEHOLDERS.test(l)) blocking('C2', `line ${i + 1}: placeholder left ("${l.trim().slice(0, 60)}")`);
  });

  // C3: an unresolved open question needs an owner and a due date (in an intent, an owner is enough)
  for (const q of bullets(get('Open questions'))) {
    if (/^none\b/i.test(q)) continue;
    const resolved = /^\[x\]/i.test(q);
    if (resolved) continue;
    const hasOwner = /owner:\s*@?\S+/i.test(q);
    const hasDue = /due:\s*\d{4}-\d{2}-\d{2}/i.test(q);
    if (kind === 'intent') {
      if (!hasOwner) minor('C3', `open question without owner: "${q.slice(0, 60)}"`);
    } else if (!hasOwner || !hasDue) {
      blocking('C3', `unresolved open question needs "owner: @x" and "due: YYYY-MM-DD": "${q.slice(0, 60)}"`);
    }
  }

  if (kind === 'intent') {
    // I1: an untrusted source must say who triaged it (the triage agent or a person)
    const src = get('Source');
    if (/untrusted/i.test(src) && !/triaged-by:\s*\S+/i.test(src)) blocking('I1', 'untrusted source (ticket, chat, alert) must carry "triaged-by: <agent or person>"');
    if (!/\b(trusted|untrusted)\b/i.test(src)) blocking('I1', 'Source must state "trusted" or "untrusted"');
    // I2: the decision is recorded
    const dec = gateState(get('Decision'));
    if (dec.state === 'template') blocking('I2', 'Decision still holds the template\'s list of choices: keep one ("pending", or "accepted by @name on YYYY-MM-DD", or "closed by @name on YYYY-MM-DD (reason)")');
    else if (dec.state === 'unclear') blocking('I2', `Decision must read "pending" or "accepted|closed by @name on YYYY-MM-DD": "${dec.line.slice(0, 60)}"`);
    else if (stage !== 'draft' && dec.state !== 'decided') blocking('I2', 'Decision must be "accepted" or "closed" (by whom, when) before the intent starts a spec');
    if (/untrusted/i.test(src) && /triaged-by:\s*pending\b/i.test(src) && /^accepted\b/i.test(dec.line)) blocking('I1', 'an untrusted source is triaged before the intent is accepted: "triaged-by: pending" (run /triage-signal first)');
  }

  if (kind === 'spec') {
    // S1: the link to the intent exists
    const intentLink = get('Intent').match(/\]\(([^)]+\.md)\)/) || get('Intent').match(/(?:^|\s)((?:[\w./-]+\/)?[\w-]+\.md)/);
    if (!intentLink) blocking('S1', 'Intent section must link to the intent file (intent/<slug>.md)');
    else if (opts.checkLinks !== false) {
      const target = path.resolve(path.dirname(file), intentLink[1]);
      if (!fs.existsSync(target)) minor('S1', `intent file not found at ${intentLink[1]}`);
    }
    // S2: the requirements are numbered
    const reqs = bullets(get('Requirements'));
    const reqIds = reqs.map((r) => (r.match(/^\**(R-\d+)/) || [])[1]).filter(Boolean);
    if (reqs.length === 0) blocking('S2', 'no requirement listed');
    reqs.forEach((r) => { if (!/^\**R-\d+/.test(r)) blocking('S2', `requirement without id (expected "R-n:"): "${r.slice(0, 60)}"`); });
    // S3: each acceptance criterion has an id, can be tested, uses no vague word, and names the R-n it proves
    const acs = bullets(get('Acceptance criteria'));
    if (acs.length === 0) blocking('S3', 'no acceptance criterion listed');
    const covered = new Set();
    for (const ac of acs) {
      if (/\bmanual(ly)?[ -](check|checked|test|tested|verified|verification|inspection)\b|\b(checked|verified|tested) (manually|by hand)\b/i.test(ac)) blocking('S3', `${(ac.match(/AC-\d+/) || ['criterion'])[0]}: needs an automated test. Word it so that a test can prove it; a manual check can only be an extra, under Non-functional requirements`);
      const id = (ac.match(/^\**(AC-\d+)/) || [])[1];
      if (!id) blocking('S3', `acceptance criterion without id (expected "AC-n:"): "${ac.slice(0, 60)}"`);
      if (!isTestable(ac)) blocking('S3', `${id || 'AC'} is not testable: use Given/When/Then (at least two of the three) or a measurable value: "${ac.slice(0, 60)}"`);
      const v = ac.match(VAGUE_RE);
      if (v) blocking('S3', `${id || 'AC'} uses a vague word ("${v[1]}"): replace with a measurable statement`);
      for (const m of ac.matchAll(/\b(R-\d+)\b/g)) covered.add(m[1]);
    }
    for (const r of reqIds) if (!covered.has(r)) blocking('S4', `${r} is not covered by any acceptance criterion (add "(R-n)" to the AC that proves it)`);
    // S5: the policy conflicts are resolved
    for (const c of bullets(get('Policy conflicts'))) {
      if (/^none\b/i.test(c)) continue;
      if (!/^\[x\]/i.test(c) || !/decision:/i.test(c) || !/owner:\s*@?\S+/i.test(c)) blocking('S5', `policy conflict must be "[x] ... decision: ... owner: @x": "${c.slice(0, 60)}"`);
    }
    // S6: the non-functional requirements are not empty (C1 checks that), and "n/a" needs a reason
    const nfr = get('Non-functional requirements');
    if (/^\s*n\/?a\s*$/i.test(nfr)) blocking('S6', 'non-functional requirements: "n/a" must be justified (write "n/a, because" followed by the reason)');
    // S7: the fresh-agent test is recorded
    const fat = get('Fresh-agent test');
    const passed = /\[x\]/i.test(fat) && /zero blocking/i.test(fat);
    if (!passed) (stage !== 'draft' ? blocking : minor)('S7', 'fresh-agent test not recorded: run the spec-critic agent on this file alone and tick the box with the report path');
    // S9: the approval is recorded in the spec itself. Before this rule a spec had no place to record
    // its approval: the plan's header recorded it afterwards, and the approval command that the
    // person pasted changed no file. /make-plan runs this check with `--stage approved` before it starts.
    const appr = gateState(get('Approval'));
    if (sec.has('Approval')) {
      if (appr.state === 'template') blocking('S9', 'Approval still holds the template\'s list of choices: keep one ("pending", or "approved by @name on YYYY-MM-DD")');
      else if (appr.state === 'unclear') blocking('S9', `Approval must read "pending" or "approved by @name on YYYY-MM-DD": "${appr.line.slice(0, 60)}"`);
      else if (stage === 'approved' && appr.state !== 'decided') blocking('S9', 'the spec is not approved yet: a person runs `node scripts/gate.mjs approve-spec <slug> --by <name>`');
      else if (appr.state === 'decided' && !passed) blocking('S9', 'the spec is marked approved but the fresh-agent test is not recorded: run /spec-done first');
    }
    // S8: length and number of items. A spec with many requirements is usually redesigning the
    // product instead of specifying one change: a change to one screen has 3 to 6 requirements.
    // These findings are minor, never blocking, so a feature that really is large can still be
    // committed, and the person at the gate sees the warning.
    const words = body.split(/\s+/).filter(Boolean).length;
    if (words > 2000) minor('S8', `spec is ${words} words; above 2000 words an agent reads it less reliably: split it`);
    if (reqs.length > 8) minor('S8', `${reqs.length} requirements; more than 8 usually means the spec is redesigning, not specifying: remove some, or split the intent`);
    if (acs.length > 12) minor('S8', `${acs.length} acceptance criteria; more than 12 usually means the spec is redesigning, not specifying: remove some, or split the intent`);
  }

  if (kind === 'plan') {
    const specLink = get('Spec').match(/\]\(([^)]+\.md)\)/) || get('Spec').match(/(?:^|\s)((?:[\w./-]+\/)?[\w-]+\.md)/);
    if (!specLink) blocking('P1', 'Spec section must link to the spec file (spec/<slug>.md)');
    const steps = bullets(get('Steps'), { nestedNotes: true });
    if (steps.length === 0) blocking('P2', 'no step listed');
    for (const s of steps) {
      const id = (s.match(/\b(S-\d+)\b/) || [])[1] || 'step';
      if (!/\bAC-\d+\b/.test(s)) blocking('P2', `${id} does not reference an acceptance criterion (AC-n)`);
      if (!/verify:/i.test(s)) blocking('P2', `${id} has no "verify:" command: the loop must be able to check every step`);
      else {
        const how = s.slice(s.search(/verify:/i) + 7);
        if (!/`[^`]+`/.test(how) || /\bmanual(ly)?\b|\bby hand\b|\bin (the|a) browser\b/i.test(how.replace(/`[^`]+`/g, ''))) {
          blocking('P2', `${id}: "verify:" must be an automated command in backticks. A check by a person can be an extra, never the proof`);
        }
      }
    }
    const ver = get('Verification');
    if (!/`[^`]+`/.test(ver)) blocking('P3', 'Verification must name one command in backticks that exits non-zero on failure');
    const fat = get('Fresh-agent test');
    if (!/\[x\]/i.test(fat)) (stage !== 'draft' ? blocking : minor)('P4', 'fresh-agent test not ticked: an engineer (or agent) who never saw the conversation must be able to implement this plan');
  }

  return { kind, file, findings: f, ok: !f.some((x) => x.severity === 'blocking') };
}

function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['json'] });
  if (args._.length === 0) {
    console.error('usage: check-spec.mjs [--kind intent|spec|plan] [--stage draft|done|approved] [--json] <file>...');
    process.exit(2);
  }
  let exit = 0;
  const results = [];
  for (const file of args._) {
    const res = check(file, readText(file), { kind: args.kind, stage: args.stage });
    results.push(res);
    if (!res.ok) exit = 1;
  }
  if (args.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const r of results) {
      console.log(`\n${r.ok ? 'PASS' : 'FAIL'}  ${r.file}  (${r.kind}, ${r.findings.filter((x) => x.severity === 'blocking').length} blocking, ${r.findings.filter((x) => x.severity === 'minor').length} minor)`);
      if (r.findings.length) console.log(table(r.findings.map((x) => [x.id, x.severity, x.message]), ['rule', 'severity', 'message']));
      if (r.ok && r.kind === 'spec') console.log('Deterministic checks passed. The checks that need judgement are made by the spec-critic agent (see .claude/agents/spec-critic.md).');
    }
  }
  process.exit(exit);
}

if (isMain(import.meta.url)) main();
