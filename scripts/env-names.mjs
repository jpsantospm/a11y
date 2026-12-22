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
const EXAMPLES = new Set(['.env.example', '.env.sample']);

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
    const example = EXAMPLES.has(file);
    try {
      if (!statSync(join(dir, file)).isFile()) continue;
      const keys = keysOf(readFileSync(join(dir, file), 'utf8'));
      out.push({ file, example, names: names.filter((n) => keys.has(n)) });
    } catch { out.push({ file, example, names: [], unreadable: true }); }
  }
  return out;
}

/** Warnings for the stack start (`walk --stack`, the gate): one line per file that sets a name of `stack.mockBackend.env`, names only, never a value. Example files are not loaded by the app and are skipped; an entry that cannot be read gets its own line. Nothing when the config has no mock env. @returns {string[]} */
export function mockEnvWarnings(config, dir = process.cwd()) {
  const names = Object.keys(config.stack?.mockBackend?.env ?? {});
  if (!names.length) return [];
  const start = startEnvWarnings(config, dir);
  let files;
  try { files = envNames(dir, names); } catch { return ['could not look for .env files in the app folder', ...start]; }
  return [...files.filter((f) => !f.example).flatMap((f) => (f.unreadable ? [`could not read ${f.file}`]
    : f.names.length ? [`${f.file} sets ${f.names.join(', ')}, also in stack.mockBackend.env: check that the app talks to the mock`] : [])),
  ...start];
}

const SOURCE = /^(?:\.|source)\s+("[^"]*"|'[^']*'|\S+)/;
const DIR_CHANGE = /^(?:cd|pushd)\s/;
const WORD = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;
const unquote = (w) => w.replace(/^(["'])(.*)\1$/, '$2');

/** Warnings for `stack.app.start` itself: it runs after the kit set the app's env, so a mock name it sets (a word `NAME=…`, as in `NAME=x cmd`, `export`, `env`, `cross-env`) or a file it sources (`. <path>`, `source <path>`, at the start or after `&&`, `||`, `;` or a newline) can override the mock. A word whose unquoted value is the mock's own value (compared on the command text only) or `$NAME` / `${NAME}` is not a change and is skipped. One line per source of names, names only, never a value; a sourced file's values are never compared. A sourced file is read even if it is an example (sourcing loads it); one that is not a readable regular file gets a line. Not followed: nested sources, a source after `|` (a subshell), any source after a `cd` or `pushd` part (the path would be relative to another folder), a path with `$`, `~` or a backtick. `names` defaults to the config's `stack.mockBackend.env`. @returns {string[]} */
export function startEnvWarnings(config, dir = process.cwd(), names = Object.keys(config.stack?.mockBackend?.env ?? {})) {
  const start = config.stack?.app?.start;
  if (!names.length || typeof start !== 'string') return [];
  const mockEnv = config.stack?.mockBackend?.env ?? {};
  const line = (who, hit) => { const many = hit.length > 1; return `${who} ${hit.join(', ')} after the kit sets ${many ? 'them' : 'it'} from stack.mockBackend.env: check that ${many ? 'they are' : 'it is'} the mock's ${many ? 'values' : 'value'}`; };
  const changes = (n) => start.split(/\s+/).some((w) => {
    const m = WORD.exec(w);
    if (m?.[1] !== n) return false;
    const value = unquote(m[2]);
    return !(value === mockEnv[n] || value === `$${n}` || value === `\${${n}}`);
  });
  const out = [];
  const own = names.filter(changes);
  if (own.length) out.push(line('stack.app.start sets', own));
  const seen = new Set();
  const parts = start.split(/(&&|\|\||;|\||\n)/); // parts at even indexes, the separator before a part at the odd index before it
  let moved = false;
  for (let i = 0; i < parts.length; i += 2) {
    const part = parts[i].trim();
    if (DIR_CHANGE.test(part)) moved = true;
    const m = moved || parts[i - 1] === '|' ? null : SOURCE.exec(part);
    if (!m) continue;
    const path = unquote(m[1]);
    const full = resolve(dir, path);
    if (/[$~`]/.test(path) || seen.has(full)) continue;
    seen.add(full);
    let keys;
    try {
      if (!statSync(full).isFile()) throw new Error('not a file');
      keys = keysOf(readFileSync(full, 'utf8'));
    } catch { out.push(`stack.app.start sources ${path}, which could not be read`); continue; }
    const hit = names.filter((n) => keys.has(n));
    if (hit.length) out.push(line(`stack.app.start sources ${path}, which sets`, hit));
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
