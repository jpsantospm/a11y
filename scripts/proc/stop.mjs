#!/usr/bin/env node
// Stop a process group started by start.mjs: SIGTERM, wait, then SIGKILL.
// Usage: stop.mjs <id> [--timeout-ms 5000]. Exit 0 if the group is already gone. macOS and Linux only.
import { execFileSync } from 'node:child_process';
import { MARKER } from './marker.mjs';
const argv = process.argv.slice(2);
const fail = (m) => { console.error(`stop: ${m}`); process.exit(2); };
if (process.platform === 'win32') fail('macOS and Linux only (process groups)');
let id, timeout = 5000;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--timeout-ms') timeout = Number(argv[++i]);
  else if (id === undefined) id = argv[i];
  else fail(`unexpected argument ${argv[i]}`);
}
if (!/^\d+$/.test(id ?? '')) fail('a numeric group id is required');
id = Number(id);
// 0 and 1 would signal our own group or everything; never allow them.
if (id <= 1) fail(`refusing id ${id}`);
if (!Number.isFinite(timeout) || timeout < 0) fail('--timeout-ms must be a number');

const gone = () => { try { process.kill(-id, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
const signal = (s) => { try { process.kill(-id, s); } catch (e) { if (e.code === 'ESRCH') return; if (e.code === 'EPERM') fail(`group ${id} is not ours`); throw e; } };
const wait = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (gone()) return true; await new Promise((r) => setTimeout(r, 50)); } return gone(); };

// A pid can't be reused while its group still has members, so a group whose leader is gone is still ours.
// A live leader must carry start.mjs's marker, or the id now belongs to something else.
const leaderArgs = () => {
  try { return execFileSync('ps', ['-o', 'args=', '-p', String(id)], { encoding: 'utf8' }).trim(); } catch { return null; }
};

if (gone()) process.exit(0);
const leader = leaderArgs();
if (leader && !leader.endsWith(` ${MARKER}`)) fail(`group ${id} was not started by start.mjs; not stopping it`);
signal('SIGTERM');
if (!(await wait(timeout))) { signal('SIGKILL'); if (!(await wait(2000))) fail(`group ${id} still running`); }
process.exit(0);
