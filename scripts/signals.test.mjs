import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HANDLED_SIGNALS, signalExitCode, withSignalScope } from './signals.mjs';

const listeners = () => HANDLED_SIGNALS.map((s) => process.listenerCount(s));
const exited = () => { let r; const p = new Promise((res) => { r = res; }); return { exit: r, p }; };

test('a signal runs the cleanup once, then exits with 128 + n; repeats are ignored', async () => {
  const { exit, p } = exited();
  const before = listeners();
  const calls = [];
  let release;
  const cleanup = (sig) => { calls.push(sig); return new Promise((r) => { release = r; }); };
  const scope = Promise.race([withSignalScope(() => new Promise(() => {}), { cleanup, exit }), p]);
  process.emit('SIGTERM'); process.emit('SIGINT'); process.emit('SIGTERM');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ['SIGTERM']);
  release();
  assert.equal(await p, 143);
  await scope;
  assert.deepEqual(listeners(), before);
});

for (const sig of HANDLED_SIGNALS) {
  test(`${sig} exits with 128 + its number`, async () => {
    const { exit, p } = exited();
    withSignalScope(() => new Promise(() => {}), { cleanup: () => {}, exit });
    process.emit(sig);
    assert.equal(await p, signalExitCode(sig));
  });
}

test('handlers are removed when fn settles, on success and on a throw', async () => {
  const before = listeners();
  assert.equal(await withSignalScope(async () => { assert.deepEqual(listeners(), before.map((n) => n + 1)); return 7; }, { cleanup: () => {} }), 7);
  assert.deepEqual(listeners(), before);
  await assert.rejects(withSignalScope(async () => { throw new Error('boom'); }, { cleanup: () => {} }), /boom/);
  assert.deepEqual(listeners(), before);
});

test('isStopping flips on the first signal', async () => {
  const { exit, p } = exited();
  let seen;
  await withSignalScope(async ({ isStopping }) => {
    assert.equal(isStopping(), false);
    process.emit('SIGHUP');
    seen = isStopping();
  }, { cleanup: () => {}, exit });
  assert.equal(seen, true);
  assert.equal(await p, 129);
});

test('a cleanup that throws or rejects still exits', async () => {
  for (const cleanup of [() => { throw new Error('x'); }, async () => { throw new Error('y'); }]) {
    const { exit, p } = exited();
    withSignalScope(() => new Promise(() => {}), { cleanup, exit });
    process.emit('SIGINT');
    assert.equal(await p, 130);
  }
});
