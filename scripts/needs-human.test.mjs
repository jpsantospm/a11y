import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { groupNeedsHuman, needsHumanSection, shortTarget, shortTargets, REASON_LABELS, RULE_REASONS } from './needs-human.mjs';

const f = (rule, target, reason, severity = 'needs-human') => ({ id: `${rule}${target}${reason}${Math.random()}`, rule, target, severity, ...(reason ? { measured: { reason } } : {}) });

test('groups by rule and reason: counts, distinct elements, three examples', () => {
  const g = groupNeedsHuman([f('color-contrast', '.a', 'bgGradient'), f('color-contrast', '.a', 'bgGradient'), f('color-contrast', '.b', 'bgGradient'), f('color-contrast', '.c', 'bgGradient'), f('color-contrast', '.d', 'bgGradient')]);
  assert.deepEqual(g, [{ rule: 'color-contrast', reason: 'bgGradient', label: 'text on a gradient', findings: 5, elements: 4, examples: ['.a', '.b', '.c'] }]);
});

test('sorted by count descending; a rule without reason groups per rule; other severities are ignored', () => {
  const g = groupNeedsHuman([f('x', '.1'), f('color-contrast', '.1', 'bgImage'), f('color-contrast', '.2', 'bgImage'), f('color-contrast', '.3', 'emptyValue'), f('x', '.2'), f('x', '.3'), f('y', '.1', undefined, 'required')]);
  assert.deepEqual(g.map((x) => [x.rule, x.reason, x.findings]), [['x', null, 3], ['color-contrast', 'bgImage', 2], ['color-contrast', 'emptyValue', 1]]);
  assert.equal(g[0].label, 'the tool could not decide');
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

test('a rule without a sub-reason gets its own reason; an unknown rule the generic one; a sub-reason wins', () => {
  const g = groupNeedsHuman([f('still-moving', '.a'), f('brand-new-axe-rule', '.a'), f('color-contrast', '.a', 'bgImage')]);
  const by = Object.fromEntries(g.map((x) => [x.rule, x.label]));
  assert.equal(by['still-moving'], 'does it have a pause, stop or hide control');
  assert.equal(by['brand-new-axe-rule'], 'the tool could not decide');
  assert.equal(by['color-contrast'], 'text on a background image');
});

test('every rule the installed axe-core can leave incomplete has a short reason', () => {
  const axe = createRequire(import.meta.url)('axe-core');
  const dir = dirname(createRequire(import.meta.url).resolve('axe-core/package.json'));
  const { checks } = JSON.parse(readFileSync(join(dir, 'locales', '_template.json'), 'utf8'));
  const incomplete = new Set(Object.keys(checks).filter((k) => checks[k].incomplete));
  for (const r of axe.getRules()) {
    const rule = axe._audit.rules.find((x) => x.id === r.ruleId);
    if ([...rule.any, ...rule.all, ...rule.none].some((c) => incomplete.has(c.id ?? c))) assert.ok(RULE_REASONS[r.ruleId], `no reason for ${r.ruleId}`);
  }
  for (const [rule, text] of Object.entries(RULE_REASONS)) assert.ok(text.split(' ').length <= 10, `${rule}: too long`);
});

test('shortTarget: short selectors and quoted names stay; long ones keep their last steps, trimming class chains', () => {
  assert.equal(shortTarget('input[text]#nameInput "Your Name"'), 'input[text]#nameInput "Your Name"');
  const long = '.card-list-item.motion:nth-child(1) > .motion > .px-sm-5.card-item.position-relative > .card-wrapper-inner.flex-column.align-items-start > .h5';
  assert.equal(shortTarget(long), '… > .px-sm-5 > .card-wrapper-inner > .h5');
  assert.equal(shortTarget('#main > section > div > div > ul > li > a.very-long-class-name-here.other-class-name-here.third-class-name'), '… > ul > li > a.very-long-class-name-here');
  assert.equal(shortTarget(`${'.x'.repeat(40)} "Go"`).endsWith(' "Go"'), true);
});

test('shortTargets: examples that would collapse to the same text stay distinct', () => {
  // differ only above the last 3 steps: per-target shortening gives the same text
  const tail = 'ul.item-list-long-name > li.item-long-name > a.link-class-name';
  const a = `#main-wrapper > section.first-section-name > ${tail}`;
  const b = `#main-wrapper > section.second-section-name > ${tail}`;
  assert.equal(shortTarget(a), shortTarget(b));
  const [x, y] = shortTargets([a, b]);
  assert.notEqual(x, y);
  // differ only after the first class, in steps whose class chain the trim cuts
  const c = '#main-wrapper > section.long-section-name > div.container-wide.btn-primary-long-name-x > ul.item-list-long-name.u1 > li.item-long-name.i1 > a.link-class-name.l1';
  const d = c.replace('btn-primary-long-name-x', 'btn-secondary-long-name-x');
  assert.equal(shortTarget(c), shortTarget(d));
  const [p, q] = shortTargets([c, d]);
  assert.notEqual(p, q);
});

test('shortTargets: examples that differ only in their first step keep that step, the tail and an elision', () => {
  const mid = '.motion > .px-sm-5.card.position-relative > .card-wrapper.flex-column.align-items-start';
  const a = `.list-item.motion:nth-child(1) > ${mid} > .h5`;
  const b = `.list-item.motion:nth-child(1) > ${mid} > .card-title.h3.mt-1`;
  const c = `.list-item.motion:nth-child(2) > ${mid} > .h5`;
  const out = shortTargets([a, b, c]);
  assert.equal(new Set(out).size, 3);
  for (const o of out) assert.ok(o.length <= 80, o);
  assert.equal(out[0], '.list-item:nth-child(1) > … > .h5');
  assert.equal(out[2], '.list-item:nth-child(2) > … > .h5');
});

test('section: long example selectors are shortened in the table only', () => {
  const long = '.a > .b > .c-long-class-name-number-one.c2 > .d-long-class-name-number-two.d2 > .e-long-class-name-here.e2';
  const md = needsHumanSection([f('x', long)]).join('\n');
  assert.ok(md.includes('`… > .d-long-class-name-number-two > .e-long-class-name-here`'));
  assert.ok(!md.includes('.d2'));
});
