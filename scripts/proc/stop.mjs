#!/usr/bin/env node
// Stop a process group started by start.mjs: SIGTERM, wait, then SIGKILL.
// Usage: stop.mjs <id> [--timeout-ms 5000]. Exit 0 if the group is already gone. macOS and Linux only.
import { stopProc } from './proc.mjs';
import { runIfMain } from '../cli.mjs';

export async function main(argv = process.argv.slice(2)) {
  const fail = (m) => { console.error(`a11y stop: ${m}`); return 2; };
  let id, timeout = 5000;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--timeout-ms') timeout = Number(argv[++i]);
    else if (id === undefined) id = argv[i];
    else return fail(`unexpected argument ${argv[i]}`);
  }
  if (!/^\d+$/.test(id ?? '')) return fail('a numeric group id is required');
  try { await stopProc(Number(id), { timeoutMs: timeout }); } catch (e) { return fail(e.message); }
  return 0;
}

runIfMain(import.meta.url, main, { failCode: 2, prefix: 'a11y stop: ' });
