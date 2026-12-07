#!/usr/bin/env node
// Demonstrates the kit with one command. Builds a disposable git sandbox with a realistic history of
// the artifact chain (intent committed on day 0, spec on day 1, plan on day 3, a spec rework on day 4),
// then runs every deterministic tool of the kit on it. Nothing here calls a model: this is the part of
// the kit that runs unattended. The agents and skills are demonstrated live in Claude Code (see the
// scenario in the README).
//
//   node scripts/demo.mjs [--dir demo-sandbox] [--keep] [--reset]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, pathUnder, copyTree, removeTree } from './lib/common.mjs';

const args = parseArgs(process.argv.slice(2), { boolean: ['keep', 'reset'] });
// fileURLToPath is used instead of URL.pathname, which is wrong for Windows drive letters and
// percent-encodes spaces
const kit = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (args.dir === true) { console.error('demo: --dir needs a folder name after it.'); process.exit(2); }
const dir = path.resolve(args.dir || 'demo-sandbox');
const sh = (cmd, cmdArgs, opts = {}) => {
  const r = spawnSync(cmd, cmdArgs, { cwd: dir, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...(opts.env || {}) }, input: opts.input });
  return r;
};
const step = (title) => console.log(`\n\x1b[1m== ${title}\x1b[0m`);
const show = (r) => { if (r.stdout) console.log(r.stdout.trimEnd()); if (r.status !== 0 && r.stderr) console.log(r.stderr.trimEnd()); };

