import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const run = (script, args) => spawnSync(process.execPath, [join(here, script), ...args], { encoding: 'utf8' });
const alive = (id) => { try { process.kill(-id, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('start prints a group id, writes the log, stop removes the whole tree', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'a11y-proc-')), 'app.log');
  const r = run('start.mjs', ['--log', log, '--env', 'GREETING=hi', '--', 'echo $GREETING; sleep 30 & sleep 30']);
  assert.equal(r.status, 0, r.stderr);
  const id = Number(r.stdout.trim());
  assert.ok(Number.isInteger(id) && id > 1);
  assert.ok(alive(id));
  await sleep(300);
  assert.match(readFileSync(log, 'utf8'), /hi/);
  const s = run('stop.mjs', [String(id), '--timeout-ms', '3000']);
  assert.equal(s.status, 0, s.stderr);
  assert.equal(alive(id), false);
});

test('stop escalates to SIGKILL when SIGTERM is ignored', () => {
  const log = join(mkdtempSync(join(tmpdir(), 'a11y-proc-')), 'app.log');
  const r = run('start.mjs', ['--log', log, '--', "trap '' TERM; while true; do sleep 1; done"]);
  const id = Number(r.stdout.trim());
  const s = run('stop.mjs', [String(id), '--timeout-ms', '500']);
  assert.equal(s.status, 0, s.stderr);
  assert.equal(alive(id), false);
});

test('stop on a gone group exits 0; bad ids are refused', () => {
  assert.equal(run('stop.mjs', ['99999999']).status, 0);
  assert.notEqual(run('stop.mjs', ['1']).status, 0);
  assert.notEqual(run('stop.mjs', ['abc']).status, 0);
  assert.notEqual(run('start.mjs', ['--', 'true']).status, 0);
});

test('stop refuses a live group that start.mjs did not create', async () => {
  const { spawn } = await import('node:child_process');
  const other = spawn('sh', ['-c', 'sleep 30'], { detached: true, stdio: 'ignore' });
  other.unref();
  try {
    const s = run('stop.mjs', [String(other.pid), '--timeout-ms', '500']);
    assert.notEqual(s.status, 0);
    assert.match(s.stderr, /not started by start\.mjs/);
    assert.ok(alive(other.pid));
  } finally { process.kill(-other.pid, 'SIGKILL'); }
});

test('start refuses an option with no value and more than one command argument', () => {
  const log = join(mkdtempSync(join(tmpdir(), 'a11y-proc-')), 'app.log');
  assert.notEqual(run('start.mjs', ['--log', log, '--cwd']).status, 0);
  assert.notEqual(run('start.mjs', ['--log', log, '--', 'echo', 'hi']).status, 0);
});
