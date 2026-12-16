import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { COMMANDS } from '../bin/a11y.mjs';

const scripts = Object.entries(COMMANDS).filter(([, c]) => c.script).map(([name, c]) => [name, c.script]);
const abs = (rel) => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const bin = abs('bin/a11y.mjs');

test('the nine script commands are all in the table', () => {
  assert.deepEqual(scripts.map(([n]) => n).sort(), ['ci', 'detect', 'gate', 'start', 'stop', 'triage', 'update-check', 'validate', 'walk']);
});

for (const [name, rel] of scripts) {
  test(`${name}: importing the entry runs nothing and exports main`, async () => {
    const before = process.exitCode;
    const mod = await import(abs(rel));
    assert.equal(typeof mod.main, 'function');
    assert.equal(process.exitCode, before);
  });
}

test('through bin: a usage error exits with the entry\'s code (stop 2), a clean run with 0', () => {
  assert.equal(spawnSync(process.execPath, [bin, 'stop'], { encoding: 'utf8' }).status, 2);
  const ok = spawnSync(process.execPath, [bin, 'detect', fileURLToPath(new URL('./static/__fixtures__', import.meta.url))], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  JSON.parse(ok.stdout);
});

test('through bin: a bad config exits 1 from validate with the message on stderr', () => {
  const r = spawnSync(process.execPath, [bin, 'validate', '/nonexistent/a11y.config.json'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.ok(r.stderr.length > 0);
});