// The sandbox holds a copy of this script. Started there, it would build a second sandbox inside the first.
if (fs.existsSync(path.join(kit, '.git', 'SANDBOX'))) {
  console.error("demo: nothing was changed. You are inside the sandbox. This command belongs in the kit's folder.");
  process.exit(2);
}
// Building the sandbox starts by deleting the folder, so refuse a --dir that is the kit itself or one of its
// parents, and one that lies inside a folder of the kit, which would be copied into itself.
if (pathUnder(dir, kit) !== null || pathUnder(kit, dir)?.includes(path.sep)) {
  console.error(`demo: refusing to use ${dir} as the sandbox: it is the kit, contains the kit, or lies inside one of the kit's folders. Pick another --dir.`);
  process.exit(2);
}
// What is already there is deleted only if this script built it (.git/SANDBOX marker), and only with --reset,
// because it may hold an afternoon of work. An empty folder is fine.
const found = fs.lstatSync(dir, { throwIfNoEntry: false });
if (found && !(found.isDirectory() && fs.readdirSync(dir).length === 0)) {
  const isReal = (p, kind) => fs.lstatSync(p, { throwIfNoEntry: false })?.[kind]() === true; // a link does not count
  if (!found.isDirectory() || !isReal(path.join(dir, '.git'), 'isDirectory') || !isReal(path.join(dir, '.git', 'SANDBOX'), 'isFile')) {
    console.error(`demo: nothing was changed. ${dir} already exists and is not a sandbox that this script built, so it will not delete it. Pick another --dir, or delete it yourself.`);
    process.exit(2);
  }
  if (!args.reset) {
    console.error(`demo: nothing was changed. ${dir} already exists and may hold your work (files, commits, branches).\nTo keep it, carry on in that folder. To delete it and build a new one: ${args.dir ? `node scripts/demo.mjs --dir "${args.dir}" --reset` : 'npm run demo:reset'}`);
    process.exit(2);
  }
}
step(`1. Sandbox in ${dir}`);
let failure;
try { removeTree(dir); } catch (e) { failure = e.code; }
if (fs.existsSync(dir)) {
  // what is left is still this script's to delete: put the marker back, so that the same command can be run again
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.git', 'SANDBOX'), 'created by scripts/demo.mjs; safe to delete\n');
  console.error(`demo: ${dir} could not be deleted completely${failure ? ` (${failure})` : ''}. On Windows this usually means that something still uses it: stop the admin console (Ctrl+C in its terminal), leave Claude Code (/exit), leave that folder in every terminal (cd ..), then run the same command again.`);
  process.exit(2);
}
fs.mkdirSync(dir, { recursive: true });
// The marker comes first, so that a run that stops half-way leaves a folder that --reset may delete.
fs.mkdirSync(path.join(dir, '.git'));
fs.writeFileSync(path.join(dir, '.git', 'SANDBOX'), 'created by scripts/demo.mjs; safe to delete\n');
// Two folders of the kit stay out of the copy. The state folder starts empty. And the sandbox must hold ONE copy of
// the app: with two, an agent searching for the slow handler found it twice and could fix the copy that does not run.
const leftOut = (p) => p === path.join(kit, '.sdlc', 'state') || p === path.join(kit, 'examples', 'demo-app');
for (const e of fs.readdirSync(kit)) {
  if (['node_modules', 'demo-sandbox', '.git', 'workshop', 'README.md'].includes(e)) continue;
  if (pathUnder(path.join(kit, e), dir) !== null) continue; // the sandbox itself, under another name than demo-sandbox
  copyTree(path.join(kit, e), path.join(dir, e), leftOut);
}
fs.mkdirSync(path.join(dir, '.sdlc', 'state'), { recursive: true });
// The demo app is a small admin console with no dependencies. With it in place, the entry points
// named in CLAUDE.md exist, /build extends real code, and /review has a real diff to read.
copyTree(path.join(kit, 'examples', 'demo-app', 'src'), path.join(dir, 'src'));
copyTree(path.join(kit, 'examples', 'demo-app', 'test'), path.join(dir, 'test'));
copyTree(path.join(kit, 'examples', 'demo-app', 'TICKETS.md'), path.join(dir, 'TICKETS.md'));
// The sandbox is created today, so its docs pages are verified today: doc-lint lists a page older than docs.staleDays.
for (const f of ['docs/CONFIG-INVENTORY.md', 'docs/lessons.md', 'docs/house-rules.md', 'docs/adr/0001-artifact-chain-as-source-of-truth.md']) {
  fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(dir, f), 'utf8').replace(/^last-verified: .*$/m, `last-verified: ${new Date().toISOString().slice(0, 10)}`));
}
// The kit repository may run its own sessions without a budget. The DEMO sets one, because a stop
// criterion that the agent does not control is part of what the sandbox demonstrates.
// The workshop commands belong to the kit's folder, not to the sandbox.
const pkgFile = path.join(dir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
for (const k of ['start', 'preflight']) delete pkg.scripts[k];
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
const sdlcFile = path.join(dir, '.claude', 'sdlc.json');
const sdlc = JSON.parse(fs.readFileSync(sdlcFile, 'utf8'));
sdlc.budget.maxToolCallsPerSession = 300;
fs.writeFileSync(sdlcFile, JSON.stringify(sdlc, null, 2) + '\n');
// `git init -b` needs git 2.28 or later. On an older git, create the main branch after `git init`.
if (sh('git', ['init', '-q', '-b', 'main']).status !== 0) { sh('git', ['init', '-q']); sh('git', ['checkout', '-q', '-b', 'main']); }
// A sandbox runtime on Linux shows empty placeholder files in the folder while a session runs. Git ignores them.
fs.mkdirSync(path.join(dir, '.git', 'info'), { recursive: true });
fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), ['.bash_profile', '.bashrc', '.claude/commands', '.gitconfig', '.gitmodules', '.idea', '.mcp.json', '.profile', '.ripgreprc', '.vscode', '.zprofile', '.zshrc'].map((f) => `/${f}\n`).join(''));
sh('git', ['config', 'user.email', 'demo@example.com']);
sh('git', ['config', 'user.name', 'demo']);
// On a machine that enforces commit signing (gpg or ssh), the non-interactive commits below would
// hang. The sandbox history is disposable, so signing is switched off.
sh('git', ['config', 'commit.gpgsign', 'false']);
// Git for Windows converts line endings by default (core.autocrlf=true). Here that would add a warning to every
// `git add` and give CRLF to the files that a change of branch rewrites, so the sandbox keeps the bytes as they are.
sh('git', ['config', 'core.autocrlf', 'false']);
const day = (n) => new Date(Date.UTC(2026, 7, 20 + n, 9, 0, 0)).toISOString();
const commit = (msg, n, files) => {
  sh('git', ['add', ...files]);
  sh('git', ['commit', '-q', '-m', msg], { env: { GIT_AUTHOR_DATE: day(n), GIT_COMMITTER_DATE: day(n) } });
};
// History: the kit first, then the artifact chain with realistic delays between commits.
sh('git', ['add', '-A']);
sh('git', ['reset', '-q', 'intent', 'spec', 'plan']);
sh('git', ['commit', '-q', '-m', 'chore: startup kit'], { env: { GIT_AUTHOR_DATE: day(-1), GIT_COMMITTER_DATE: day(-1) } });
// A decision or a check that changes no file here is recorded as an empty commit, as gate.mjs does for a plan.
const record = (msg, n) => sh('git', ['commit', '-q', '--allow-empty', '-m', msg], { env: { GIT_AUTHOR_DATE: day(n), GIT_COMMITTER_DATE: day(n) } });
commit('intent: let support export a customer\'s orders as CSV', 0, ['intent/order-export.md']);
record('intent: order-export accepted by @po-jean', 1);
commit('spec: order export (draft)', 1, ['spec/order-export.md']);
record('spec: order-export passed the fresh-agent test', 2);
record('spec: order-export approved by @po-jean', 3);
commit('plan: order export', 3, ['plan/order-export.md']);
// A spec rework after the plan started, which is what the lagging metric counts. The threshold
// changes everywhere it is stated (the acceptance criterion, the non-functional requirement, the plan
// step), so the chain stays consistent and /build does not stop because the spec says 4 s and the
// plan says 5 s.
for (const f of ['spec/order-export.md', 'plan/order-export.md']) {
  const p = path.join(dir, f);
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replaceAll('within 5 s', 'within 4 s'));
}
commit('spec: tighten AC-5 after the first benchmark', 4, ['spec/order-export.md', 'plan/order-export.md']);
// The approved spec changed, so the product owner approves it again before the plan is accepted.
record('spec: order-export approved again by @po-jean, with the new AC-5', 4);
// /build requires the commit that records the plan's acceptance.
record('plan: order-export accepted by @po-jean', 4);
// A second intent, written and waiting for its decision, so the chain holds one item in progress besides the export.
commit('intent: let support record a refund from the admin console', 5, ['intent/record-refund.md']);
console.log(sh('git', ['log', '--oneline', '--date=short', '--format=%ad %s']).stdout.trimEnd());

