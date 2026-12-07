// Shared helpers for the hooks. A hook is deterministic code that makes no judgement, which is why
// it may run unattended. Every hook reads the event JSON on stdin, answers with JSON on stdout,
// and never throws, because a hook that crashes must not block the person.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** True when this module is the script Node was started with (works with spaces, accents and symlinks in the path, and on Windows). */
export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return metaUrl === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

export const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();

export function readEvent() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function config() {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, '.claude', 'sdlc.json'), 'utf8'));
  } catch {
    return {};
  }
}

export function statePath(...p) {
  const dir = path.join(root, '.sdlc', 'state');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, ...p);
}

export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('.+^${}()|[]\\'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}

export function matches(file, globs = [], { ignoreCase = false } = {}) {
  const rel = path.relative(root, path.resolve(root, file)).replace(/\\/g, '/');
  return globs.some((g) => {
    const re = new RegExp(globToRegExp(g).source, ignoreCase ? 'i' : '');
    return re.test(rel) || re.test(path.basename(rel));
  });
}

/** PreToolUse: refuse the call. The reason is shown to the agent. */
export function deny(reason, extra = {}) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason, ...extra } }));
  process.exit(0);
}

/**
 * PreToolUse: do not block the call, optionally adding a note to the agent's context. It never answers
 * permissionDecision 'allow': that would skip the permission prompt for the whole call, including anything
 * chained after the part the hook looked at. The normal permission rules decide.
 */
export function allow(note) {
  if (note) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: note } }));
  process.exit(0);
}

/** PostToolUse / SessionStart / UserPromptSubmit: add context without blocking. */
export function context(eventName, note) {
  if (note) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: eventName, additionalContext: note } }));
  process.exit(0);
}

/** Stop: ask the agent to continue (once), and give the reason. */
export function keepGoing(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
}

export function filesOf(event) {
  const i = event.tool_input || {};
  return [i.file_path, i.path, i.notebook_path].filter(Boolean);
}

// ---------- documents written with a here-document ----------
const DOC = String.raw`((?:docs|review-examples)/[\w./-]+\.(?:md|txt|patch|json))`;
const DOC_OPENERS = [
  new RegExp(String.raw`^cat[ \t]*>>?[ \t]*${DOC}[ \t]+<<[ \t]*(['"])([A-Za-z_]\w*)\2$`),
  new RegExp(String.raw`^cat[ \t]*<<[ \t]*(['"])([A-Za-z_]\w*)\1[ \t]*>>?[ \t]*${DOC}$`),
];
const DOC_COMPANION = /^(?:cd|mkdir|ls|git add|git status|git stash pop)(?:[ \t]|$)/;

/**
 * Removes the bodies of here-documents that only write a document, so the hooks do not read prose as commands.
 * It is deliberately narrow: a quoted delimiter (nothing expands), a document under docs/ or review-examples/,
 * and nothing else in the command except cd, mkdir, ls and a few git commands that cannot run the text. One
 * line outside that shape and the command is returned untouched, so all of it is checked.
 */
export function withoutDocumentBodies(source) {
  const lines = String(source).split('\n');
  const kept = [];
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    // only spaces and tabs: anything else is part of the word for bash
    const line = lines[i].replace(/^[ \t]+|[ \t]+$/g, '');
    const first = line.match(DOC_OPENERS[0]);
    const second = first ? null : line.match(DOC_OPENERS[1]);
    if (first || second) {
      const file = first ? first[1] : second[3];
      const delimiter = first ? first[3] : second[2];
      const end = lines.indexOf(delimiter, i + 1);
      if (end < 0 || file.includes('..')) return source;
      kept.push(line);
      found = true;
      i = end;
      continue;
    }
    if (!line) continue;
    if (!/^[\w@%+=:,./ \t;&-]+$/.test(line)) return source;
    for (const part of line.split(/;|&&/).map((p) => p.trim())) {
      if (part && (part.includes('&') || !DOC_COMPANION.test(part))) return source;
    }
    kept.push(line);
  }
  return found ? kept.join('\n') : source;
}

// ---------- PowerShell ----------
// On Windows, Claude Code has a PowerShell tool next to Bash, or instead of it. Its syntax differs (cmdlets and
// aliases, case-insensitive names, backtick escapes, backslash paths), so it has its own reader. Like the
// Bash check, this is a pattern match: a variable, a change of folder or an unknown program gets past it.

