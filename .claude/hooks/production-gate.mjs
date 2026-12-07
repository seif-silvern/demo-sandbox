#!/usr/bin/env node
// owner: @sre-team
// PreToolUse (Bash|PowerShell): the production gate. It illustrates the mechanism and is not a sufficient control.
// A wrapper script, an alias or a renamed command gets past a pattern match. The real control is in the
// pipeline and in IAM: no production credentials in the agent's environment, deploys available only through
// an MCP server that checks the approval itself, and branch protection with a person as code owner.
// What this hook shows is an approval by a named person, with an expiry, that the agent cannot write itself.
import fs from 'node:fs';
import path from 'node:path';
import { readEvent, config, root, deny, allow, psAsShell, withoutDocumentBodies } from './_lib.mjs';

/**
 * The patterns used to be tested against the whole command line, so `git commit -m "... production signal ...
 * deploy the fix"` and `grep -rn deploy docs/production.md` were refused as production deploys.
 * Quoted text is data (a message, a search pattern), and a command that only reads deploys nothing. So
 * each command segment is tested with its quoted strings emptied, and segments that only read or record
 * are skipped. This is still a pattern match and catches the obvious cases only (see the header).
 */
const HARMLESS = /^(?:git\s+(?:commit|log|show|diff|status|add|grep|blame|stash|tag\s+-l)|grep|rg|ag|cat|less|more|head|tail|echo|printf|ls|find|wc|diff|man|which|type)\b/;
const PS_HARMLESS = /^(?:get-content|gc|select-string|sls|get-childitem|gci|dir|write-output|write|write-host|test-path|type)\b/;
export function looksLikeDeploy(cmd, patterns, harmless = HARMLESS) {
  for (const seg of String(cmd).split(/\s*(?:;|&&|\|\||\||\n)\s*/)) {
    const bare = seg.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""').trim();
    if (!bare) continue;
    const verb = bare.replace(/^(?:(?:sudo|command|env)\s+)+/, '').replace(/^(?:\w+=\S*\s+)+/, '');
    if (HARMLESS.test(verb) || harmless.test(verb)) continue;
    if (patterns.some((re) => re.test(bare))) return true;
  }
  return false;
}

const ev = readEvent();
if (ev.tool_name !== 'Bash' && ev.tool_name !== 'PowerShell') allow();
const onPowerShell = ev.tool_name === 'PowerShell';
const cmd = String(ev.tool_input?.command || '');
const cfg = config().productionGate || {};
const patterns = (cfg.patterns || ['deploy.*prod', 'prod.*deploy']).map((p) => new RegExp(p, 'i'));
if (!(onPowerShell ? looksLikeDeploy(psAsShell(cmd), patterns, PS_HARMLESS) : looksLikeDeploy(withoutDocumentBodies(cmd), patterns))) allow();
const file = path.join(root, cfg.approvalFile || '.sdlc/state/RELEASE_APPROVAL');
if (!fs.existsSync(file)) deny(`Production gate: refused. "${cmd.slice(0, 80)}" looks like a deploy to production and there is no release approval. A named person writes ${cfg.approvalFile || '.sdlc/state/RELEASE_APPROVAL'} themselves (one line: "approved-by: name"). The agent never writes that file. Stop and ask the person.`);
const text = fs.readFileSync(file, 'utf8');
const by = (text.match(/approved-by:\s*(.+)/i) || [])[1];
const ageMin = (Date.now() - fs.statSync(file).mtimeMs) / 60000;
const maxAge = cfg.approvalMaxAgeMinutes || 60;
if (!by) deny('Production gate: refused. The approval file has no "approved-by:" line. Ask the person who approves the release to write it again (one line: "approved-by: name").');
if (ageMin > maxAge) deny(`Production gate: refused. The approval by ${by.trim()} is ${Math.round(ageMin)} minutes old and the limit is ${maxAge} minutes. Ask the person for a new approval.`);
allow(`Production gate: allowed. ${by.trim()} approved this release ${Math.round(ageMin)} minutes ago. The approval step in the pipeline still applies.`);
