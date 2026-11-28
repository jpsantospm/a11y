#!/usr/bin/env node
// Stop a process group started by start.mjs: SIGTERM, wait, then SIGKILL.
// Usage: stop.mjs <id> [--timeout-ms 5000]. Exit 0 if the group is already gone.
const argv = process.argv.slice(2);
const fail = (m) => { console.error(`stop: ${m}`); process.exit(2); };
let id, timeout = 5000;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--timeout-ms') timeout = Number(argv[++i]);
  else if (id === undefined) id = argv[i];
  else fail(`unexpected argument ${argv[i]}`);
}
if (!/^\d+$/.test(id ?? '')) fail('a numeric group id is required');
id = Number(id);
// 0 and 1 would signal our own group or everything; never allow them.
if (id <= 1 || id === process.pid || id === process.ppid) fail(`refusing id ${id}`);
if (!Number.isFinite(timeout) || timeout < 0) fail('--timeout-ms must be a number');

const gone = () => { try { process.kill(-id, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
const signal = (s) => { try { process.kill(-id, s); } catch (e) { if (e.code === 'ESRCH') return; if (e.code === 'EPERM') fail(`group ${id} is not ours`); throw e; } };
const wait = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (gone()) return true; await new Promise((r) => setTimeout(r, 50)); } return gone(); };

if (gone()) process.exit(0);
signal('SIGTERM');
if (!(await wait(timeout))) { signal('SIGKILL'); if (!(await wait(2000))) fail(`group ${id} still running`); }
process.exit(0);
