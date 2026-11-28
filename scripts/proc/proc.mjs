// Start and stop a command in its own process group. start.mjs and stop.mjs are the CLI around these; the gate imports them.
// macOS and Linux only.
import { spawn, execFileSync } from 'node:child_process';
import { openSync, closeSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { MARKER } from './marker.mjs';

const needPosix = () => { if (process.platform === 'win32') throw new Error('macOS and Linux only (process groups)'); };

/** Starts `command` detached in its own process group, output appended to `log`. Resolves to the group id (= child pid). */
export async function startProc({ command, log, cwd = process.cwd(), env = {} }) {
  needPosix();
  if (!log) throw new Error('--log <file> is required');
  if (!String(command ?? '').trim()) throw new Error('a command is required after --');
  mkdirSync(dirname(log), { recursive: true });
  const out = openSync(log, 'a');
  try {
    // The shell leads the group and stays alive (`exit $?` stops it exec-ing the command), and its $0,
    // MARKER, shows in `ps`, so stopProc can check that a group is one this module started.
    const child = spawn('sh', ['-c', `${command}\nexit $?`, MARKER], { cwd, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', out, out] });
    await new Promise((resolve, reject) => { child.once('error', reject); child.once('spawn', resolve); });
    child.unref();
    return child.pid;
  } finally { closeSync(out); }
}

/** True when no process of group `id` is left. */
export const gone = (id) => { try { process.kill(-id, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
const signal = (id, s) => { try { process.kill(-id, s); } catch (e) { if (e.code === 'ESRCH') return; if (e.code === 'EPERM') throw new Error(`group ${id} is not ours`); throw e; } };
const wait = async (id, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (gone(id)) return true; await new Promise((r) => setTimeout(r, 50)); } return gone(id); };

// A pid can't be reused while its group still has members, so a group whose leader is gone is still ours.
// A live leader must carry the marker, or the id now belongs to something else.
const leaderArgs = (id) => {
  try { return execFileSync('ps', ['-o', 'args=', '-p', String(id)], { encoding: 'utf8' }).trim(); } catch { return null; }
};

/** SIGTERM the group, wait, then SIGKILL. Returns when it is gone (also when it already was); throws for a group that is not ours. */
export async function stopProc(id, { timeoutMs = 5000 } = {}) {
  needPosix();
  if (!Number.isInteger(id) || id <= 1) throw new Error(`refusing id ${id}`); // 0 and 1 would signal our own group or everything
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) throw new Error('--timeout-ms must be a number');
  if (gone(id)) return;
  const leader = leaderArgs(id);
  if (leader && !leader.endsWith(` ${MARKER}`)) throw new Error(`group ${id} was not started by start.mjs; not stopping it`);
  signal(id, 'SIGTERM');
  if (!(await wait(id, timeoutMs))) { signal(id, 'SIGKILL'); if (!(await wait(id, 2000))) throw new Error(`group ${id} still running`); }
}
