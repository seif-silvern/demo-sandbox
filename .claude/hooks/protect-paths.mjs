#!/usr/bin/env node
// owner: @platform-team
// PreToolUse (Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell): a deterministic check on where the agent may write.
//  - protectedPaths (.claude/sdlc.json): infra, workflows, secrets, migrations, CODEOWNERS. Refused.
//  - control files: the files that define the agent's own limits (sdlc.json, settings.json, the hooks,
//    the agents, the skills, REVIEW.md) and the state files that only a person writes (kill switch,
//    release approval). A check the agent can edit does not protect anything, so these are refused too.
//  - fix mode (.sdlc/state/FIX_MODE exists, created by /fix): test files are read-only. The failing test
//    was committed before the fix, and the fix may not change it. /done removes the marker.
//
// Bash is covered because a check that looks only at Edit and Write is bypassed by a shell redirection:
// `echo "approved-by: x" > .sdlc/state/RELEASE_APPROVAL` would otherwise forge the release approval.
// The Bash check reads write targets only (redirection targets and the arguments of a write verb), not
// every token of the command. A path that only appears in a string, or is passed to `node` or `cat`, is
// not a write and is allowed. It is still a pattern match, so it catches the obvious cases only and is not
// a sufficient control: a variable, a here-doc or an interpreter gets past it. The real control is the
// sandbox and file permissions (managed settings), as for production-gate.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { readEvent, config, root, deny, allow, matches, filesOf, psWriteTargets, psRunsGate, withoutDocumentBodies } from './_lib.mjs';

// Files that define what the agent may do. Only a person edits them. An approval with a name and an
// expiry (CONTROL_EDIT_APPROVAL) can unlock them for a limited time.
const CONTROL_PATHS = [
  '.claude/sdlc.json',
  '.claude/settings.json',
  '.claude/settings.local.json',
  '.claude/hooks/**',
  '.claude/agents/**',
  '.claude/skills/**',
  // the checks and the gate live here, and the allow list runs some of them without asking
  'scripts/**',
  'REVIEW.md',
  'templates/REVIEW.md',
];
// The approval files themselves can be written only by a person, and no approval unlocks them. Otherwise
// an approval to edit a skill would also let the agent forge a release approval, and an unprotected
// control-edit approval would let the agent approve itself.
// The list is built below from the same config the gates read (budget.killSwitchFile,
// productionGate.approvalFile): if a gate reads a path that this check ignores, the agent can forge that file.
// FIX_MODE is deliberately not a control path: /fix creates it and /done removes it, both run by the agent.
// CLAUDE.md is deliberately not one either: /lessons adds a dated line to it the second time a mistake
// occurs, so the agent must be able to write it. Changes to it are controlled by review, not by this hook.

// A person authorises a change to a control file the same way they authorise a release: by writing an
// approval file that the agent cannot write, with a name and an expiry. Without it the agent proposes the diff.
const CONTROL_APPROVAL = '.sdlc/state/CONTROL_EDIT_APPROVAL';
const CONTROL_APPROVAL_MAX_AGE_MIN = 60;

const WRITE_VERBS = /^(rm|mv|cp|tee|touch|truncate|dd|ln|install|chmod|chown)$/;

/** The paths a shell command actually writes to: redirection targets and the operands of a write verb. */
export function bashWriteTargets(cmd) {
  // Bash ignores quotes in a # comment and in a here-document, so an apostrophe there could pair with a quote several
  // lines down and hide the lines between. Each line is therefore also read on its own: a write found either way counts.
  return [...targetsOf(cmd), ...String(cmd).split('\n').flatMap(targetsOf)];
}

