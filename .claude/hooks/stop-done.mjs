#!/usr/bin/env node
// owner: @eng-quality
// Stop: a check on the definition of done. Deterministic, and asks the agent to continue at most once.
//  - fix mode is still active: the fix is not done until /done has run (verification, docs, findings)
//  - SDLC_STRICT_DONE=1: uncommitted source changes and nothing changed under docs/ (lessons included): ask once
// stop_hook_active=true means the hook has already asked once, so it exits and never loops.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readEvent, root, keepGoing } from './_lib.mjs';

const ev = readEvent();
if (ev.stop_hook_active) process.exit(0);
if (fs.existsSync(path.join(root, '.sdlc/state/FIX_MODE'))) keepGoing('Fix mode is still active. Run the verification command and report its result, then ask the person to type /done (it updates the docs, logs the findings and removes the fix-mode marker). If something blocks you, say exactly what it is.');
if (process.env.SDLC_STRICT_DONE === '1') {
  const r = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
  if (r.status === 0) {
    const changed = r.stdout.split('\n').filter(Boolean).map((l) => l.slice(3));
    const src = changed.filter((f) => /^(src|lib|app)\//.test(f));
    const docs = changed.filter((f) => /^docs\//.test(f));
    if (src.length && !docs.length) keepGoing(`Definition of done: ${src.length} source file(s) have uncommitted changes and nothing under docs/ has changed. Update the page that describes this behaviour, or say in one line why no update is needed. Then stop.`);
  }
}
process.exit(0);
