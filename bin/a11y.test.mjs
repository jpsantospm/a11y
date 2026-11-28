import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMANDS } from './a11y.mjs';

const bin = new URL('./a11y.mjs', import.meta.url).pathname;
const a11y = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });

test('--help lists every command', () => {
  const r = a11y('--help');
  assert.equal(r.status, 0);
  for (const name of Object.keys(COMMANDS)) assert.match(r.stdout, new RegExp(`\\b${name}\\b`));
});

test('an unknown command exits 2 and says so', () => {
  const r = a11y('nope');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown command "nope"/);
});

test('detect dispatches to detect-stack', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-bin-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>');
  const r = a11y('detect', dir);
  assert.equal(r.status, 0);
  assert.ok(JSON.parse(r.stdout).stack);
});

test('validate dispatches and passes the exit code through', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-bin-'));
  writeFileSync(join(dir, 'a11y.config.json'), '{}');
  assert.notEqual(a11y('validate', join(dir, 'a11y.config.json')).status, 0);
});

test('example prints the example config; --light the Light one', () => {
  assert.ok(JSON.parse(a11y('example').stdout).triage);
  assert.ok(JSON.parse(a11y('example', '--light').stdout).triage);
});

test('every script a command points to exists', async () => {
  const { existsSync } = await import('node:fs');
  for (const [name, c] of Object.entries(COMMANDS)) if (c.script) assert.ok(existsSync(new URL(`../${c.script}`, import.meta.url)), name);
});

test('a leading "a11y" (npx <pkg> a11y <cmd>) is ignored', () => {
  assert.equal(a11y('a11y', '--help').stdout, a11y('--help').stdout);
});

test('html-validate and install-browser resolve their bins', () => {
  const r = a11y('html-validate', '--version');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /\d+\.\d+/);
  assert.equal(a11y('install-browser', '--help').status, 0);
});

test('--help shows the canonical npx form', () => {
  assert.match(a11y('--help').stdout, /npx -y -p github:jpsantospm\/a11y#<commit> a11y <cmd>/);
});

test('a leading "a11y" argument is tolerated', () => {
  assert.ok(JSON.parse(a11y('a11y', 'example').stdout).triage);
});

test('every command has a script, a tool or a file', () => {
  for (const [n, c] of Object.entries(COMMANDS)) assert.ok(c.script || c.tool || c.file, n);
});
