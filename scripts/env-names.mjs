// `a11y env-names`: which `.env*` files in the app's folder set the variables the mock backend overrides. Prints names only: never a value, never any other line, so the agent need not open those files (they may hold secrets).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runIfMain } from './cli.mjs';
import { loadConfig } from './config.mjs';

const USAGE = 'Usage: a11y env-names [--config <path>] [--dir <app folder>] [--names A,B] [--json]';
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// dotenv: `=` may have spaces around it; `:` needs whitespace after it.
const KEY = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)(?:\s*=|:\s)(.*)$/;
// The last dot part of a template's name (`.env.local.example`): no framework loads it.
const TEMPLATES = new Set(['example', 'sample', 'template']);

/** Whether `text` holds the quote `q` not escaped by a backslash (dotenv lets `\\"` sit inside a value). */
const closes = (text, q) => { for (let i = 0; i < text.length; i++) { if (text[i] === '\\') i++; else if (text[i] === q) return true; } return false; };

/** The names a dotenv-style file sets, lines of a quoted multi-line value and comments skipped. Only names, never values: the text of a value is looked at just for its quote. */
export function keysOf(text) {
  const keys = new Set();
  let open = null; // the quote of a multi-line value still open
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (open) { if (closes(line, open)) open = null; continue; }
    if (/^\s*#/.test(line)) continue;
    const m = KEY.exec(line);
    if (!m) continue;
    keys.add(m[1]);
    const value = m[2].trimStart();
    if (/^["'`]/.test(value) && !closes(value.slice(1), value[0])) open = value[0];
  }
  return keys;
}

/** For each `.env*` entry directly in `dir`: which of `names` it sets. An entry that cannot be read (a dangling link, no permission) is `unreadable` and the scan goes on. @returns {{ file: string, example: boolean, names: string[], unreadable?: true }[]} */
export function envNames(dir, names) {
  const out = [];
  for (const file of readdirSync(dir).filter((f) => f.startsWith('.env')).sort()) {
    const example = TEMPLATES.has(file.slice(file.lastIndexOf('.') + 1));
    try {
      if (!statSync(join(dir, file)).isFile()) continue;
      const keys = keysOf(readFileSync(join(dir, file), 'utf8'));
      out.push({ file, example, names: names.filter((n) => keys.has(n)) });
    } catch { out.push({ file, example, names: [], unreadable: true }); }
  }
  return out;
}

/** Warnings for the stack start (`walk --stack`, the gate): one line per file that sets a name of `stack.mockBackend.env`, then the lines of `startEnvWarnings` (names of `stack.app.env` and of the mock env); names only, never a value. Example files are not loaded by the app and are skipped; an entry that cannot be read gets its own line. The files are not scanned for `stack.app.env` names, and not at all without a mock env. @returns {string[]} */
export function stackEnvWarnings(config, dir = process.cwd()) {
  const names = Object.keys(config.stack?.mockBackend?.env ?? {});
  const start = startEnvWarnings(config, dir);
  if (!names.length) return start;
  let files;
  try { files = envNames(dir, names); } catch { return ['could not look for .env files in the app folder', ...start]; }
  return [...files.filter((f) => !f.example).flatMap((f) => (f.unreadable ? [`could not read ${f.file}`]
    : f.names.length ? [`${f.file} sets ${f.names.join(', ')}, also in stack.mockBackend.env: check that the app talks to the mock`] : [])),
  ...start];
}

// A comment (a `#` that starts a word), a separator, or one shell word: quoted runs and escapes stay inside it, so nothing quoted is read as a command of its own.
const TOKEN = /(?:\\\r?\n)*#[^\n]*|&&|\|\||[;&|\n]|(?:\\(?:\r\n|[\s\S])|[^\s;&|"'\\]|"(?:\\[\s\S]|[^"\\])*"|'[^']*')+/g;
const COMMENT = /^(?:\\\r?\n)*#/;
// A source's argument up to its first unquoted redirect: what follows is not a path and may hold values.
const PATH_PART = /^(?:\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'[^']*'|[^<>"'\\])*/;
const SEPARATOR = /^(?:&&|\|\||[;&|\n])$/;
const WORD = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/;
const QUOTED_WORD = /^(["'])([A-Za-z_][A-Za-z0-9_]*=)([\s\S]*)\1$/;
const SETTER = /^(?:export|env|cross-env|cross-env-shell)$/;

/** The command line's simple commands in order: their words as written, and the separator before each. */
function commandsOf(line) {
  const commands = [{ sep: '', words: /** @type {string[]} */ ([]) }];
  for (const [token] of line.matchAll(TOKEN)) {
    if (COMMENT.test(token)) continue;
    if (SEPARATOR.test(token)) { commands.push({ sep: token, words: [] }); continue; }
    const word = token.replace(/\\\r?\n/g, ''); // line continuations; not before the split, a comment does not continue
    if (word) commands[commands.length - 1].words.push(word);
  }
  return commands;
}

/** A word as the command receives it, quotes and escapes removed; nothing is expanded. */
const unquote = (word) => word.replace(/\\([\s\S])|"((?:\\[\s\S]|[^"\\])*)"|'([^']*)'/g, (_, escaped, double, single) => escaped ?? single ?? double.replace(/\\([$`"\\])/g, '$1'));

