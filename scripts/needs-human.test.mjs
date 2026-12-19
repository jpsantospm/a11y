import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { groupNeedsHuman, needsHumanSection, REASON_LABELS } from './needs-human.mjs';

const f = (rule, target, reason, severity = 'needs-human') => ({ id: `${rule}${target}${reason}${Math.random()}`, rule, target, severity, ...(reason ? { measured: { reason } } : {}) });

test('groups by rule and reason: counts, distinct elements, three examples', () => {
  const g = groupNeedsHuman([f('color-contrast', '.a', 'bgGradient'), f('color-contrast', '.a', 'bgGradient'), f('color-contrast', '.b', 'bgGradient'), f('color-contrast', '.c', 'bgGradient'), f('color-contrast', '.d', 'bgGradient')]);
  assert.deepEqual(g, [{ rule: 'color-contrast', reason: 'bgGradient', label: 'text on a gradient', findings: 5, elements: 4, examples: ['.a', '.b', '.c'] }]);
});

test('sorted by count descending; a rule without reason groups per rule; other severities are ignored', () => {
  const g = groupNeedsHuman([f('x', '.1'), f('color-contrast', '.1', 'bgImage'), f('color-contrast', '.2', 'bgImage'), f('color-contrast', '.3', 'emptyValue'), f('x', '.2'), f('x', '.3'), f('y', '.1', undefined, 'required')]);
  assert.deepEqual(g.map((x) => [x.rule, x.reason, x.findings]), [['x', null, 3], ['color-contrast', 'bgImage', 2], ['color-contrast', 'emptyValue', 1]]);
  assert.equal(g[0].label, null);
});

test('an unknown reason key is its own label', () => {
  assert.equal(groupNeedsHuman([f('color-contrast', '.a', 'newKey')])[0].label, 'newKey');
});

test('every color-contrast incomplete key of the installed axe-core has a label', () => {
  const dir = dirname(createRequire(import.meta.url).resolve('axe-core/package.json'));
  const { checks } = JSON.parse(readFileSync(join(dir, 'locales', '_template.json'), 'utf8'));
  for (const rule of ['color-contrast', 'color-contrast-enhanced']) {
    for (const key of Object.keys(checks[rule].incomplete)) assert.ok(REASON_LABELS[key], `no label for ${rule} ${key}`);
  }
});

test('section: a table row per group, pipes escaped; empty with nothing to decide', () => {
  assert.deepEqual(needsHumanSection([f('x', '.a', undefined, 'required')]), []);
  const md = needsHumanSection([f('color-contrast', 'a[href|="x"]', 'bgGradient')]).join('\n');
  assert.match(md, /^## Needs a person/);
  assert.match(md, /\| color-contrast \| text on a gradient \| 1 \| 1 \| <code>a\[href&#124;="x"\]<\/code> \|/);
});

const rowOf = (target) => needsHumanSection([f('x', target)]).find((l) => l.startsWith('| x'));
// A GFM table cell ends at the first `|` that is not part of `\X` (cmark-gfm reads `\\` as a pair).
const cellsOf = (row) => row.match(/(?:\\.|[^|\\])+/g).length;

test('section: a target with a backslash and a pipe keeps the row at five cells', () => {
  const row = rowOf('#a\\|b');
  assert.equal(cellsOf(row), 5);
  assert.ok(row.includes('<code>#a&#92;&#124;b</code>'));
});

test('section: a plain target stays a plain code span; backticks and newlines do not break it', () => {
  assert.ok(rowOf('.hero h1').endsWith('| `.hero h1` |'));
  assert.ok(rowOf('a[title="x`y"]').endsWith('| ``a[title="x`y"]`` |'));
  assert.ok(rowOf('`a`').endsWith('| `` `a` `` |'));
  assert.ok(rowOf('a\nb').endsWith('| `a b` |'));
});