/** Splits a PowerShell command into simple commands: the words, the redirection targets, and whether it is piped into. */
function psSplit(source) {
  const s = String(source).replace(/`\r?\n/g, ' ');
  const out = [];
  let words = [], redirects = [], word = null, quoted = false, redirect = false, piped = false;
  const endWord = () => {
    if (word === null) return;
    if (redirect) redirects.push(word); else words.push({ text: word, quoted });
    word = null; quoted = false; redirect = false;
  };
  const endCommand = (pipe = false) => {
    endWord();
    if (words.length || redirects.length) out.push({ words, redirects, piped });
    words = []; redirects = []; redirect = false; piped = pipe;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"') {
      let text = '';
      for (i++; i < s.length; i++) {
        if (s[i] === c && s[i + 1] === c) { text += c; i++; }
        else if (s[i] === c) break;
        else if (c === '"' && s[i] === '`' && i + 1 < s.length) text += s[++i];
        else text += s[i];
      }
      word = (word ?? '') + text; quoted = true;
      // "$(...)" runs even inside double quotes
      if (c === '"') for (const m of text.matchAll(/\$\(([^)]*)\)/g)) out.push(...psSplit(m[1]));
    } else if (c === '`' && i + 1 < s.length) word = (word ?? '') + s[++i];
    else if (c === '#' && word === null) { while (i + 1 < s.length && s[i + 1] !== '\n') i++; }
    else if (c === '>') {
      if (word !== null && /^[0-6*]$/.test(word)) word = null;
      endWord();
      if (s[i + 1] === '>') i++;
      if (s[i + 1] === '&') i += 2; else redirect = true;
    } else if (c === '|') {
      if (s[i + 1] === '|') { i++; endCommand(); } else endCommand(true);
    } else if (c === '&') {
      if (s[i + 1] === '&') i++;
      endCommand();
    } else if (';\n\r(){}'.includes(c)) endCommand();
    else if (c === '$' && s[i + 1] === '(') endCommand();
    else if (c === ' ' || c === '\t' || c === ',') endWord();
    else word = (word ?? '') + c;
  }
  endCommand();
  return out;
}

const psName = (text) => text.replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
const psPath = (text) => text.replace(/^(?:[\w.]+\\)?FileSystem::/i, '').replace(/\\/g, '/');

/** The commands a PowerShell line runs, including those handed to a nested shell. */
export function psCommands(source, depth = 0) {
  const out = [];
  for (const cmd of psSplit(source)) {
    let w = cmd.words;
    while (w.length && ((!w[0].quoted && (w[0].text === '.' || w[0].text === '=')) || psName(w[0].text) === 'sudo')) w = w.slice(1);
    // "$x = command": what runs is on the right of the sign
    if (w.length > 2 && w[0].text.startsWith('$') && w[1].text === '=') w = w.slice(2);
    const name = w.length ? psName(w[0].text) : '';
    const args = w.slice(1);
    out.push({ ...cmd, words: w, name, args });
    if (depth >= 3) continue;
    const text = args.map((a) => a.text);
    let inner = null;
    if (/^(powershell|pwsh|cmd|bash|sh|wsl)$/.test(name)) {
      const enc = text.findIndex((a) => /^-e(c|nc\w*)?$/i.test(a));
      const at = text.findIndex((a) => /^(-c\w*|-lc|\/c|\/k)$/i.test(a));
      if (enc >= 0 && /^(powershell|pwsh)$/.test(name)) inner = Buffer.from(text[enc + 1] || '', 'base64').toString('utf16le');
      else if (at >= 0) inner = text.slice(at + 1).join(' ');
      else if (name === 'wsl') inner = text.join(' ');
    } else if (name === 'iex' || name === 'invoke-expression') inner = text.filter((a) => !/^-c\w*$/i.test(a)).join(' ');
    else if (/^(start-process|saps|start)$/.test(name)) inner = text.filter((a) => !a.startsWith('-')).join(' ');
    if (inner) out.push(...psCommands(inner, depth + 1));
  }
  return out;
}

const PS_WRITE = /^(set-content|sc|add-content|ac|clear-content|clc|out-file|tee-object|tee|new-item|ni|remove-item|ri|rm|del|erase|rd|rmdir|move-item|move|mi|mv|rename-item|ren|rni|copy-item|copy|cpi|cp|mkdir|md|touch|truncate|set-itemproperty|sp|set-item|si|export-csv|epcsv|export-clixml)$/;
const PS_COPY = /^(copy-item|copy|cpi|cp)$/;
const PS_TREE = /^(remove-item|ri|rm|del|erase|rd|rmdir|move-item|move|mi|mv|rename-item|ren|rni)$/;
const PS_CONTENT = /^(set-content|sc|add-content|ac)$/;
const PS_SWITCH = /^-(force|recurse|r|rf|fr|f|nonewline|append|passthru|confirm|whatif|noclobber|verbose|asbytestream|notypeinformation)$/i;

