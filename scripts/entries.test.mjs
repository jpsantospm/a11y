import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMANDS } from '../bin/a11y.mjs';

const abs = (rel) => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const bin = abs('bin/a11y.mjs');
const scripts = Object.entries(COMMANDS).filter(([, c]) => c.script).map(([name, c]) => [name, c.script]);

const pinned = mkdtempSync(join(tmpdir(), 'a11y-entry-'));
writeFileSync(join(pinned, 'a11y.config.json'), JSON.stringify({ kit: { commit: 'a'.repeat(40) } }));

// Per command: arguments that end fast with no side effects, the exit code, and the run's visible proof (a file that is not run prints nothing and exits 0).
const RUNS = {
  walk: { args: ['--bogus'], code: 1 },
  gate: { args: ['--bogus'], code: 2 },
  cards: { args: ['--dir', '/nonexistent/run'], code: 2 },
  detect: { args: [abs('scripts/static/__fixtures__')], code: 0 },
  validate: { args: ['/nonexistent/a11y.config.json'], code: 1 },
  triage: { args: [], code: 1 },
  ci: { args: ['--bogus'], code: 1 },
  'env-names': { args: ['--bogus'], code: 2 },
  start: { args: ['--bogus'], code: 2 },
  stop: { args: [], code: 2 },
  'update-check': { args: ['--commit'], code: 0, cwd: pinned },
};

test('every script command has a run below', () => {
  assert.deepEqual(scripts.map(([n]) => n).sort(), Object.keys(RUNS).sort());
});

for (const [name, rel] of scripts) {
  test(`${name}: importing the entry runs nothing and exports main`, async () => {
    const before = process.exitCode;
    assert.equal(typeof (await import(abs(rel))).main, 'function');
    assert.equal(process.exitCode, before);
  });
  test(`${name}: through bin it runs, prints and exits ${RUNS[name].code}`, () => {
    const { args, code, cwd } = RUNS[name];
    const r = spawnSync(process.execPath, [bin, name, ...args], { encoding: 'utf8', timeout: 10000, cwd });
    assert.equal(r.status, code, r.stderr);
    assert.ok(r.stdout.length + r.stderr.length > 0, 'entry printed nothing: it did not run');
  });
}
