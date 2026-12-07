#!/usr/bin/env node
// Inventory of the files that configure the agent, with a named owner for each file.
//
// CLAUDE.md, skills, hooks, agents, REVIEW.md, bands.yaml and settings.json are all policy written
// as code. The playbook limits CLAUDE.md to one page and names an owner per skill, but nobody owns
// the whole set. This script lists every such file, reads its owner (front matter `owner:` or the
// table in docs/CONFIG-INVENTORY.md), and with --check exits 1 when an owner is missing.
//
//   node scripts/config-inventory.mjs [--check] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { readText, parseFrontmatter, findRoot, parseArgs, table, walk, isMain } from './lib/common.mjs';

const KINDS = [
  { kind: 'instructions', globs: ['CLAUDE.md'] },
  { kind: 'settings', globs: ['.claude/settings.json', '.claude/sdlc.json'] },
  { kind: 'agent', dir: '.claude/agents', ext: '.md' },
  { kind: 'skill', dir: '.claude/skills', ext: 'SKILL.md' },
  { kind: 'hook', dir: '.claude/hooks', ext: '.mjs' },
  { kind: 'review-policy', globs: ['REVIEW.md', 'templates/REVIEW.md'] },
  { kind: 'bands', globs: ['bands.yaml', 'templates/bands.yaml'] },
];

export function ownersFromInventory(root) {
  const file = path.join(root, 'docs', 'CONFIG-INVENTORY.md');
  const map = new Map();
  if (!fs.existsSync(file)) return map;
  for (const line of readText(file).split(/\r?\n/)) {
    const m = line.match(/^\|\s*`?([^|`]+?)`?\s*\|\s*(@?[^|]+?)\s*\|/);
    if (m && !/^-+$/.test(m[2]) && m[1] !== 'path' && m[1] !== 'File') map.set(m[1].trim(), m[2].trim());
  }
  return map;
}

export function inventory(root) {
  const fromDoc = ownersFromInventory(root);
  const rows = [];
  const add = (kind, file) => {
    const rel = path.relative(root, file).replace(/\\/g, '/');
    const text = readText(file);
    let owner = '';
    let source = 'file';
    if (/\.md$/.test(file)) owner = parseFrontmatter(text).owner || '';
    if (!owner) {
      const m = text.match(/^\s*(\/\/|#)\s*owner:\s*(@?\S+)/m);
      if (m) owner = m[2];
    }
    if (!owner && /\.json$/.test(file)) {
      try { owner = JSON.parse(text)._owner || ''; } catch {}
    }
    if (!owner && fromDoc.get(rel)) { owner = fromDoc.get(rel); source = 'inventory'; }
    rows.push({ kind, file: rel, owner, source: owner ? source : 'missing' });
  };
  for (const k of KINDS) {
    if (k.globs) for (const g of k.globs) if (fs.existsSync(path.join(root, g))) add(k.kind, path.join(root, g));
    if (k.dir) for (const f of walk(path.join(root, k.dir), (p) => p.endsWith(k.ext) && !path.basename(p).startsWith('_'))) add(k.kind, f);
  }
  return rows;
}

function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['check', 'json'] });
  const root = findRoot();
  const rows = inventory(root);
  const missing = rows.filter((r) => !r.owner);
  if (args.json) console.log(JSON.stringify(rows, null, 2));
  else {
    console.log(table(rows.map((r) => [r.kind, r.file, r.owner || '(none)', r.source]), ['kind', 'file', 'owner', 'owner from']));
    console.log(`\n${rows.length} assets, ${missing.length} without owner.`);
  }
  if (args.check && missing.length) {
    console.error(`\nowner missing for: ${missing.map((m) => m.file).join(', ')}\nAdd "owner: @name" in the file's front matter or a row in docs/CONFIG-INVENTORY.md.`);
    process.exit(1);
  }
}

if (isMain(import.meta.url)) main();
