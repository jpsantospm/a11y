#!/usr/bin/env node
// Validates a11y.config.json: validate [path] | validate --config <path>. The rules live in validate-config.mjs, the loader in ../config.mjs.
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config.mjs';
import { configWarnings } from './validate-config.mjs';
import { runIfMain } from '../cli.mjs';

export function main(argv = process.argv.slice(2)) {
  const USAGE = 'Usage: a11y validate [path] | --config <path>';
  let parsed;
  try { parsed = parseArgs({ args: argv, options: { config: { type: 'string' } }, allowPositionals: true }); }
  catch (e) {
    const msg = e.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? `unknown option: ${e.message.match(/'([^']+)'/)?.[1] ?? e.message}`
      : e.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE' ? '--config needs a path' : e.message.split('.')[0];
    console.error(`a11y validate: ${msg}\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.config === '') { console.error(`a11y validate: --config needs a path\n${USAGE}`); return 2; }
  if (positionals.length > 1) { console.error(`a11y validate: give one path\n${USAGE}`); return 2; }
  if (positionals.length && values.config !== undefined) { console.error(`a11y validate: give either a path or --config, not both\n${USAGE}`); return 2; }
  const path = resolve(values.config ?? positionals[0] ?? 'a11y.config.json');
  let config;
  try { config = loadConfig(path); } catch (e) { console.error(e.message); return 1; }
  for (const w of configWarnings(config)) console.error(`warning: ${w}`);
  console.log(`${path} is valid.`);
  return 0;
}

runIfMain(import.meta.url, main, { prefix: 'a11y validate: ' });
