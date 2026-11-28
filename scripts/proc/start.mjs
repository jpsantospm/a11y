#!/usr/bin/env node
// Start a command in its own process group, detached, output appended to a log.
// Usage: start.mjs --log <file> [--cwd <dir>] [--env K=V ...] -- '<command>' (one quoted argument)
// Prints the group id (= child pid) and exits 0. Stop it with stop.mjs <id>. macOS and Linux only.
import { spawn } from 'node:child_process';
import { openSync, closeSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { MARKER } from './marker.mjs';

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
const opts = sep < 0 ? argv : argv.slice(0, sep);
const rest = sep < 0 ? [] : argv.slice(sep + 1);
const fail = (m) => { console.error(`start: ${m}`); process.exit(2); };
if (process.platform === 'win32') fail('macOS and Linux only (process groups)');
if (rest.length > 1) fail('pass the command as one quoted argument after --');
const command = rest[0] ?? '';
const value = (i) => { const v = opts[i]; if (v === undefined || v.startsWith('--')) fail(`${opts[i - 1]} needs a value`); return v; };

let log, cwd = process.cwd();
const env = { ...process.env };
for (let i = 0; i < opts.length; i++) {
  const a = opts[i];
  if (a === '--log') log = value(++i);
  else if (a === '--cwd') cwd = value(++i);
  else if (a === '--env') {
    const kv = value(++i);
    const eq = kv.indexOf('=');
    if (eq < 1) fail(`--env needs K=V, got "${kv}"`);
    env[kv.slice(0, eq)] = kv.slice(eq + 1);
  } else fail(`unknown option ${a}`);
}
if (!log) fail('--log <file> is required');
if (!command.trim()) fail('a command is required after --');

mkdirSync(dirname(log), { recursive: true });
const out = openSync(log, 'a');
// The shell leads the group and stays alive (`exit $?` stops it exec-ing the command), and its $0,
// MARKER, shows in `ps`, so stop.mjs can check that a group is one this script started.
const child = spawn('sh', ['-c', `${command}\nexit $?`, MARKER], { cwd, env, detached: true, stdio: ['ignore', out, out] });
child.on('error', (e) => fail(e.message));
if (!child.pid) fail('could not spawn');
child.unref();
closeSync(out);
console.log(child.pid);
