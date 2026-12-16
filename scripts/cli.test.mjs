import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, symlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runIfMain } from './cli.mjs';

const here = fileURLToPath(import.meta.url);
const fakeProc = (args = ['a', 'b']) => {
  const err = [];
  return { argv: ['node', here, ...args], exitCode: undefined, stderr: { write: (s) => err.push(s) }, err };
};

test('runs main with the arguments after the script and sets the exit code', async () => {
  const proc = fakeProc();
  let got;
  await runIfMain(import.meta.url, (argv) => { got = argv; return 3; }, { argv1: here, proc });
  assert.deepEqual(got, ['a', 'b']);
  assert.equal(proc.exitCode, 3);
});
test('does nothing when the file is only imported', () => {
  const proc = fakeProc();
  let called = false;
  const r = runIfMain(import.meta.url, () => { called = true; }, { argv1: '/somewhere/else.mjs', proc });
  assert.equal(r, undefined);
  assert.equal(called, false);
  assert.equal(proc.exitCode, undefined);
});
test('awaits an async main; no return value means exit code 0', async () => {
  const proc = fakeProc();
  await runIfMain(import.meta.url, async () => {}, { argv1: here, proc });
  assert.equal(proc.exitCode, 0);
});
test('a thrown error prints prefix and message once and sets failCode', async () => {
  const proc = fakeProc();
  await runIfMain(import.meta.url, () => { throw new Error('boom'); }, { argv1: here, proc, prefix: 'a11y gate: ', failCode: 2 });
  assert.deepEqual(proc.err, ['a11y gate: boom\n']);
  assert.equal(proc.exitCode, 2);
});
test('a thrown non-Error or null still prints one line', async () => {
  for (const [thrown, line] of [['text', 'text'], [null, 'null'], [undefined, 'undefined']]) {
    const proc = fakeProc();
    await runIfMain(import.meta.url, () => { throw thrown; }, { argv1: here, proc, prefix: 'p: ' });
    assert.deepEqual(proc.err, [`p: ${line}\n`]);
    assert.equal(proc.exitCode, 1);
  }
});
test('a rejected promise counts as a thrown error; failCode defaults to 1', async () => {
  const proc = fakeProc();
  await runIfMain(import.meta.url, async () => { throw new Error('late'); }, { argv1: here, proc });
  assert.deepEqual(proc.err, ['late\n']);
  assert.equal(proc.exitCode, 1);
});
test('a symlink to the file counts as main', async () => {
  const link = join(realpathSync(mkdtempSync(join(tmpdir(), 'a11y-cli-'))), 'link.mjs');
  symlinkSync(here, link);
  const proc = fakeProc();
  await runIfMain(import.meta.url, () => 4, { argv1: link, proc });
  assert.equal(proc.exitCode, 4);
  // and the other way round: the module was loaded through the link
  const proc2 = fakeProc();
  await runIfMain(pathToFileURL(link).href, () => 5, { argv1: here, proc: proc2 });
  assert.equal(proc2.exitCode, 5);
});
