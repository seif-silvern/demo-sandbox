// Shared helpers for the kit's scripts and hooks. There are no dependencies, on purpose:
// everything here must run in a customer's CI on Node 22 or later with nothing installed.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * True when the module whose import.meta.url is given is the script Node was started with.
 * Comparing against `file://${process.argv[1]}` fails when the path contains a space, an accent,
 * a symlink or a Windows drive letter: main() then never runs and the script exits 0 without doing
 * anything. pathToFileURL with realpath handles all four cases.
 */
export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return metaUrl === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

/** The path of `inner` relative to `outer` when it is `outer` ('') or lies under it, otherwise null. Windows ignores case. */
export function pathUnder(outer, inner) {
  const fold = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const rel = path.relative(fold(outer), fold(inner));
  return rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel) ? null : rel;
}

/**
 * copyTree and removeTree copy and delete a file or a folder with plain file calls (mkdir, readdir, copyFile, unlink,
 * rmdir) instead of fs.cpSync and fs.rmSync. On Windows, in several Node releases, a path with an accent in it is
 * reported to defeat the native code behind those two without any error (nodejs/node issues 61878 and 56049).
 * copyTree neither follows nor copies a symbolic link, and removeTree deletes the link, not what it points to.
 * `leftOut(path)` names the source paths to leave out.
 */
export function copyTree(src, dest, leftOut = () => false) {
  if (leftOut(src)) return;
  if (pathUnder(src, dest) !== null) throw new Error(`copyTree: ${dest} lies inside ${src}`);
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) return;
  if (!st.isDirectory()) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    return;
  }
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src)) copyTree(path.join(src, e), path.join(dest, e), leftOut);
}

export function removeTree(target) {
  const st = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isDirectory()) for (const e of fs.readdirSync(target)) removeTree(path.join(target, e));
  for (let tries = 1; ; tries++) {
    try { return st.isDirectory() ? fs.rmdirSync(target) : fs.unlinkSync(target); } catch (e) {
      // On Windows a virus scanner may hold a file for a moment, and a read-only file, as git's objects are, may be refused.
      if (process.platform !== 'win32' || tries === 5 || !['EBUSY', 'ENOTEMPTY', 'EPERM'].includes(e.code)) throw e;
      if (e.code === 'EPERM' && st.isFile()) fs.chmodSync(target, 0o666);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

export function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

export function readJsonl(file) {
  return readText(file)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l, i) => {
      try {
        return JSON.parse(l);
      } catch (e) {
        throw new Error(`${file}:${i + 1}: invalid JSON line (${e.message})`);
      }
    });
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(readText(file));
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw e;
  }
}

/** Locate the project root: the nearest ancestor holding .claude/sdlc.json or package.json. */
export function findRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.claude', 'sdlc.json')) || fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

export function loadConfig(root = findRoot()) {
  return readJson(path.join(root, '.claude', 'sdlc.json'), {});
}

/** Parse a YAML-style front matter block (--- ... ---) into a flat object. Only `key: value` lines. */
export function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

/** Split a markdown document into sections keyed by heading text (## level). */
export function sections(md) {
  const out = new Map();
  let current = '_preamble';
  const lines = md.split(/\r?\n/);
  const buf = { _preamble: [] };
  for (const line of lines) {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) {
      current = h[1].trim();
      buf[current] = [];
      continue;
    }
    (buf[current] ||= []).push(line);
  }
  for (const [k, v] of Object.entries(buf)) out.set(k, v.join('\n').trim());
  return out;
}

/** Convert a glob (supports **, *, ?) into a RegExp matching POSIX-style paths. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('.+^${}()|[]\\'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}

export function matchesAny(file, globs = []) {
  const p = file.replace(/\\/g, '/').replace(/^\.\//, '');
  return globs.some((g) => globToRegExp(g).test(p) || globToRegExp(g).test(path.basename(p)));
}

/**
 * Minimal YAML subset parser, enough for bands.yaml and similar config files:
 * nested maps by indentation, lists of scalars, lists of maps, scalars, comments.
 * Not a general YAML parser: no anchors, no multi-line strings, no flow syntax.
 */
export function parseYaml(text) {
  const lines = text
    .split(/\r?\n/)
    .map((raw) => ({ raw, indent: raw.match(/^ */)[0].length, text: raw.replace(/\s+#.*$/, '').trim() }))
    .filter((l) => l.text && !l.text.startsWith('#'));
  let i = 0;
  function scalar(v) {
    if (v === '' ) return null;
    if (/^["'].*["']$/.test(v)) return v.slice(1, -1);
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (v === 'null' || v === '~') return null;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(',').map((s) => scalar(s.trim())).filter((x) => x !== null);
    return v;
  }
  function block(indent) {
    if (i >= lines.length) return null;
    if (lines[i].text.startsWith('- ')) return list(indent);
    return map(indent);
  }
  function map(indent) {
    const out = {};
    while (i < lines.length && lines[i].indent === indent && !lines[i].text.startsWith('- ')) {
      const l = lines[i];
      const m = l.text.match(/^([^:]+):\s*(.*)$/);
      if (!m) throw new Error(`yaml: cannot parse line "${l.raw}"`);
      const key = m[1].trim();
      const rest = m[2].trim();
      i++;
      if (rest === '') {
        const next = lines[i];
        out[key] = next && next.indent > indent ? block(next.indent) : next && next.indent === indent && next.text.startsWith('- ') ? list(indent) : null;
      } else out[key] = scalar(rest);
    }
    return out;
  }
  function list(indent) {
    const out = [];
    while (i < lines.length && lines[i].indent === indent && lines[i].text.startsWith('- ')) {
      const l = lines[i];
      const item = l.text.slice(2).trim();
      const kv = item.match(/^([^:]+):\s*(.*)$/);
      if (kv && !/^["']/.test(item)) {
        // A list of maps: rewrite the item's first key as an indented map line, then parse the map.
        const childIndent = indent + 2;
        lines[i] = { raw: l.raw, indent: childIndent, text: item };
        out.push(map(childIndent));
      } else {
        i++;
        out.push(scalar(item));
      }
    }
    return out;
  }
  const result = block(lines[0]?.indent ?? 0) ?? {};
  if (i < lines.length) throw new Error(`yaml: unexpected line "${lines[i].raw}"`);
  return result;
}

export function loadYaml(file) {
  return parseYaml(readText(file));
}

/** Format rows as an aligned text table and return it as a string. */
export function table(rows, headers) {
  const all = [headers, ...rows.map((r) => r.map((c) => String(c ?? '')))];
  const widths = headers.map((_, c) => Math.max(...all.map((r) => r[c].length)));
  const line = (r) => r.map((c, i) => c.padEnd(widths[i])).join('  ');
  return [line(all[0]), widths.map((w) => '-'.repeat(w)).join('  '), ...all.slice(1).map(line)].join('\n');
}

export function mean(xs) {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
export function stddev(xs) {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1));
}

export function parseArgs(argv, opts = {}) {
  // Flags named in opts.boolean never take a value, so `--json spec/x.md` keeps the file in args._
  const booleans = new Set(opts.boolean || []);
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) args[k] = v;
      else if (!booleans.has(k) && argv[i + 1] && !argv[i + 1].startsWith('--')) args[k] = argv[++i];
      else args[k] = true;
    } else args._.push(a);
  }
  return args;
}

export function walk(dir, filter = () => true, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.name === 'node_modules' || e.name === '.git') continue;
    if (e.isDirectory()) walk(p, filter, out);
    else if (filter(p)) out.push(p);
  }
  return out;
}
