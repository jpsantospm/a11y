// Shared by the tests that start a managed stack (stack.test.mjs, progress.test.mjs): ports that other tests cannot take, and
// cleanup of whatever a test left running.
import { rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { execFileSync } from 'node:child_process';

/**
 * A `freePort()` over [from, to). The stack's config needs its URLs before anything starts, so the fixtures cannot pick their own
 * port (listen(0)) and tell the test. Close-then-reuse of a kernel-chosen port is what made these tests flaky: other test files
 * bind listen(0) servers in the same run, and the kernel hands them a port just released here. So the ports come from a range the
 * kernel never allocates (below every OS's ephemeral range, which starts at 32768 at the lowest), each file gets its own slice
 * (no two files of one run pick the same port), and each port is probed by binding it. The gap between that probe and the fixture
 * binding it remains, but only another run of the same file (a second worktree) can fall into it. A fixture that cannot bind
 * exits and the group fails with its own message.
 */
export function portPool(from, to) {
  const taken = new Set();
  return async () => {
    for (let i = 0; i < 100; i++) {
      const port = from + Math.floor(Math.random() * (to - from));
      if (taken.has(port)) continue;
      const bound = await new Promise((res) => { const s = createServer().once('error', () => res(false)).listen(port, () => s.close(() => res(true))); });
      if (bound) { taken.add(port); return port; }
    }
    throw new Error(`no free port in ${from}-${to - 1}`);
  };
}

/**
 * Kills every process whose command line points into the fixture dir (the stack's groups, a spawned gate, their children), also
 * after a failing test, then removes the dir. Only a process leading its own group gets the group kill: a spawned gate shares ours.
 */
export function reap(dir) {
  // `ps -axo pid=,pgid=,args=` is the BSD/macOS and procps form; it is not checked on busybox.
  for (const row of execFileSync('ps', ['-axo', 'pid=,pgid=,args='], { encoding: 'utf8' }).split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(row);
    if (!m || !m[3].includes(dir) || +m[1] === process.pid) continue;
    for (const target of +m[1] === +m[2] ? [-m[2], +m[1]] : [+m[1]]) try { process.kill(target, 'SIGKILL'); } catch { /* already gone */ }
  }
  rmSync(dir, { recursive: true, force: true });
}