step('2. Are the artifacts good enough? (scripts/check-spec.mjs)');
show(sh('node', ['scripts/check-spec.mjs', '--stage', 'approved', 'intent/order-export.md', 'spec/order-export.md', 'plan/order-export.md']));
console.log('\n-- and a first draft that is NOT good enough:');
show(sh('node', ['scripts/check-spec.mjs', 'examples/spec-draft-bad.md']));

step('3. Metrics of the chain, read from the git history (scripts/metrics.mjs)');
show(sh('node', ['scripts/metrics.mjs']));

step('4. Hooks: deterministic guards (given fake tool events)');
const hook = (name, ev, env) => { const r = sh('node', [`.claude/hooks/${name}`], { input: JSON.stringify(ev), env }); const o = r.stdout ? JSON.parse(r.stdout) : null; return o?.hookSpecificOutput?.permissionDecisionReason || o?.hookSpecificOutput?.additionalContext || o?.reason || '(allowed, no message)'; };
console.log('Edit infra/prod/main.tf:', hook('protect-paths.mjs', { tool_name: 'Edit', tool_input: { file_path: 'infra/prod/main.tf' } }));
fs.writeFileSync(path.join(dir, '.sdlc/state/FIX_MODE'), '');
console.log('Edit test/export.test.js (fix mode):', hook('protect-paths.mjs', { tool_name: 'Edit', tool_input: { file_path: 'test/export.test.js' } }));
fs.unlinkSync(path.join(dir, '.sdlc/state/FIX_MODE'));
// The control files: a hook that the agent could rewrite would protect nothing, and a shell
// redirection writes a file just as an edit does.
console.log('Edit .claude/hooks/loop-budget.mjs:', hook('protect-paths.mjs', { tool_name: 'Edit', tool_input: { file_path: '.claude/hooks/loop-budget.mjs' } }));
console.log('Bash "echo approved-by: me > RELEASE_APPROVAL":', hook('protect-paths.mjs', { tool_name: 'Bash', tool_input: { command: 'echo "approved-by: me" > .sdlc/state/RELEASE_APPROVAL' } }));
console.log('Bash "node scripts/gate.mjs approve-spec ...":', hook('protect-paths.mjs', { tool_name: 'Bash', tool_input: { command: 'node scripts/gate.mjs approve-spec order-export --by agent' } }));
console.log('Bash "make deploy ENV=prod":', hook('production-gate.mjs', { tool_name: 'Bash', tool_input: { command: 'make deploy ENV=prod' } }));
fs.writeFileSync(path.join(dir, '.sdlc/state/KILL_SWITCH'), 'demo: stopped by the on-call');
console.log('Any tool, kill switch on:', hook('loop-budget.mjs', { session_id: 'demo', tool_name: 'Read' }));
fs.unlinkSync(path.join(dir, '.sdlc/state/KILL_SWITCH'));
console.log('Session start:', hook('session-start.mjs', { session_id: 'demo', source: 'startup' }));

step('5. Review: which findings recur, and where to prevent them earlier (scripts/findings.mjs)');
show(sh('node', ['scripts/findings.mjs', 'examples/findings.jsonl', '--today', '2026-09-16']));

step('6. Review autonomy: shadow, then paired, then trusted (scripts/calibration.mjs)');
show(sh('node', ['scripts/calibration.mjs', 'examples/calibration.jsonl']));

step('7. Review evals on REVIEW.md (scripts/review-evals.mjs)');
show(sh('node', ['scripts/review-evals.mjs', 'score']));

step('8. Maintain: control bands, no model involved (scripts/bands.mjs)');
show(sh('node', ['scripts/bands.mjs', '--metric', 'examples/metrics.csv', '--bands', 'templates/bands.yaml', '--write-intent', 'intent']));
const drafted = fs.readdirSync(path.join(dir, 'intent')).find((f) => f.includes('p95'));
if (drafted) console.log(`\n-- draft intent written by the detector (it is triaged, then a person accepts or closes it):\n${fs.readFileSync(path.join(dir, 'intent', drafted), 'utf8').split('\n').slice(0, 12).join('\n')}\n...`);

step('9. Who owns each configuration file (scripts/config-inventory.mjs), and are the docs up to date');
show(sh('node', ['scripts/config-inventory.mjs', '--check']));
show(sh('node', ['.claude/hooks/doc-lint.mjs', '--all']));

step('Done');
console.log(`Sandbox kept at ${dir}. Open it with \`claude\` to run the skills (/intent, /spec-done, /make-plan, /build, /review ...) live.`);
// forward slashes, which PowerShell, Git Bash and the Unix shells all take inside double quotes
console.log(`In another terminal, go there with:\ncd "${dir.split(path.sep).join('/')}"`);