function targetsOf(cmd) {
  const targets = [];
  // A ">", a ";" or a "|" inside a quoted string is text (`git commit -m "a > b"`, `echo "x > REVIEW.md"`). So every quoted
  // string, and every character after a backslash, is replaced by a placeholder. A placeholder gives its text back, without
  // the quotes, once the command is split into words: `rm "test/a b.test.js"` names a file. A # comment is dropped: a # that
  // starts a word, not one after an escaped character, nor one between backticks, which are kept as they are.
  const quoted = [];
  const putBack = (s) => s.replace(/\0(\d+)\0/g, (_, n) => quoted[n]);
  const text = String(cmd).replace(/(?<=^|(?:^|[^\\])[\s;&|(])#[^\n]*|\\[^]|\$'(?:[^'\\]|\\.)*'|`(?:[^`\\\n]|\\.)*`|"(?:[^"\\]|\\.)*"|'[^']*'/g, (q) => (q[0] === '#' ? '' : q[0] === '`' ? q : `\0${quoted.push(q[0] === '\\' ? q[1] : q[0] === '$' ? q.slice(2, -1) : q.slice(1, -1)) - 1}\0`));
  const REDIRECTION = /(?:(?<=^|\s)\d+)?(&>>?|>\||>&|>>?|<<?<?)\s*([^\s<>&]+)/g;
  for (const segment of text.split(/\s*(?:;|&&|\|\||(?<!>)\||(?<![>&])&(?![>&])|\n)\s*/)) {
    if (!segment.trim()) continue;
    for (const [, operator, target] of segment.matchAll(REDIRECTION)) {
      // `<` reads, and `>&2` or `>&-` names a stream that is already open, not a file
      if (!operator.startsWith('<') && !(operator === '>&' && /^(\d+|-)$/.test(target))) targets.push(putBack(target));
    }
    // The redirections are taken out before the words are counted. Otherwise the last operand of
    // `cp a REVIEW.md > log` would seem to be `log`.
    const tokens = segment.replace(REDIRECTION, ' ').trim().split(/\s+/).filter(Boolean).map(putBack);
    while (/^\w+=/.test(tokens[0] || '')) tokens.shift(); // `LANG=C cp a b` runs cp
    let verb = (tokens[0] || '').replace(/^.*\//, '');
    let args = tokens.slice(1);
    if (verb === 'sudo' || verb === 'command' || verb === 'env') {
      verb = (args[0] || '').replace(/^.*\//, '');
      args = args.slice(1);
    }
    const operands = args.filter((a) => !a.startsWith('-'));
    if (verb === 'git') {
      if (/^(checkout|restore|clean|rm|mv)$/.test(args[0] || '')) targets.push(...operands.slice(1));
      // git diff, log and show write a file with --output
      args.forEach((a, i) => { const m = a.match(/^--output(?:=(.+))?$/); if (m && (m[1] || args[i + 1])) targets.push(m[1] || args[i + 1]); });
    } else if (verb === 'sed') {
      // sed -i '<script>' file...: the first operand is the script, unless -e or -f gave it, and the others are edited in place
      const scriptInFlag = args.some((a) => /^(-[A-Za-z]*[ef]|--expression|--file)/.test(a));
      if (args.some((a) => /^-\S*i/.test(a))) targets.push(...operands.slice(scriptInFlag ? 0 : 1));
    } else if (/^(cp|ln|install)$/.test(verb)) {
      // these read their sources and write only their last operand: `cp templates/REVIEW.md REVIEW.md`
      // does not modify the template
      args.forEach((a, i) => {
        const m = a.match(/^(?:-t|--target-directory)(?:=(.+))?$/);
        if (m && (m[1] || args[i + 1])) targets.push(`${(m[1] || args[i + 1]).replace(/^["']|["']$/g, '').replace(/\/+$/, '')}/_`);
      });
      if (operands.length) {
        const dest = operands[operands.length - 1].replace(/^["']|["']$/g, '');
        targets.push(dest);
        // copying into a folder writes a file of the same name inside it
        const into = path.resolve(root, dest);
        if (dest.endsWith('/') || (fs.existsSync(into) && fs.statSync(into).isDirectory())) {
          for (const from of operands.slice(0, -1)) targets.push(`${dest.replace(/\/+$/, '')}/${path.posix.basename(from.replace(/^["']|["']$/g, ''))}`);
        }
        if (verb === 'cp' && args.some((a) => /^-[a-zA-Z]*[rR]|^--recursive/.test(a))) targets.push(`${dest.replace(/\/+$/, '')}/_`);
      }
    } else if (WRITE_VERBS.test(verb)) {
      targets.push(...operands.map((a) => (verb === 'dd' ? a.replace(/^of=/, '') : a)));
      // removing or moving a folder changes what is inside it
      if (verb === 'rm' || verb === 'mv') targets.push(...operands.map((o) => `${o.replace(/^["']|["']$/g, '').replace(/\/+$/, '')}/_`));
    }
  }
  return targets
    .map((t) => t.replace(/^["']|["']$/g, ''))
    .filter((t) => t && !/^[<>|&]/.test(t));
}

const ev = readEvent();
const onPowerShell = ev.tool_name === 'PowerShell';
// Windows paths, and PowerShell names, are case-insensitive
// and so are the default file systems of macOS and Windows: matching without case is the safe side everywhere
const hit = (rel, globs) => matches(rel, globs, { ignoreCase: true });
const cfg = config();
const fixMode = fs.existsSync(path.join(root, '.sdlc', 'state', 'FIX_MODE'));

// Both the configured locations and the defaults: changing the config must never leave a default path unprotected.
const HUMAN_ONLY = [
  cfg.budget?.killSwitchFile || '.sdlc/state/KILL_SWITCH',
  cfg.productionGate?.approvalFile || '.sdlc/state/RELEASE_APPROVAL',
  CONTROL_APPROVAL,
  '.sdlc/state/KILL_SWITCH',
  '.sdlc/state/RELEASE_APPROVAL',
];

/** An approval by a named person, with an expiry, for a change to a control file. The agent cannot write it. */
function controlApproval() {
  const file = path.join(root, CONTROL_APPROVAL);
  if (!fs.existsSync(file)) return null;
  const by = (fs.readFileSync(file, 'utf8').match(/approved-by:\s*(.+)/i) || [])[1];
  if (!by) return null;
  const ageMin = (Date.now() - fs.statSync(file).mtimeMs) / 60000;
  if (ageMin > CONTROL_APPROVAL_MAX_AGE_MIN) return null;
  return { by: by.trim(), ageMin: Math.round(ageMin) };
}

function verdict(file) {
  const rel = path.relative(root, path.resolve(root, file)).replace(/\\/g, '/');
  if (hit(rel, HUMAN_ONLY)) {
    return { deny: `Refused: ${rel} can be written only by a person, never by the agent, and no approval changes that. If this file needs to change, ask the person to change it themselves.` };
  }
  if (hit(rel, CONTROL_PATHS)) {
    const ok = controlApproval();
    if (ok) return { allow: `Allowed: ${rel} is a control file, and ${ok.by} approved changes to control files ${ok.ageMin} minutes ago (${CONTROL_APPROVAL}). In the PR description, say which limit this change affects and why.` };
    return { deny: `Refused: ${rel} is a control file (it defines the agent's own limits), so only a person edits it. Write the proposed diff in your answer and stop. If the person wants this session to make the change, they write ${CONTROL_APPROVAL} themselves (one line: "approved-by: name"). That approval is valid for ${CONTROL_APPROVAL_MAX_AGE_MIN} minutes.` };
  }
  if (hit(rel, cfg.protectedPaths || [])) {
    return { deny: `Refused: ${rel} is a protected path (listed under protectedPaths in .claude/sdlc.json). Describe the change in the PR description or in the plan. A person applies it.` };
  }
  if (fixMode && hit(rel, cfg.testPaths || [])) {
    return { deny: `Refused: fix mode is active, so test files are read-only, and ${rel} is a test file. The failing test was committed before the fix. Change the code until that test passes. If the test itself is wrong, stop and say so: a person decides. Fix mode ends when the person types /done.` };
  }
  return null;
}

function decide(files, onShell = false) {
  let note;
  for (const f of files) {
    const v = verdict(f);
    if (!v) continue;
    if (v.deny) deny(onShell ? `${v.deny}\n(This refusal came from a pattern match on a shell command. A command that the pattern misses is still not permitted.)` : v.deny);
    note = v.allow;
  }
  allow(note);
}

// The gates are decisions made by a person. scripts/gate.mjs records one (it edits the artifact and commits),
// so the agent must not run it: the person pastes the GATE line into their own terminal, or runs it with `!`.
const runsGate = (cmd) => String(cmd).split(/\s*(?:;|&&|\|\||\||(?<![>&])&(?![>&])|\n)\s*/).some((seg) =>
  /^(?:(?:sudo|command|env)\s+)*(?:node\s+(?:\S+\/)?scripts\/gate\.mjs|(?:\.\/)?scripts\/gate\.mjs|npm\s+run\s+sdlc:gate)\b/.test(seg.trim().replace(/^\(\s*/, '')));
const command = ev.tool_name === 'Bash' ? withoutDocumentBodies(ev.tool_input?.command || '') : ev.tool_input?.command || '';
if ((ev.tool_name === 'Bash' && runsGate(command)) || (onPowerShell && psRunsGate(command))) {
  deny('Refused: scripts/gate.mjs records a decision made by a person (accepting an intent, approving a spec, accepting a plan), so the agent never runs it. Print the GATE line and stop. The person runs it in their own terminal.');
}
if (ev.tool_name === 'Bash') decide(bashWriteTargets(command), true);
if (onPowerShell) decide(psWriteTargets(command), true);
decide(filesOf(ev));
