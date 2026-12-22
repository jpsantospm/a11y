// `a11y env-names`: which `.env*` files in the app's folder set the variables the mock backend overrides. Prints names only: never a value, never any other line, so the agent need not open those files (they may hold secrets).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runIfMain } from './cli.mjs';
import { loadConfig } from './config.mjs';

const USAGE = 'Usage: a11y env-names [--config <path>] [--dir <app folder>] [--names A,B] [--json]';
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KEY = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*[=:](.*)$/;
const EXAMPLES = new Set(['.env.example', '.env.sample']);

/** The names a dotenv-style file sets, lines of a quoted multi-line value and comments skipped. Only names, never values: the text of a value is looked at just for its quote. */
export function keysOf(text) {
  const keys = new Set();
  let open = null; // the quote of a multi-line value still open
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (open) { if (line.includes(open)) open = null; continue; }
    if (/^\s*#/.test(line)) continue;
    const m = KEY.exec(line);
    if (!m) continue;
    keys.add(m[1]);
    const value = m[2].trimStart();
    if (/^["'`]/.test(value) && !value.slice(1).includes(value[0])) open = value[0];
  }
  return keys;
}

/** For each `.env*` file directly in `dir`: which of `names` it sets. @returns {{ file: string, example: boolean, names: string[] }[]} */
export function envNames(dir, names) {
  return readdirSync(dir).filter((f) => f.startsWith('.env') && statSync(join(dir, f)).isFile()).sort().map((file) => {
    const keys = keysOf(readFileSync(join(dir, file), 'utf8'));
    return { file, example: EXAMPLES.has(file), names: names.filter((n) => keys.has(n)) };
  });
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
  let dir = values.dir ? resolve(values.dir) : null;
  if (values.names !== undefined) {
    names = values.names.split(',').map((n) => n.trim()).filter(Boolean);
    const bad = names.find((n) => !NAME.test(n));
    if (bad !== undefined || !names.length) { console.error(`a11y env-names: --names takes variable names (letters, digits, _) separated by commas\n${USAGE}`); return 2; }
  }
  if (values.names === undefined || (!dir && values.config !== undefined)) {
    const path = resolve(values.config ?? 'a11y.config.json');
    let config;
    try { config = loadConfig(path); } catch (e) { console.error(e.message); return 1; }
    if (values.names === undefined) names = Object.keys(config.stack?.mockBackend?.env ?? {});
    dir ??= dirname(path);
  }
  dir ??= process.cwd();
  if (!names.length) { console.error(`a11y env-names: no names: the config has no stack.mockBackend.env; pass --names\n${USAGE}`); return 2; }
  let files;
  try { files = envNames(dir, names); } catch { console.error(`a11y env-names: cannot read the folder ${dir}`); return 1; }
  if (values.json) { console.log(JSON.stringify({ names, files }, null, 2)); return 0; }
  const set = files.filter((f) => f.names.length);
  if (!set.length) { console.log(`No .env file sets ${names.join(', ')}.`); return 0; }
  for (const f of set) console.log(`${f.file}${f.example ? ' (example, not loaded by the app)' : ''}: ${f.names.join(', ')}`);
  return 0;
}

runIfMain(import.meta.url, main, { failCode: 1, prefix: 'a11y env-names: ' });
