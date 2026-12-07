#!/usr/bin/env node
// Checks that this machine can run the workshop. Reads only, and calls no model.
//
//   npm run preflight [-- <port>]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const port = Number(process.argv[2] || 8787);
let failed = 0;
const ok = (msg) => console.log(`OK     ${msg}`);
const warn = (msg) => console.log(`CHECK  ${msg}`);
const bad = (msg) => { failed++; console.log(`FAIL   ${msg}`); };
const version = (cmd) => {
  const r = spawnSync(cmd, ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' });
  return r.status === 0 ? r.stdout.trim().split('\n')[0] : '';
};
const atLeast = (have, want) => {
  for (let i = 0; i < want.length; i++) if ((have[i] || 0) !== want[i]) return (have[i] || 0) > want[i];
  return true;
};

const node = process.versions.node;
if (atLeast(node.split('.').map(Number), [22])) ok(`Node.js ${node}`);
else bad(`Node.js ${node}: version 22 or later is needed`);

const git = version('git');
if (git) ok(git);
else bad('git was not found');

const claude = version('claude');
const found = claude.match(/(\d+)\.(\d+)\.(\d+)/);
if (!found) bad('Claude Code was not found (command: claude)');
else if (atLeast(found.slice(1).map(Number), [2, 1, 284])) ok(`Claude Code ${found[0]}`);
else bad(`Claude Code ${found[0]}: version 2.1.284 or later is needed`);

// Managed settings that change how the exercises behave
const dir = process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode'
  : process.platform === 'win32' ? 'C:\\Program Files\\ClaudeCode' : '/etc/claude-code';
const files = [path.join(dir, 'managed-settings.json')];
const extra = path.join(dir, 'managed-settings.d');
if (fs.existsSync(extra)) for (const f of fs.readdirSync(extra).filter((n) => n.endsWith('.json'))) files.push(path.join(extra, f));
let seen = 0;
for (const file of files) {
  if (!fs.existsSync(file)) continue;
  seen++;
  let s;
  try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { warn(`${file} could not be read`); continue; }
  if (s.allowManagedHooksOnly) bad(`${file} sets allowManagedHooksOnly: the kit's hooks will not run`);
  if (s.allowManagedPermissionRulesOnly) warn(`${file} sets allowManagedPermissionRulesOnly: expect more permission questions`);
  if (s.disableAutoMode === 'disable' || s.permissions?.disableAutoMode === 'disable') warn(`${file} turns auto mode off: expect many permission questions`);
}
warn(`${seen ? 'settings sent by a server are not visible here' : 'no managed settings file found here'}: in demo-sandbox, /status shows the settings and model in use. The guide's emergency-stop test proves that the hooks run`);

await new Promise((resolve) => {
  const server = net.createServer();
  server.once('error', () => { warn(`port ${port} is busy: use another one, for example npm start 8790`); resolve(); });
  server.listen(port, '127.0.0.1', () => { ok(`port ${port} is free. On a remote machine, your browser must be able to reach it`); server.close(resolve); });
});

console.log(failed ? `\n${failed} problem(s) to solve before the workshop.` : '\nReady. Next: npm test, then npm start.');
process.exit(failed ? 1 : 0);
