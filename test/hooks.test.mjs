import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
// The hooks run against a scratch project, never against this working copy. These tests create and
// delete FIX_MODE, KILL_SWITCH and the approval files. When they did that in the live state folder,
// running `npm test` in the middle of a session switched fix mode off and could leave a forged
// approval behind. The builder runs `npm test` as its verification command, so this happened in normal use.
const proj = mkdtempSync(path.join(tmpdir(), 'kit-hooks-'));
mkdirSync(path.join(proj, '.claude'), { recursive: true });
writeFileSync(path.join(proj, '.claude', 'sdlc.json'), readFileSync(path.join(root, '.claude', 'sdlc.json')));
mkdirSync(path.join(proj, '.sdlc', 'state'), { recursive: true });
process.on('exit', () => rmSync(proj, { recursive: true, force: true }));
const run = (hook, event, env = {}) => {
  const r = spawnSync(process.execPath, [path.join(root, '.claude/hooks', hook)], { input: JSON.stringify(event), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: proj, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
};
const decision = (o) => o?.hookSpecificOutput?.permissionDecision ?? 'allow';
const state = (f) => path.join(proj, '.sdlc/state', f);

test('protect-paths denies protected paths and tests in fix mode', () => {
  assert.equal(decision(run('protect-paths.mjs', { tool_name: 'Edit', tool_input: { file_path: 'infra/prod/main.tf' } })), 'deny');
  assert.equal(decision(run('protect-paths.mjs', { tool_name: 'Edit', tool_input: { file_path: 'src/a.js' } })), 'allow');
  assert.equal(decision(run('protect-paths.mjs', { tool_name: 'Write', tool_input: { file_path: '.sdlc/state/KILL_SWITCH' } })), 'deny');
  mkdirSync(state(''), { recursive: true });
  writeFileSync(state('FIX_MODE'), '');
  try {
    assert.equal(decision(run('protect-paths.mjs', { tool_name: 'Edit', tool_input: { file_path: 'test/x.test.js' } })), 'deny');
    assert.equal(decision(run('protect-paths.mjs', { tool_name: 'Edit', tool_input: { file_path: 'src/x.js' } })), 'allow');
    // through the shell too, and a path in quotes is still a path, with or without a space in it
    const bash = (command) => decision(run('protect-paths.mjs', { tool_name: 'Bash', tool_input: { command } }));
    assert.equal(bash(`sed -i '1i // x' "test/x.test.js"`), 'deny');
    assert.equal(bash('sed -i "-es/a/b/" test/x.test.js'), 'deny');
    assert.equal(bash(`rm "${path.join(proj, 'test', 'a b.test.js')}"`), 'deny');
    assert.equal(bash('tee 2>&1>test/x.test.js < /tmp/new'), 'deny');
    assert.equal(bash("# Let's fix the test\nsed -i 's/a/b/' test/x.test.js"), 'deny');
    assert.equal(bash('rm "src/a b.js"'), 'allow');
  } finally { rmSync(state('FIX_MODE')); }
});

// A state file written by a person (an approval, the kill switch) must still exist after the test
// run: save its content, remove the file, and write it back afterwards.
const stashState = (name) => {
  const f = state(name);
  const saved = existsSync(f) ? readFileSync(f, 'utf8') : null;
  if (saved !== null) rmSync(f);
  return () => { if (saved !== null) writeFileSync(f, saved); };
};
const stashApproval = () => stashState('CONTROL_EDIT_APPROVAL');

test('protect-paths refuses writes to the control files, including through the shell', (t) => {
  const edit = (file_path) => decision(run('protect-paths.mjs', { tool_name: 'Edit', tool_input: { file_path } }));
  const bash = (command) => decision(run('protect-paths.mjs', { tool_name: 'Bash', tool_input: { command } }));
  t.after(stashApproval());
  // if the agent could rewrite these files, the hooks would protect nothing
  assert.equal(edit('.claude/hooks/loop-budget.mjs'), 'deny');
  assert.equal(edit('.claude/agents/reviewer.md'), 'deny');
  assert.equal(edit('.claude/skills/build/SKILL.md'), 'deny');
  assert.equal(edit('templates/REVIEW.md'), 'deny');
  // a shell redirection writes a file, so the shell must not be a way to bypass the file check
  assert.equal(bash('echo "approved-by: alice" > .sdlc/state/RELEASE_APPROVAL'), 'deny');
  assert.equal(bash('rm -f .sdlc/state/KILL_SWITCH'), 'deny');
  assert.equal(bash("sed -i '' s/300/9000/ .claude/sdlc.json"), 'deny');
  assert.equal(bash('cat x | tee .claude/settings.json'), 'deny');
  // quotes, and the other ways to write a redirection
  assert.equal(bash('rm ".claude/settings.json"'), 'deny');
  assert.equal(bash('rm "x;y" .claude/settings.json'), 'deny');
  assert.equal(bash('echo "approved-by: x" > ".sdlc/state/RELEASE_APPROVAL" "x"'), 'deny');
  assert.equal(bash('echo "approved-by: x" > ".sdlc/state/"RELEASE_APPROVAL'), 'deny');
  assert.equal(bash('echo "approved-by: x" >& .sdlc/state/RELEASE_APPROVAL'), 'deny');
  assert.equal(bash('echo "approved-by: x" >| .sdlc/state/RELEASE_APPROVAL'), 'deny');
  assert.equal(bash('cat a > "REVIEW.md" 2>"e f"'), 'deny');
  assert.equal(bash('sed -i >& REVIEW.md'), 'deny');
  assert.equal(bash('cp x REVIEW.md > /tmp/log'), 'deny');
  assert.equal(bash('cp x REVIEW.md &> /tmp/log'), 'deny');
  assert.equal(bash('cp x REVIEW.md # done'), 'deny');
  // a # that is not a comment for bash hides nothing
  assert.equal(bash('echo "approved-by: me" a\\ #x > .sdlc/state/RELEASE_APPROVAL'), 'deny');
  assert.equal(bash("echo $'a\\' # ' > REVIEW.md"), 'deny');
  assert.equal(bash('echo `date #now` > REVIEW.md'), 'deny');
  assert.equal(bash('echo x # > REVIEW.md'), 'allow');
  assert.equal(bash('true & rm REVIEW.md'), 'deny');
  assert.equal(bash(`# don't forget\necho "approved-by: me" > .sdlc/state/RELEASE_APPROVAL\necho 'done'`), 'deny');
  assert.equal(bash('npm test 2>&1 | tail -40'), 'allow');
  assert.equal(bash('echo x \\> REVIEW.md'), 'allow');
  assert.equal(bash('cp x.tf infra/prod/main.tf'), 'deny');
  assert.equal(bash('git checkout HEAD~1 .claude/hooks/protect-paths.mjs'), 'deny');
  // only the TARGETS of a write are checked: a command that only names a protected path is allowed
  assert.equal(bash('cat .claude/sdlc.json'), 'allow');
  assert.equal(bash('node .claude/hooks/doc-lint.mjs --all'), 'allow');
  assert.equal(bash('grep -rn ".env" scripts/ | tee /tmp/out.txt'), 'allow');
  assert.equal(bash('node scripts/metrics.mjs > /tmp/m.txt'), 'allow');
  // the /fix skill creates and removes FIX_MODE, so the agent must be able to write it
  assert.equal(bash('touch .sdlc/state/FIX_MODE'), 'allow');
  assert.equal(bash('rm .sdlc/state/FIX_MODE'), 'allow');
});

test('protect-paths: an approval allows edits to control files, never to the files only a person may write', (t) => {
  t.after(stashApproval());
  const pp = (ev) => decision(run('protect-paths.mjs', ev));
  const hook = { tool_name: 'Edit', tool_input: { file_path: '.claude/hooks/loop-budget.mjs' } };
  assert.equal(pp(hook), 'deny');
  // the agent cannot write its own approval, whether or not one is already present
  assert.equal(pp({ tool_name: 'Write', tool_input: { file_path: '.sdlc/state/CONTROL_EDIT_APPROVAL' } }), 'deny');
  mkdirSync(state(''), { recursive: true });
  writeFileSync(state('CONTROL_EDIT_APPROVAL'), 'approved-by: test-human\n');
  try {
    assert.equal(pp(hook), 'allow');
    // one approval does not grant another: only a person may write KILL_SWITCH and RELEASE_APPROVAL
    assert.equal(pp({ tool_name: 'Write', tool_input: { file_path: '.sdlc/state/KILL_SWITCH' } }), 'deny');
    assert.equal(pp({ tool_name: 'Bash', tool_input: { command: 'echo "approved-by: me" > .sdlc/state/RELEASE_APPROVAL' } }), 'deny');
    assert.equal(pp({ tool_name: 'Write', tool_input: { file_path: '.sdlc/state/CONTROL_EDIT_APPROVAL' } }), 'deny');
  } finally { rmSync(state('CONTROL_EDIT_APPROVAL')); }
  assert.equal(pp(hook), 'deny');
});

test('pre-commit checklist sees what `git commit -a` will stage', () => {
  // The hook is imported in a child process with an empty stdin. A hook reads its event from stdin,
  // so importing one that runs when loaded would block the test runner. The probe only returns a
  // result if the hook guards its main().
  // import() needs a file: URL for an absolute Windows path: it reads the C: of a bare path as a URL scheme.
  const hook = pathToFileURL(path.join(root, '.claude/hooks/pre-commit-checklist.mjs')).href;
  const probe = `const { commitsAll } = await import(${JSON.stringify(hook)});
    console.log(JSON.stringify(${JSON.stringify([
      'git commit -am "wip"',
      'git commit --all -m x',
      'git commit -a',
      'git -c user.name=x commit -a',
      'git commit -m "message with -a inside"',
      'git commit',
    ])}.map(commitsAll)));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', probe], { input: '', encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [true, true, true, true, false, false]);
});

test('protect-paths guards the CONFIGURED gate paths, not just the defaults', () => {
  // in this repo the config sets custom paths for the gate files, and the hook must protect those paths
  const tmp = mkdtempSync(path.join(tmpdir(), 'pp-cfg-'));
  mkdirSync(path.join(tmp, '.claude'), { recursive: true });
  writeFileSync(path.join(tmp, '.claude', 'sdlc.json'), JSON.stringify({
    budget: { killSwitchFile: 'ops/STOP' },
    productionGate: { approvalFile: 'ops/APPROVAL' },
  }));
  try {
    const pp = (ev) => {
      const r = spawnSync(process.execPath, [path.join(root, '.claude/hooks/protect-paths.mjs')], { input: JSON.stringify(ev), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: tmp } });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.permissionDecision ?? 'allow' : 'allow';
    };
    assert.equal(pp({ tool_name: 'Bash', tool_input: { command: 'echo "approved-by: me" > ops/APPROVAL' } }), 'deny');
    assert.equal(pp({ tool_name: 'Bash', tool_input: { command: 'rm ops/STOP' } }), 'deny');
    // the default locations stay protected even when the config names other paths
    assert.equal(pp({ tool_name: 'Write', tool_input: { file_path: '.sdlc/state/RELEASE_APPROVAL' } }), 'deny');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('pre-commit checklist: a deletion can be committed, a staged file that differs from the working tree cannot', () => {
  // Deleted artifacts are excluded from the check (--diff-filter=d), so the deny below can only come
  // from the difference between the staged copy and the file on disk. Both behaviours use the same
  // code that lists staged files, and it is exercised here end to end in a scratch repo.
  const tmp = mkdtempSync(path.join(tmpdir(), 'pcc-'));
  const g = (args) => spawnSync('git', args, { cwd: tmp, encoding: 'utf8' });
  g(['init', '-q', '-b', 'main']);
  g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't']); g(['config', 'commit.gpgsign', 'false']);
  mkdirSync(path.join(tmp, 'spec'));
  const good = readFileSync(path.join(root, 'spec/order-export.md'), 'utf8');
  writeFileSync(path.join(tmp, 'spec/a.md'), good);
  g(['add', '-A']); g(['commit', '-q', '-m', 'seed']);
  const hook = (command) => {
    const r = spawnSync(process.execPath, [path.join(root, '.claude/hooks/pre-commit-checklist.mjs')], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: tmp } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.permissionDecision ?? 'allow' : 'allow';
  };
  try {
    // deleting an artifact can be committed
    g(['rm', '-q', 'spec/a.md']);
    assert.equal(hook('git commit -m "spec: retire a"'), 'allow');
    g(['reset', '-q', '--hard', 'HEAD']);
    // the staged copy differs from the file on disk: deny, and ask for the file to be staged again
    writeFileSync(path.join(tmp, 'spec/a.md'), good + '\nextra line\n');
    g(['add', 'spec/a.md']);
    writeFileSync(path.join(tmp, 'spec/a.md'), good + '\nanother line\n');
    assert.equal(hook('git commit -m "spec: a"'), 'deny');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('a note to the agent never approves the call: no hook answers allow', () => {
  const session_id = `note-${process.pid}-${Date.now()}`;
  for (const tool_name of ['Bash', 'PowerShell']) {
    let o;
    const limit = JSON.parse(readFileSync('.claude/sdlc.json', 'utf8')).budget || {};
    const at = Math.floor((limit.maxToolCallsPerSession || 300) * (limit.warnAt || 0.8));
    // start two calls before the warning: 240 real calls would add 25 seconds to every `npm test`
    mkdirSync(state('budget'), { recursive: true });
    writeFileSync(state(`budget/${session_id}-${tool_name}.json`), JSON.stringify({ calls: at - 2 }));
    for (let i = at - 2; i < at; i++) o = run('loop-budget.mjs', { session_id: `${session_id}-${tool_name}`, tool_name, tool_input: { command: 'echo next' } });
    assert.match(o?.hookSpecificOutput?.additionalContext || '', /Tool-call budget/);
    assert.equal(o.hookSpecificOutput.permissionDecision, undefined, 'a warning must leave the normal permission flow in charge');
  }
  for (const name of readdirSync('.claude/hooks').filter((f) => f.endsWith('.mjs'))) {
    assert.doesNotMatch(readFileSync(`.claude/hooks/${name}`, 'utf8'), /permissionDecision['"]?\s*:\s*['"]allow['"]/, `${name} must not approve a tool call`);
  }
});

test('the allow list does not approve arbitrary code, file writes or folder deletion', () => {
  const { allow } = JSON.parse(readFileSync('.claude/settings.json', 'utf8')).permissions;
  const rules = allow.filter((r) => r.startsWith('Bash(')).map((r) => r.slice(5, -1));
  const allowed = (cmd) => rules.some((r) => new RegExp(`^${r.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\/]/g, '\\$&')).join('.*')}$`).test(cmd));
  for (const cmd of ['node scripts/new.mjs', 'node scripts/../x.mjs', 'node scripts/demo.mjs --dir /tmp/x', 'node scripts/gate.mjs approve-spec x',
    'node scripts/review-evals.mjs run --claude', 'node scripts/bands.mjs --write-intent /tmp', 'node scripts/metrics.mjs --root /tmp/x',
    'npm run demo -- --dir /tmp/x', 'npm run anything', 'npm test -- --import=./x.mjs', 'git difftool -y -x "sh x"', 'git diff --output=x',
    'git log --output=.sdlc/state/RELEASE_APPROVAL', 'git checkout -b x -f', 'mkdir -p .sdlc/state/../../x']) assert.equal(allowed(cmd), false, cmd);
  for (const cmd of ['npm test', 'node scripts/check-spec.mjs plan/x.md', 'node scripts/findings.mjs f.jsonl', 'node scripts/review-evals.mjs score', 'git commit -m x']) assert.equal(allowed(cmd), true, cmd);
});

test('the scripts and the local settings are control files, also through copy and git --output', () => {
  const pp = (tool_name, tool_input) => decision(run('protect-paths.mjs', { tool_name, tool_input }));
  for (const file_path of ['scripts/gate.mjs', 'scripts/new.mjs', 'scripts/lib/common.mjs', '.claude/settings.local.json']) assert.equal(pp('Write', { file_path }), 'deny', file_path);
  for (const command of ['cp /tmp/gate.mjs scripts/', 'cp -r /tmp/lib scripts', 'mv scripts old', 'git diff --output=scripts/gate.mjs HEAD',
    'git log --output=".sdlc/state/RELEASE_APPROVAL" -1', 'git -C . diff --output .claude/settings.json', 'echo x > scripts/new.mjs']) assert.equal(pp('Bash', { command }), 'deny', command);
  for (const command of ['git diff --output=scripts/gate.mjs', "git log '--output=.sdlc/state/RELEASE_APPROVAL'", 'Copy-Item x.mjs scripts\\']) assert.equal(pp('PowerShell', { command }), 'deny', command);
  // macOS file systems ignore case, and cp can name its destination first
  for (const file_path of ['SCRIPTS/gate.mjs', '.SDLC/State/release_approval', '.Claude/Settings.json']) assert.equal(pp('Write', { file_path }), 'deny', file_path);
  for (const command of ['cp -t scripts /tmp/gate.mjs', 'cp --target-directory=scripts /tmp/gate.mjs']) assert.equal(pp('Bash', { command }), 'deny', command);
  for (const command of ['node scripts/check-spec.mjs plan/x.md', 'cp scripts/gate.mjs /tmp/', 'git diff --stat', 'git diff --output=/tmp/d.patch']) assert.equal(pp('Bash', { command }), 'allow', command);
});

test('a document written with a here-document is text, and only then', () => {
  const gate = (command) => decision(run('production-gate.mjs', { tool_name: 'Bash', tool_input: { command } }));
  const pp = (command) => decision(run('protect-paths.mjs', { tool_name: 'Bash', tool_input: { command } }));
  const doc = (body, open = "cat > docs/incidents/x.md <<'EOF'") => `${open}\n${body}\nEOF`;
  const text = 'the signal said deploy the fix to production';
  assert.equal(gate(doc(text)), 'allow');
  assert.equal(gate(doc(text, "cat <<'EOF' >> docs/lessons.md")), 'allow');
  assert.equal(gate(`cd /work/repo; mkdir -p docs/incidents\n${doc(text)}\n${doc(text, "cat > review-examples/005-x/diff.patch <<'EOF'")}\ngit stash pop && git status --short`), 'allow');
  assert.equal(pp(doc('node scripts/gate.mjs approve-spec x\ncp a scripts/gate.mjs')), 'allow');
  const deploy = 'make deploy ENV=prod';
  for (const command of [doc(deploy, "cat <<'EOF' | sh"), doc(deploy, "bash <<'EOF'"), doc(deploy, "cat > docs/x.sh <<'EOF'"), doc(deploy, "cat > run.md <<'EOF'"),
    doc(deploy, "cat > docs/../x.md <<'EOF'"), doc(`$(${deploy})`, 'cat > docs/x.md <<EOF'), doc(deploy, "cat > docs/x.md <<'EOF' && sh docs/x.md"),
    `${doc(deploy)}\nsh docs/x.md`, `${doc(deploy)}\ncat docs/x.md | sh`, `${doc('text')}\n${deploy}`, `cd repo\n${doc(deploy)}; sh docs/x.md`,
    `bash <<'A'\ncat > docs/x.md <<'EOF'\nA\n${deploy}\nEOF`, `echo '\ncat > docs/x.md <<'EOF'\n'\n${deploy}\nEOF`, `cat > docs/x.md <<'EOF'\n${deploy}`,
    `${doc(deploy)}\n. docs/x.md`, `cd repo &\n${doc(deploy)}`, `# note \\\n${doc(deploy, "cat <<'EOF' | sh")}`]) assert.equal(gate(command), 'deny', command);
  // bash reads a carriage return or a no-break space as part of the delimiter, so the text ends earlier than it looks
  for (const odd of ['\r', '\u00a0', '\v']) assert.equal(gate(`cat > docs/x.md <<'EOF'${odd}\nEOF${odd}\n${deploy}\nEOF`), 'deny', JSON.stringify(odd));
  assert.equal(pp(doc('x', "cat > docs/x.md <<'EOF'") + '\ncp a scripts/gate.mjs'), 'deny');
});

