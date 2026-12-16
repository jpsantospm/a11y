#!/usr/bin/env node
// Validates a11y.config.json: validate [path]. The rules live in validate-config.mjs, the loader in ../config.mjs.
import { resolve } from 'node:path';
import { loadConfig } from '../config.mjs';
import { configWarnings } from './validate-config.mjs';
import { runIfMain } from '../cli.mjs';

export function main(argv = process.argv.slice(2)) {
  const path = resolve(argv[0] ?? 'a11y.config.json');
  let config;
  try { config = loadConfig(path); } catch (e) { console.error(e.message); return 1; }
  for (const w of configWarnings(config)) console.error(`warning: ${w}`);
  console.log(`${path} is valid.`);
  return 0;
}

runIfMain(import.meta.url, main, { prefix: 'a11y validate: ' });
