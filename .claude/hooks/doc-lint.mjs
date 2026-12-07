#!/usr/bin/env node
// owner: @docs-owner
// PostToolUse (Edit|Write), and also a standalone command (`node .claude/hooks/doc-lint.mjs --all`, run
// periodically by CI). Checks that the docs are kept up to date (block 2). Every agent session reads the
// docs, so an out-of-date page does more harm than a missing page.
//  - after an edit under src/**: if no page in docs/ mentions that module, add a note to the agent's context
//  - docs pages carry front matter `owner:` and `last-verified: YYYY-MM-DD`; pages older than docs.staleDays are listed
// Never blocks. The definition of done (/done) makes the same check on every module that changed.
import fs from 'node:fs';
import path from 'node:path';
import { readEvent, config, root, context, matches, filesOf } from './_lib.mjs';

const cfg = config();
const dirs = cfg.docs?.dirs || ['docs'];
const staleDays = cfg.docs?.staleDays || 90;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (p.endsWith('.md')) out.push(p);
  }
  return out;
}
const pages = dirs.flatMap((d) => walk(path.join(root, d)));

function stale() {
  const out = [];
  for (const p of pages) {
    const text = fs.readFileSync(p, 'utf8');
    const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const rel = path.relative(root, p);
    if (!fm) { out.push(`${rel}: no front matter (owner, last-verified)`); continue; }
    const owner = (fm[1].match(/owner:\s*(\S+)/) || [])[1];
    const lv = (fm[1].match(/last-verified:\s*(\d{4}-\d{2}-\d{2})/) || [])[1];
    if (!owner) out.push(`${rel}: no owner`);
    if (!lv) out.push(`${rel}: no last-verified date`);
    else if ((Date.now() - Date.parse(lv)) / 86400e3 > staleDays) out.push(`${rel}: last verified on ${lv}, which is more than ${staleDays} days ago`);
  }
  return out;
}

if (process.argv.includes('--all')) {
  const s = stale();
  console.log(s.length ? `doc-lint: ${s.length} issue(s)\n- ${s.join('\n- ')}` : `doc-lint: ${pages.length} page(s), each with an owner and a last-verified date within ${staleDays} days`);
  process.exit(s.length && process.argv.includes('--strict') ? 1 : 0);
}

const ev = readEvent();
const notes = [];
for (const f of filesOf(ev)) {
  if (!matches(f, cfg.sourcePaths || ['src/**'])) continue;
  const rel = path.relative(root, path.resolve(root, f)).replace(/\\/g, '/');
  const base = path.basename(rel).replace(/\.[^.]+$/, '');
  const mentioned = pages.some((p) => { const t = fs.readFileSync(p, 'utf8'); return t.includes(rel) || t.includes(base); });
  if (!mentioned) notes.push(`No page under ${dirs.join(', ')} mentions ${rel}. If a later session would need to know how this module behaves, add or update a page (with owner and last-verified) before you ask the person to type /done.`);
}
const s = stale();
if (s.length) notes.push(`Docs pages with a problem (${s.length}): ${s.slice(0, 3).join('; ')}${s.length > 3 ? '; ...' : ''}`);
context('PostToolUse', notes.length ? notes.join('\n') : undefined);