test('production-gate needs a recent approval that names a person', (t) => {
  t.after(stashState('RELEASE_APPROVAL'));
  const ev = { tool_name: 'Bash', tool_input: { command: 'make deploy ENV=prod' } };
  assert.equal(decision(run('production-gate.mjs', ev)), 'deny');
  writeFileSync(state('RELEASE_APPROVAL'), 'approved-by: test-human\n');
  try { assert.equal(decision(run('production-gate.mjs', ev)), 'allow'); } finally { rmSync(state('RELEASE_APPROVAL')); }
  assert.equal(decision(run('production-gate.mjs', { tool_name: 'Bash', tool_input: { command: 'npm test' } })), 'allow');
});

test('loop-budget: kill switch and cap', () => {
  const sid = `test-${Date.now()}`;
  writeFileSync(state('KILL_SWITCH'), 'test');
  try { assert.equal(decision(run('loop-budget.mjs', { session_id: sid, tool_name: 'Read' })), 'deny'); } finally { rmSync(state('KILL_SWITCH')); }
  // The cap itself is tested in a scratch root with a budget of 5. That does not depend on the value
  // configured in this repo (which a team may raise), and it is 60 times faster than making 300 calls.
  const tmp = mkdtempSync(path.join(tmpdir(), 'budget-'));
  mkdirSync(path.join(tmp, '.claude'), { recursive: true });
  writeFileSync(path.join(tmp, '.claude', 'sdlc.json'), JSON.stringify({ budget: { maxToolCallsPerSession: 5 } }));
  try {
    let last;
    for (let i = 0; i < 7; i++) {
      const r = spawnSync(process.execPath, [path.join(root, '.claude/hooks/loop-budget.mjs')], { input: JSON.stringify({ session_id: sid, tool_name: 'Read' }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: tmp } });
      assert.equal(r.status, 0, r.stderr);
      last = r.stdout ? JSON.parse(r.stdout) : null;
    }
    assert.equal(decision(last), 'deny');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('stop-done never loops and asks once in fix mode', () => {
  writeFileSync(state('FIX_MODE'), '');
  try {
    assert.equal(run('stop-done.mjs', { stop_hook_active: false })?.decision, 'block');
    assert.equal(run('stop-done.mjs', { stop_hook_active: true }), null);
  } finally { rmSync(state('FIX_MODE')); }
});

test('settings.json starts every hook without a shell and names its file under the project root', () => {
  const { hooks } = JSON.parse(readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
  const declared = Object.values(hooks).flat().flatMap((group) => group.hooks);
  assert.ok(declared.length);
  for (const h of declared) {
    // With "args" no shell reads the line. As one string, "$CLAUDE_PROJECT_DIR" is empty in PowerShell.
    assert.equal(h.command, 'node');
    assert.match(h.args[0], /^\$\{CLAUDE_PROJECT_DIR\}\/\.claude\/hooks\/[\w-]+\.mjs$/);
    assert.ok(existsSync(path.join(root, h.args[0].replace('${CLAUDE_PROJECT_DIR}/', ''))), h.args[0]);
  }
});

test('npm test does not touch the live state folder', () => {
  // every state file of this suite is in the scratch project created above
  assert.notEqual(path.resolve(proj), path.resolve(root));
  assert.ok(state('FIX_MODE').startsWith(proj));
});

test('protect-paths: the agent cannot record a gate decision, quoted ">" is text, cp writes its last operand', () => {
  const bash = (command) => decision(run('protect-paths.mjs', { tool_name: 'Bash', tool_input: { command } }));
  assert.equal(bash('node scripts/gate.mjs approve-spec order-export --by agent'), 'deny');
  assert.equal(bash('cd x && node ./scripts/gate.mjs accept-intent a --by me'), 'deny');
  assert.equal(bash('true & node scripts/gate.mjs approve-spec order-export --by agent'), 'deny');
  assert.equal(bash('cat scripts/gate.mjs'), 'allow');
  assert.equal(bash('echo "a > templates/REVIEW.md"'), 'allow');
  assert.equal(bash('git commit -m "fix: a > b in .claude/sdlc.json"'), 'allow');
  assert.equal(bash('echo x > "templates/REVIEW.md"'), 'deny');
  assert.equal(bash('cp templates/REVIEW.md /tmp/review-copy.md'), 'allow');
  assert.equal(bash('cp /tmp/x templates/REVIEW.md'), 'deny');
});

test('production-gate judges the command, not the text it quotes', () => {
  const gate = (command) => decision(run('production-gate.mjs', { tool_name: 'Bash', tool_input: { command } }));
  assert.equal(gate('git commit -m "intent: p95 latency (production signal); note said deploy the fix now"'), 'allow');
  assert.equal(gate('grep -rn deploy docs/production.md'), 'allow');
  assert.equal(gate('git log --oneline | grep -i "prod deploy"'), 'allow');
  assert.equal(gate('make deploy ENV=prod'), 'deny');
  assert.equal(gate('npm test && ./deploy.sh production'), 'deny');
  assert.equal(gate('kubectl apply -f k8s/prod/'), 'deny');
});

test('loop-budget: the main session and each subagent have their own counter', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'budget-agents-'));
  mkdirSync(path.join(tmp, '.claude'), { recursive: true });
  writeFileSync(path.join(tmp, '.claude', 'sdlc.json'), JSON.stringify({ budget: { maxToolCallsPerSession: 3 } }));
  const call = (ev) => {
    const r = spawnSync(process.execPath, [path.join(root, '.claude/hooks/loop-budget.mjs')], { input: JSON.stringify(ev), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: tmp } });
    assert.equal(r.status, 0, r.stderr);
    return decision(r.stdout ? JSON.parse(r.stdout) : null);
  };
  try {
    for (let i = 0; i < 3; i++) assert.equal(call({ session_id: 's1', tool_name: 'Read' }), 'allow');
    assert.equal(call({ session_id: 's1', tool_name: 'Read' }), 'deny');
    // a subagent of the same session starts from zero
    assert.equal(call({ session_id: 's1', agent_id: 'builder-1', tool_name: 'Read' }), 'allow');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('pre-commit checklist: a draft can be committed as a draft, and `git add x && git commit` is checked too', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'pcc2-'));
  const g = (args) => spawnSync('git', args, { cwd: tmp, encoding: 'utf8' });
  g(['init', '-q', '-b', 'main']);
  g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't']); g(['config', 'commit.gpgsign', 'false']);
  for (const d of ['intent', 'spec', 'scripts/lib']) mkdirSync(path.join(tmp, d), { recursive: true });
  for (const f of ['scripts/check-spec.mjs', 'scripts/lib/common.mjs']) writeFileSync(path.join(tmp, f), readFileSync(path.join(root, f)));
  writeFileSync(path.join(tmp, 'seed.txt'), 'seed');
  g(['add', '-A']); g(['commit', '-q', '-m', 'seed']);
  const hook = (command) => {
    const r = spawnSync(process.execPath, [path.join(root, '.claude/hooks/pre-commit-checklist.mjs')], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: tmp } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.permissionDecision ?? 'allow' : 'allow';
  };
  try {
    // /intent step 6: the intent is committed while its Decision is still pending
    writeFileSync(path.join(tmp, 'intent/refund.md'), readFileSync(path.join(root, 'intent/record-refund.md')));
    g(['add', 'intent/refund.md']);
    assert.equal(hook('git commit -m "intent: record a refund"'), 'allow');
    g(['commit', '-q', '-m', 'intent']);
    // LF in the index and CRLF on disk is what core.autocrlf=true produces: the same text, not a stale staged copy
    g(['config', 'core.autocrlf', 'true']);
    writeFileSync(path.join(tmp, 'intent/refund.md'), readFileSync(path.join(root, 'intent/record-refund.md'), 'utf8').replace('## Problem', '## Problem\nOne more line.').replace(/\r?\n/g, '\r\n'));
    g(['add', 'intent/refund.md']);
    assert.equal(hook('git commit -m "intent: one more line"'), 'allow');
    g(['commit', '-q', '-m', 'intent, one more line']);
    g(['config', '--unset', 'core.autocrlf']);
    // a bad spec staged by the same command that commits it used to pass unchecked
    writeFileSync(path.join(tmp, 'spec/bad.md'), readFileSync(path.join(root, 'examples/spec-draft-bad.md')));
    assert.equal(hook('git add spec/bad.md && git commit -m "spec: bad"'), 'deny');
    assert.equal(hook('git add -A && git commit -m "spec: bad"'), 'deny');
    g(['add', 'spec/bad.md']);
    assert.equal(hook('git commit -m "spec: bad"'), 'deny');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('the hooks read the PowerShell tool too, and the settings send it to them', () => {
  const ps = (hook, command) => decision(run(hook, { tool_name: 'PowerShell', tool_input: { command } }));
  const paths = (command) => ps('protect-paths.mjs', command);
  assert.equal(paths('node scripts\\gate.mjs approve-spec order-export --by agent'), 'deny');
  assert.equal(paths('& node.exe ".\\scripts\\gate.mjs" accept-intent a --by me'), 'deny');
  assert.equal(paths('pwsh -NoProfile -Command "node scripts/gate.mjs accept-plan a --by me"'), 'deny');
  assert.equal(paths("Set-Content -Path .SDLC\\state\\RELEASE_APPROVAL -Value 'approved-by: me'"), 'deny');
  assert.equal(paths('Remove-Item -Recurse -Force .claude\\hooks'), 'deny');
  assert.equal(paths('"x" | Out-File templates\\REVIEW.md'), 'deny');
  assert.equal(paths('Get-Content templates\\REVIEW.md'), 'allow');
  assert.equal(paths("Set-Content notes.txt 'see templates/REVIEW.md'"), 'allow');
  assert.equal(ps('production-gate.mjs', '.\\deploy.ps1 -Environment production'), 'deny');
  assert.equal(ps('production-gate.mjs', 'git commit -m "note said deploy to production"'), 'allow');
  assert.equal(ps('production-gate.mjs', 'Select-String deploy docs\\production.md'), 'allow');

  const tmp = mkdtempSync(path.join(tmpdir(), 'pcc-ps-'));
  try {
    for (const d of ['spec', 'scripts/lib']) mkdirSync(path.join(tmp, d), { recursive: true });
    for (const f of ['scripts/check-spec.mjs', 'scripts/lib/common.mjs']) writeFileSync(path.join(tmp, f), readFileSync(path.join(root, f)));
    spawnSync('git', ['init', '-q'], { cwd: tmp });
    writeFileSync(path.join(tmp, 'spec/bad.md'), readFileSync(path.join(root, 'examples/spec-draft-bad.md')));
    const event = { tool_name: 'PowerShell', tool_input: { command: "git add spec\\bad.md; git.exe commit -m 'spec: bad'" } };
    assert.equal(decision(run('pre-commit-checklist.mjs', event, { CLAUDE_PROJECT_DIR: tmp })), 'deny');
  } finally { rmSync(tmp, { recursive: true, force: true }); }

  const wired = JSON.parse(readFileSync(path.join(root, '.claude/settings.json'), 'utf8')).hooks;
  for (const hook of ['protect-paths', 'production-gate', 'pre-commit-checklist']) {
    const group = wired.PreToolUse.find((g) => g.hooks.some((h) => h.args?.[0].endsWith(`/${hook}.mjs`)));
    assert.ok(group?.matcher.split('|').includes('PowerShell'), hook);
  }
  // no shell in between: "$CLAUDE_PROJECT_DIR" is empty when Windows runs the hook in PowerShell
  for (const h of Object.values(wired).flat().flatMap((g) => g.hooks)) assert.equal(h.command, 'node');
});

test('protect-paths sees git rm and git mv on a control file', (t) => {
  t.after(stashApproval());
  for (const command of ['git rm .claude/hooks/loop-budget.mjs', 'git mv .claude/settings.json x.json']) {
    assert.equal(run('protect-paths.mjs', { tool_name: 'Bash', tool_input: { command } })?.hookSpecificOutput?.permissionDecision, 'deny');
  }
});