/** The paths a PowerShell command writes to. */
export function psWriteTargets(source) {
  const targets = [];
  const commands = psCommands(source);
  commands.forEach((cmd, index) => {
    targets.push(...cmd.redirects);
    const { name, args } = cmd;
    const named = { path: [], dest: [], name: [] };
    const plain = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i].text;
      if (args[i].quoted || !a.startsWith('-')) { plain.push(a); continue; }
      const m = a.match(/^(-\w+)(?::(.*))?$/);
      if (!m || PS_SWITCH.test(m[1])) continue;
      const p = m[1].slice(1).toLowerCase();
      const value = m[2] || args[++i]?.text;
      if (value === undefined) continue;
      if ('path'.startsWith(p) || 'literalpath'.startsWith(p) || 'filepath'.startsWith(p) || p === 'lp' || p === 'pspath') {
        named.path.push(value);
        while (args[i + 1] && !args[i + 1].text.startsWith('-') && PS_TREE.test(name)) named.path.push(args[++i].text);
      } else if ('destination'.startsWith(p)) named.dest.push(value);
      else if (p === 'name' || p === 'newname') named.name.push(value);
    }
    if (name === 'git') {
      args.forEach((a, i) => {
        const m = a.text.match(/^--output(?:=(.+))?$/);
        if (m && (m[1] || args[i + 1])) targets.push(m[1] || args[i + 1].text);
      });
    }
    if (name === 'git' && /^(checkout|restore|clean|rm|mv)$/.test(plain[0] || '')) targets.push(...plain.slice(1));
    else if (name === 'sed' && args.some((a) => /^-\S*i/i.test(a.text))) targets.push(...plain.slice(1));
    else if (PS_COPY.test(name)) {
      const dest = named.dest[0] || (plain.length + named.path.length > 1 ? plain[plain.length - 1] : undefined);
      if (dest) {
        targets.push(dest);
        // copying into a folder writes a file of the same name inside it
        const into = path.resolve(root, psPath(dest));
        if (/[\\/]$/.test(dest) || (fs.existsSync(into) && fs.statSync(into).isDirectory())) {
          for (const from of [...named.path, ...plain].filter((f) => f !== dest)) targets.push(`${dest}/${psPath(from).split('/').pop()}`);
        }
      }
    } else if (PS_WRITE.test(name)) {
      // Set-Content <path> <value>: only the first bare word is a path, the value is data
      let found = [...named.path, ...named.dest, ...(PS_CONTENT.test(name) ? (named.path.length ? [] : plain.slice(0, 1)) : plain)];
      for (const n of named.name) found.push(...(found.length ? found.map((f) => `${f}/${n}`) : [n]));
      // Get-Item <path> | Remove-Item: the path is in the command before the pipe
      if (cmd.piped && PS_TREE.test(name) && index > 0) found.push(...commands[index - 1].args.map((a) => a.text).filter((a) => !a.startsWith('-')));
      targets.push(...found);
      // removing or moving a folder changes what is inside it
      if (PS_TREE.test(name)) targets.push(...found.map((f) => `${f.replace(/[\\/]+$/, '')}/_`));
    }
  });
  // [IO.File]::WriteAllText('path', ...) and its siblings
  for (const m of String(source).matchAll(/\[(?:System\.)?IO\.(?:File|Directory)\]::(Write\w*|Append\w*|Create\w*|Delete|Move|Copy|Replace|OpenWrite)\s*\(\s*['"]([^'"]+)['"](?:\s*,\s*['"]([^'"]+)['"])?/gi)) {
    const verb = m[1].toLowerCase();
    if (verb !== 'copy') targets.push(m[2]);
    if (m[3] && /^(copy|move|replace)$/.test(verb)) targets.push(m[3]);
  }
  return targets.map(psPath).filter((t) => t && !/^(\$null|nul)$/i.test(t));
}

/** Does this PowerShell line run scripts/gate.mjs? */
export function psRunsGate(source) {
  const gate = (text) => /(^|[\\/])gate\.mjs$/i.test(text);
  return psCommands(source).some(({ name, words, args }) => {
    if (!words.length) return false;
    if (gate(words[0].text)) return true;
    if (name === 'node') {
      const script = args.find((a) => !a.text.startsWith('-'));
      return Boolean(script && gate(script.text));
    }
    return name === 'npm' && args.some((a) => /^sdlc:gate$/i.test(a.text)) && args.some((a) => /^run(-script)?$/i.test(a.text));
  });
}

/** The same commands written the way the Bash checks read them, one per line. */
export function psAsShell(source) {
  return psCommands(source).filter((c) => c.words.length).map(({ name, args }) =>
    [name, ...args.map((a) => (/\s/.test(a.text) || a.text === '' ? `"${a.text.replace(/["\\\n]/g, ' ')}"` : psPath(a.text)))].join(' ')).join('\n');
}