/** The `[name, value as written]` pairs a command sets. A wholly quoted `"NAME=…"` counts after `export`, `env` or `cross-env` only: after `echo` it is just text. */
function assignmentsOf(words) {
  const setter = words.findIndex((w) => SETTER.test(w));
  return words.flatMap((word, i) => {
    const q = setter >= 0 && i > setter ? QUOTED_WORD.exec(word) : null;
    const m = WORD.exec(q ? `${q[2]}${q[1]}${q[3]}${q[1]}` : word);
    return m ? [[m[1], m[2]]] : [];
  });
}

/** Warnings for `stack.app.start` itself: it runs after the kit set the app's env, so a name it sets (a word `NAME=…`, as in `NAME=x cmd`, `export`, `env`, `cross-env`) or a file it sources (`. <path>`, `source <path>`, at the start or after `&&`, `||`, `;`, `&` or a newline) can override the config. The command is read as shell words cut at those separators and `|`, quoted text kept together, so nothing inside a quoted string is followed, and comments are ignored; a wholly quoted `"NAME=…"` counts after `export`, `env` or `cross-env`. A name in both `stack.app.env` and `stack.mockBackend.env` is a mock name (the mock wins the merge). A word whose unquoted value is the config's own value for that name (compared on the command text only), or that is `$NAME` / `${NAME}` bare or in double quotes, is not a change and is skipped. One line per source of names and per origin (mock env, app env), names only, never a value; a sourced file's values are never compared. A sourced file is read even if it is an example (sourcing loads it); one that is not a readable regular file gets a line. Not followed: nested sources, a source after `|` (a subshell), any source after a `cd` or `pushd` part (the path would be relative to another folder), a path with `$`, `~` or a backtick, commands in parentheses, process substitution. `names` defaults to those of `stack.app.env` and `stack.mockBackend.env`; one in neither is reported as a mock name. @returns {string[]} */
export function startEnvWarnings(config, dir = process.cwd(), names = Object.keys({ ...config.stack?.app?.env, ...config.stack?.mockBackend?.env })) {
  const start = config.stack?.app?.start;
  if (!names.length || typeof start !== 'string') return [];
  const appEnv = config.stack?.app?.env ?? {};
  const mockEnv = config.stack?.mockBackend?.env ?? {};
  const env = { ...appEnv, ...mockEnv };
  const fromApp = (n) => Object.hasOwn(appEnv, n) && !Object.hasOwn(mockEnv, n);
  const lines = (who, hit) => [
    { own: hit.filter((n) => !fromApp(n)), origin: 'stack.mockBackend.env', whose: "the mock's" },
    { own: hit.filter(fromApp), origin: 'stack.app.env', whose: "stack.app.env's" },
  ].filter(({ own }) => own.length).map(({ own, origin, whose }) => { const many = own.length > 1; return `${who} ${own.join(', ')} after the kit sets ${many ? 'them' : 'it'} from ${origin}: check that ${many ? 'they are' : 'it is'} ${whose} ${many ? 'values' : 'value'}`; });
  const commands = commandsOf(start);
  const assigned = commands.flatMap(({ words }) => assignmentsOf(words));
  // `'$NAME'` is literal text, so only the bare and double-quoted references keep the value.
  const keeps = (n, value) => [`$${n}`, `\${${n}}`, `"$${n}"`, `"\${${n}}"`].includes(value) || unquote(value) === env[n];
  const out = [];
  const own = names.filter((n) => assigned.some(([name, value]) => name === n && !keeps(n, value)));
  out.push(...lines('stack.app.start sets', own));
  const seen = new Set();
  let moved = false;
  for (const { sep, words: [command, argument] } of commands) {
    if ((command === 'cd' || command === 'pushd') && argument !== undefined) moved = true;
    if (moved || sep === '|' || (command !== '.' && command !== 'source') || argument === undefined) continue;
    const path = unquote(/** @type {RegExpExecArray} */ (PATH_PART.exec(argument))[0]);
    if (!path) continue; // `<(…)`, `>(…)`, `<<<…`
    const full = resolve(dir, path);
    if (/[$~`]/.test(path) || seen.has(full)) continue;
    seen.add(full);
    let keys;
    try {
      if (!statSync(full).isFile()) throw new Error('not a file');
      keys = keysOf(readFileSync(full, 'utf8'));
    } catch { out.push(`stack.app.start sources ${path}, which could not be read`); continue; }
    const hit = names.filter((n) => keys.has(n));
    out.push(...lines(`stack.app.start sources ${path}, which sets`, hit));
  }
  return out;
}

export function main(argv = process.argv.slice(2)) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { config: { type: 'string' }, dir: { type: 'string' }, names: { type: 'string' }, json: { type: 'boolean', default: false } } }));
  } catch (e) {
    console.error(`a11y env-names: ${e.message.split('.')[0]}\n${USAGE}`);
    return 2;
  }
  /** @type {string[]} */ let names = [];
  let config;
  let dir = values.dir ? resolve(values.dir) : null;
  if (values.names !== undefined) {
    names = values.names.split(',').map((n) => n.trim()).filter(Boolean);
    const bad = names.find((n) => !NAME.test(n));
    if (bad !== undefined || !names.length) { console.error(`a11y env-names: --names takes variable names (letters, digits, _) separated by commas\n${USAGE}`); return 2; }
  }
  if (values.names === undefined || values.config !== undefined) {
    const path = resolve(values.config ?? join(dir ?? '.', 'a11y.config.json'));
    try { config = loadConfig(path); } catch (e) { console.error(e.message); return 1; }
    if (values.names === undefined) names = Object.keys(config.stack?.mockBackend?.env ?? {});
    dir ??= dirname(path);
  }
  dir ??= process.cwd();
  if (!names.length) { console.error(`a11y env-names: no names: the config has no stack.mockBackend.env; pass --names\n${USAGE}`); return 2; }
  let files;
  try { files = envNames(dir, names); } catch { console.error(`a11y env-names: cannot read the folder ${dir}`); return 1; }
  const start = config ? startEnvWarnings(config, dir, names) : [];
  if (values.json) { console.log(JSON.stringify({ names, files, ...(start.length && { start }) }, null, 2)); return 0; }
  const listed = files.filter((f) => f.names.length || f.unreadable);
  if (!files.some((f) => f.names.length)) console.log(`No .env file sets ${names.join(', ')}.`);
  for (const f of listed) console.log(`${f.file}${f.example ? ' (example, not loaded by the app)' : ''}: ${f.unreadable ? 'unreadable' : f.names.join(', ')}`);
  for (const line of start) console.log(line);
  return 0;
}

runIfMain(import.meta.url, main, { failCode: 1, prefix: 'a11y env-names: ' });
