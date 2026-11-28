#!/usr/bin/env node
// Start a command in its own process group, detached, output appended to a log.
// Usage: start.mjs --log <file> [--cwd <dir>] [--env K=V ...] -- <command string>
// Prints the group id (= child pid) and exits 0. Stop it with stop.mjs <id>.
import { spawn } from 'node:child_process';
import { openSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
const opts = sep < 0 ? argv : argv.slice(0, sep);
const command = sep < 0 ? '' : argv.slice(sep + 1).join(' ');
const fail = (m) => { console.error(`start: ${m}`); process.exit(2); };

let log, cwd = process.cwd();
const env = { ...process.env };
for (let i = 0; i < opts.length; i++) {
  const a = opts[i];
  if (a === '--log') log = opts[++i];
  else if (a === '--cwd') cwd = opts[++i];
  else if (a === '--env') {
    const kv = opts[++i] ?? '';
    const eq = kv.indexOf('=');
    if (eq < 1) fail(`--env needs K=V, got "${kv}"`);
    env[kv.slice(0, eq)] = kv.slice(eq + 1);
  } else fail(`unknown option ${a}`);
}
if (!log) fail('--log <file> is required');
if (!command.trim()) fail('a command is required after --');

mkdirSync(dirname(log), { recursive: true });
const out = openSync(log, 'a');
const child = spawn('sh', ['-c', command], { cwd, env, detached: true, stdio: ['ignore', out, out] });
child.on('error', (e) => fail(e.message));
if (!child.pid) fail('could not spawn');
child.unref();
console.log(child.pid);
