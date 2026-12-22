import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diffLines, compareSnapshot, snapshotPath, snapshotFinding, orphanSnapshots, snapshotFlagsRefusal, SNAPSHOT_STATUS, missingSnapshotsNote } from './snapshot.mjs';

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
  assert.equal(snapshotPath('s', 'home', 'nav'), join('s', 'home', 'nav.aria.yml'));
  assert.equal(snapshotPath('s', 'home', 'nav', 320), join('s', 'home', 'nav-320.aria.yml'));
});

test('compareSnapshot: missing, created, same, changed, updated', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'snap-')), 'f', 'a.aria.yml');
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

test('snapshotFinding: required, structure, WCAG 1.3.1 and 4.1.2; the id does not depend on what was seen', () => {
  const ctx = { flow: 'home', checkpoint: 'nav', width: 1280 };
  const base = { name: 'nav', target: 'getByRole("navigation")', file: 'x.aria.yml', status: 'changed', diff: '- a\n+ b' };
  const a = snapshotFinding(ctx, { ...base, diff: '- a\n+ b' }), b = snapshotFinding(ctx, { ...base, diff: '- a\n+ c' });
  assert.deepEqual([a.rule, a.source, a.severity, a.wcag], ['aria-snapshot-changed', 'structure', 'required', ['1.3.1', '4.1.2']]);
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, snapshotFinding({ ...ctx, checkpoint: 'nav-320' }, base).id, 'the width is in the checkpoint');
});

test('SNAPSHOT_STATUS is frozen', () => {
  assert.ok(Object.isFrozen(SNAPSHOT_STATUS));
  assert.equal(SNAPSHOT_STATUS.CHANGED, 'changed');
});

test('orphanSnapshots: aria.yml files no step of the flow produces', () => {
  const dir = mkdtempSync(join(tmpdir(), 'snap-'));
  mkdirSync(join(dir, 'home'));
  for (const f of ['nav.aria.yml', 'region-320.aria.yml', 'region-1280.aria.yml', 'old.aria.yml', 'region-768.aria.yml', 'notes.txt', 'plain.yml']) writeFileSync(join(dir, 'home', f), '- a\n');
  const flow = { id: 'home', steps: [{ goto: '/' }, { ariaSnapshot: { css: 'nav' }, name: 'nav' }, { ariaSnapshot: { css: 'main' }, name: 'region', widths: [320, 1280] }, { scan: 'p' }] };
  assert.deepEqual(orphanSnapshots(dir, flow).map((f) => f.replace(dir, '')).sort(), ['/home/old.aria.yml', '/home/region-768.aria.yml']);
  assert.deepEqual(orphanSnapshots(dir, { id: 'none', steps: [] }), [], 'no folder, no orphans');
});

test('hasSnapshotFiles: false for no folder or no .aria.yml (a plain .yml is ignored), true for a .aria.yml at any depth', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { hasSnapshotFiles } = await import('./snapshot.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'snaps-'));
  assert.equal(hasSnapshotFiles(join(dir, 'none')), false);
  mkdirSync(join(dir, 'flow'));
  writeFileSync(join(dir, 'flow', 'note.txt'), 'x');
  assert.equal(hasSnapshotFiles(dir), false);
  writeFileSync(join(dir, 'flow', 'plain.yml'), '- a');
  assert.equal(hasSnapshotFiles(dir), false);
  writeFileSync(join(dir, 'flow', 'nav.aria.yml'), '- a');
  assert.equal(hasSnapshotFiles(dir), true);
});

test('snapshotFlagsRefusal: CI refuses --update-snapshots, --prune-snapshots needs --update-snapshots', () => {
  assert.match(snapshotFlagsRefusal({ 'update-snapshots': true, 'prune-snapshots': true }, { CI: 'true' }), /CI/);
  assert.equal(snapshotFlagsRefusal({ 'prune-snapshots': true }, {}), '--prune-snapshots needs --update-snapshots');
  assert.equal(snapshotFlagsRefusal({ 'update-snapshots': true, 'prune-snapshots': true }, {}), null);
  assert.equal(snapshotFlagsRefusal({ 'update-snapshots': true }, { CI: '' }), null);
  assert.equal(snapshotFlagsRefusal({}, { CI: 'true' }), null);
});

test('missingSnapshotsNote: one info line counting the files with no baseline, null when none', () => {
  const r = (status) => ({ file: 'x.aria.yml', status });
  assert.equal(missingSnapshotsNote([r('same'), r('skipped')]), null);
  assert.equal(missingSnapshotsNote([r('missing'), r('missing'), r('same')]), '2 ARIA snapshots have no baseline: run with --update-snapshots to create them.');
  assert.equal(missingSnapshotsNote([r('missing')]), '1 ARIA snapshot has no baseline: run with --update-snapshots to create it.');
});
