import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diffLines, compareSnapshot, snapshotPath, snapshotFinding } from './snapshot.mjs';

test('diffLines shows removed and added lines with one line of context', () => {
  const d = diffLines('- navigation:\n  - link "Home"\n  - link "Docs"\n  - link "Help"\n', '- navigation:\n  - link "Home"\n  - link "Guides"\n  - link "Help"\n');
  assert.ok(d.includes('-   - link "Docs"') && d.includes('+   - link "Guides"'));
  assert.ok(!d.some((l) => l.includes('link "Help"') && l[0] !== ' '));
});

test('diffLines caps long diffs', () => {
  const d = diffLines('', Array.from({ length: 50 }, (_, i) => `l${i}`).join('\n'), 10);
  assert.equal(d.length, 11);
  assert.match(d.at(-1), /more lines/);
});

test('snapshotPath: per width only when a width is given', () => {
  assert.equal(snapshotPath('s', 'home', 'nav'), join('s', 'home', 'nav.yml'));
  assert.equal(snapshotPath('s', 'home', 'nav', 320), join('s', 'home', 'nav-320.yml'));
});

test('compareSnapshot: missing, created, same, changed, updated', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'snap-')), 'f', 'a.yml');
  assert.equal(compareSnapshot(file, '- a').status, 'missing');
  assert.equal(compareSnapshot(file, '- a', { update: true }).status, 'created');
  assert.equal(readFileSync(file, 'utf8'), '- a\n');
  assert.equal(compareSnapshot(file, '- a\n').status, 'same');
  const c = compareSnapshot(file, '- b');
  assert.equal(c.status, 'changed');
  assert.match(c.diff, /^-.*a/m);
  assert.equal(compareSnapshot(file, '- b', { update: true }).status, 'updated');
  assert.equal(compareSnapshot(file, '- b', { update: true }).status, 'same');
});

test('snapshotFinding: required, structure, WCAG 1.3.1 and 4.1.2; id depends on what was seen', () => {
  const ctx = { flow: 'home', checkpoint: 'nav', width: 1280 };
  const base = { name: 'nav', target: 'getByRole("navigation")', file: 'x.yml', status: 'changed', diff: '- a\n+ b' };
  const a = snapshotFinding(ctx, { ...base, actual: '- b' }), b = snapshotFinding(ctx, { ...base, actual: '- c' });
  assert.deepEqual([a.rule, a.source, a.severity, a.wcag], ['aria-snapshot-changed', 'structure', 'required', ['1.3.1', '4.1.2']]);
  assert.notEqual(a.id, b.id);
  assert.match(snapshotFinding(ctx, { ...base, status: 'missing', actual: '- b' }).message, /--update-snapshots/);
});
