#!/usr/bin/env node
// Records a human's decision at a gate, the same way on macOS, Linux and Windows.
//
// The skills used to print a `sed -i '' ... && git add ... && git commit ...` line for the person to
// paste. `sed -i ''` works only with BSD sed (GNU sed reads '' as a file name), and the line printed
// for a spec replaced a string that never appears in a spec, so it changed nothing and the commit
// then failed. This script edits the one line, checks the artifact, and commits.
//
//   node scripts/gate.mjs accept-intent <slug> --by <name>
//   node scripts/gate.mjs close-intent  <slug> --by <name> --reason "<why>"
//   node scripts/gate.mjs approve-spec  <slug> --by <name>
//   node scripts/gate.mjs accept-plan   <slug> --by <name>
//
// accept-plan refuses when the spec is not exactly what the last `spec: <slug> approved` commit holds:
// after a change to the spec, a person runs approve-spec again.
//
// A PERSON runs this, in their own terminal or with `!` inside Claude Code. The protect-paths hook
// refuses it when the agent tries, because running this command is how the decision is made.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findRoot, parseArgs, readText, readJson, isMain } from './lib/common.mjs';
import { check } from './check-spec.mjs';

const ACTIONS = {
  'accept-intent': { dir: 'intent', kind: 'intent', section: 'Decision', verb: 'accepted', stage: 'draft', message: (s, by) => `intent: ${s} accepted by @${by}` },
  'close-intent': { dir: 'intent', kind: 'intent', section: 'Decision', verb: 'closed', stage: 'draft', message: (s, by) => `intent: ${s} closed by @${by}` },
  'approve-spec': { dir: 'spec', kind: 'spec', section: 'Approval', verb: 'approved', stage: 'done', message: (s, by) => `spec: ${s} approved by @${by}` },
  'accept-plan': { dir: 'plan', kind: 'plan', section: null, verb: 'accepted', stage: 'done', message: (s, by) => `plan: ${s} accepted by @${by}` },
};

/** Replace the body of `## <section>` with one line; append the section if the file has none. */
export function setSection(text, section, line) {
  const re = new RegExp(`(^##\\s+${section}\\s*\\r?\\n)([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'm');
  if (re.test(text)) return text.replace(re, `$1${line}\n\n`).replace(/\n+$/, '\n');
  return `${text.replace(/\n*$/, '\n')}\n## ${section}\n${line}\n`;
}

function fail(msg) {
  console.error(`gate: ${msg}`);
  process.exit(1);
}

/** Why the spec is not the approved one, or null. The index counts too: the acceptance commit would carry it. */
function specProblem(git, slug) {
  const rel = `spec/${slug}.md`;
  const log = git(['log', '--format=%H%x09%s']);
  const prefix = [`spec: ${slug} approved by @`, `spec: ${slug} approved again by @`];
  const last = (log.status === 0 ? log.stdout.split('\n') : [])
    .map((line) => line.split('\t'))
    .find(([, subject]) => subject && prefix.some((start) => subject.startsWith(start)));
  if (!last) return `no commit records an approval of ${rel}`;
  const same = (...where) => git(['diff', '--quiet', '--no-ext-diff', ...where, last[0], '--', rel]).status === 0;
  return same() && same('--cached') ? null : `${rel} changed after its last approval (${last[0].slice(0, 7)})`;
}

function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['no-commit'] });
  const [action, slugArg] = args._;
  const a = ACTIONS[action];
  if (!a || !slugArg) fail('usage: gate.mjs accept-intent|close-intent|approve-spec|accept-plan <slug> --by <name> [--reason "..."] [--date YYYY-MM-DD] [--no-commit]');
  const by = String(args.by || '').normalize('NFC').replace(/^@/, '');
  if (!by) fail('--by <name> is required: a gate decision is recorded under the name of the person who made it');
  if (!/^[\p{L}\p{N}_.-]+$/u.test(by)) fail(`--by "${by}" is not valid: use letters (accents are fine), digits, dots, dashes or underscores, with no space`);
  const date = args.date || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('--date must be YYYY-MM-DD');
  const root = findRoot();
  const slug = path.basename(String(slugArg)).replace(/\.md$/, '');
  const rel = `${a.dir}/${slug}.md`;
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) fail(`${rel} does not exist`);

  let text = readText(file);
  if (a.section) {
    const reason = action === 'close-intent' ? ` (${String(args.reason || '').trim() || fail('--reason "<why>" is required to close an intent')})` : '';
    text = setSection(text, a.section, `${a.verb} by @${by} on ${date}${reason}`);
  }
  // The artifact must pass its checks BEFORE a person's name is written on it.
  const res = check(rel, text, { kind: a.kind, stage: a.stage, checkLinks: false });
  const blocking = res.findings.filter((f) => f.severity === 'blocking');
  if (blocking.length) {
    console.error(`gate: ${rel} does not pass its checks, nothing was recorded:`);
    for (const f of blocking) console.error(`  [${f.id}] ${f.message}`);
    process.exit(1);
  }
  const git = (argv) => spawnSync('git', argv, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (action === 'accept-plan') {
    const problem = specProblem(git, slug);
    if (problem) fail(`${problem}, so the plan was not accepted and nothing was recorded. The product owner reads the spec and runs "node scripts/gate.mjs approve-spec ${slug} --by <name>", then you run accept-plan again.`);
  }
  if (a.section) fs.writeFileSync(file, text);
  console.log(`${rel}: ${a.verb} by @${by} on ${date}`);
  if (args['no-commit']) return;
  if (a.section) {
    const add = git(['add', rel]);
    if (add.status !== 0) fail(`git add failed: ${add.stderr.trim()}`);
  }
  // Approving the same text again on the same date changes no line, and is still a decision to record.
  const commit = git(['commit', ...(!a.section || action === 'approve-spec' ? ['--allow-empty'] : []), '-m', a.message(slug, by)]);
  if (commit.status !== 0) fail(`git commit failed: ${(commit.stderr || commit.stdout).trim()}`);
  console.log(commit.stdout.trim().split('\n')[0]);
  // Closing an intent that a signal opened (<date>-<metric>) is a dismissal. bands.mjs --dismissals reads the count.
  const metric = action === 'close-intent' && (slug.match(/^\d{4}-\d{2}-\d{2}-(.+)$/) || [])[1];
  if (metric) {
    const state = path.join(root, '.sdlc', 'state', 'dismissals.json');
    fs.mkdirSync(path.dirname(state), { recursive: true });
    const counts = readJson(state, {});
    counts[metric] = (counts[metric] || 0) + 1;
    fs.writeFileSync(state, JSON.stringify(counts) + '\n');
  }
}

if (isMain(import.meta.url)) main();
