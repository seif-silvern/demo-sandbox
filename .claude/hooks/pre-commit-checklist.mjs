#!/usr/bin/env node
// owner: @eng-quality
// PreToolUse (Bash|PowerShell): when the agent runs `git commit`, run the deterministic checklist on what the
// commit will actually contain.
//  - staged intent/spec/plan files must pass scripts/check-spec.mjs (an artifact is committed only when it is good enough)
//  - staged configuration (.claude/**, CLAUDE.md, REVIEW.md, bands.yaml) must have an owner (config-inventory --check)
//  - staged source with no staged test gives a reminder, not a refusal (the spec decides what needs a test)
//
// `git commit -a` stages every tracked change at commit time, so in that case the checklist reads the
// working tree too. A checklist that read only the index could be skipped by adding one flag.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readEvent, config, root, deny, allow, matches, isMain, psAsShell } from './_lib.mjs';

// `git` may carry global flags before the subcommand, some with a separate argument
// (`git -c user.name=x commit`, `git -C path commit`), so each flag may be followed by one token that is not a flag.
const GIT_COMMIT_RE = /\bgit\s+(?:-\S+(?:\s+[^-\s]\S*)?\s+)*commit\b/;

/**
 * Paths that a `git add ...` earlier in the same command will stage before the commit runs. The hook runs
 * before the command starts, so the index does not contain them yet. `git add spec/x.md && git commit`
 * used to be checked against an empty index and was allowed, while the same two steps as separate calls
 * were checked. Whether the checklist ran depended on how the model wrote the command.
 */
export function addedInCommand(cmd) {
  const out = { all: false, paths: [] };
  for (const seg of String(cmd).split(/\s*(?:;|&&|\|\||\n)\s*/)) {
    const m = seg.match(/^\s*git\s+(?:-\S+(?:\s+[^-\s]\S*)?\s+)*add\b(.*)$/);
    if (!m) continue;
    for (const tok of m[1].trim().split(/\s+/).filter(Boolean)) {
      if (tok === '-A' || tok === '--all' || tok === '.' || tok === '-u' || tok === '--update') out.all = true;
      else if (!tok.startsWith('-')) out.paths.push(tok.replace(/^["']|["']$/g, ''));
    }
  }
  return out;
}

/** Does this `git commit` invocation stage tracked changes itself (-a, --all, -am ...)? */
export function commitsAll(cmd) {
  const m = String(cmd).match(new RegExp(GIT_COMMIT_RE.source + '(.*)$'));
  if (!m) return false;
  // only flags count: "-m" takes a message that may itself contain "-a"
  const flags = m[1].replace(/(^|\s)(-m|--message)(\s+("[^"]*"|'[^']*'|\S+))?/g, ' ');
  return /(^|\s)--all\b/.test(flags) || /(^|\s)-[A-Za-z]*a/.test(flags);
}

function main() {
  const ev = readEvent();
  if (ev.tool_name !== 'Bash' && ev.tool_name !== 'PowerShell') allow();
  const raw = String(ev.tool_input?.command || '');
  const cmd = ev.tool_name === 'PowerShell' ? psAsShell(raw) : raw;
  if (!GIT_COMMIT_RE.test(cmd)) allow();

  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  // --diff-filter=d leaves out deleted files: a deleted artifact has nothing left to check, and retiring one is a normal commit
  const staged = git(['diff', '--cached', '--name-only', '--diff-filter=d']);
  if (staged.status !== 0) allow();
  const names = new Set(staged.stdout.split('\n').filter(Boolean));
  const all = commitsAll(cmd);
  if (all) {
    // -a also commits modifications of tracked files that were never staged
    const tracked = git(['diff', '--name-only', '--diff-filter=d']);
    if (tracked.status === 0) for (const f of tracked.stdout.split('\n').filter(Boolean)) names.add(f);
  }
  // files that a `git add` in this same command is about to stage: read them from disk, as with -a
  const added = addedInCommand(cmd);
  const fromDisk = new Set();
  if (added.all || added.paths.length) {
    const st = git(['status', '--porcelain', '--untracked-files=all', ...(added.all ? [] : ['--', ...added.paths])]);
    if (st.status === 0) {
      for (const line of st.stdout.split('\n').filter(Boolean)) {
        if (line[1] === 'D' || line.startsWith('D ')) continue; // a deletion has nothing left to check
        const f = line.slice(3).replace(/^"|"$/g, '').split(' -> ').pop();
        if (fs.existsSync(path.join(root, f))) { names.add(f); fromDisk.add(f); }
      }
    }
  }
  const files = [...names];
  const artifacts = files.filter((f) => /^(intent|spec|plan)\/.+\.md$/.test(f));
  const problems = [];
  // The checks below read files from disk, but a plain commit records what is in the index. When the two
  // differ, the checklist would check the wrong version, so it asks for the file to be staged again.
  // (With -a the index is refreshed from the working tree at commit time, so the file on disk is what is committed.)
  // Line endings do not count: with core.autocrlf=true, the default of Git for Windows, git stores LF and writes CRLF.
  const lf = (text) => text.replace(/\r\n/g, '\n');
  if (!all) {
    for (const f of artifacts) {
      if (fromDisk.has(f)) continue; // about to be staged (or staged again) from disk by this command
      const idx = git(['show', `:${f}`]);
      if (idx.status === 0 && fs.existsSync(path.join(root, f)) && lf(idx.stdout) !== lf(fs.readFileSync(path.join(root, f), 'utf8'))) {
        problems.push(`${f}: the staged copy differs from the file on disk. Stage it again (git add ${f}) so that what is checked is what is committed`);
      }
    }
  }
  if (artifacts.length) {
    // --stage draft: an artifact is committed before its gate (the intent is committed as pending, the spec
    // as a draft, and then a person accepts or approves it). Checking every commit at stage `done` refused
    // the very commits that /intent and /spec tell the agent to make. The `done` checks are applied by
    // /spec-done before the box is ticked, and by scripts/gate.mjs before a person's approval is recorded.
    const r = spawnSync(process.execPath, ['scripts/check-spec.mjs', '--json', '--stage', 'draft', ...artifacts], { cwd: root, encoding: 'utf8' });
    try {
      for (const res of JSON.parse(r.stdout)) for (const f of res.findings.filter((x) => x.severity === 'blocking')) problems.push(`${res.file}: [${f.id}] ${f.message}`);
    } catch {
      if (r.status !== 0) problems.push(`scripts/check-spec.mjs failed to run: ${r.stderr.slice(0, 200)}`);
    }
  }
  if (files.some((f) => /^\.claude\/|^CLAUDE\.md$|REVIEW\.md$|bands\.yaml$/.test(f))) {
    const r = spawnSync(process.execPath, ['scripts/config-inventory.mjs', '--check'], { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) problems.push(r.stderr.trim().split('\n').slice(-2).join(' '));
  }
  if (problems.length) deny(`Commit refused: the pre-commit checklist found problems.\n- ${problems.join('\n- ')}\nFix them, stage the files again, then commit again.`);
  const cfg = config();
  const src = files.filter((f) => matches(f, cfg.sourcePaths || ['src/**']));
  const tests = files.filter((f) => matches(f, cfg.testPaths || ['test/**']));
  allow(src.length && !tests.length ? `Pre-commit checklist: this commit contains ${src.length} source file(s) and no test file. If the plan step names an acceptance criterion, its test belongs in this commit.` : undefined);
}

if (isMain(import.meta.url)) main();
