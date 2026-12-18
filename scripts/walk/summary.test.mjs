import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from './run.mjs';

const f = (over) => ({ id: Math.random().toString(), source: 'axe', rule: 'x', severity: 'required', checkpoint: 'c', width: 320, message: 'm', target: 't', wcag: [], ...over });
const opts = { flow: 'f', date: '2026-01-01', widths: [320] };
const top = (md) => md.split('## Top items')[1].split('## What was NOT')[0].trim().split('\n').filter(Boolean);

test('top items: required first, axe incomplete grouped per rule, counts intact', () => {
  const inc = Array.from({ length: 28 }, () => f({ rule: 'color-contrast', severity: 'needs-human', message: 'axe could not decide: contrast' }));
  const md = summarize([...inc, f({ rule: 'label' }), f({ rule: 'rec', severity: 'recommended', source: 'own' }), f({ rule: 'image-alt' })], opts);
  const lines = top(md);
  assert.equal(lines.length, 4);
  assert.match(lines[0], /\*\*required\*\* label/);
  assert.match(lines[1], /\*\*required\*\* image-alt/);
  assert.match(lines[2], /recommended/);
  assert.match(lines[3], /28 color-contrast items axe could not decide: check by hand.*findings\.json/);
  assert.match(md, /- needs-human: 28/);
  assert.match(md, /- required: 2/);
});

test('other rules with several incomplete items group by rule id; a single one stays itself', () => {
  const md = summarize([f({ rule: 'aria-x', severity: 'needs-human' }), f({ rule: 'aria-x', severity: 'needs-human' }), f({ rule: 'lone', severity: 'needs-human' })], opts);
  const lines = top(md);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /2 aria-x items axe could not decide/);
  assert.match(lines[1], /lone at "c"/);
});

test('unknown severities sort last; scanned lines carry name, url and title', () => {
  const md = summarize([f({ rule: 'odd', severity: 'weird' }), f({ rule: 'real' })], { ...opts, scanned: [{ checkpoint: 'home', url: 'http://a/x', title: 'T' }] });
  const lines = top(md);
  assert.match(lines[0], /real/);
  assert.match(lines[1], /odd/);
  assert.match(md, /Scanned: "home" http:\/\/a\/x \(title: T\)/);
});

test('summary.md carries the missing-baseline line, and only then', () => {
  const missing = [{ file: 'a.yml', status: 'missing' }, { file: 'b.yml', status: 'missing' }, { file: 'c.yml', status: 'same' }];
  assert.match(summarize([], { ...opts, snapshots: missing }), /2 ARIA snapshots have no baseline: run with --update-snapshots to create them\./);
  assert.doesNotMatch(summarize([], { ...opts, snapshots: [{ file: 'c.yml', status: 'same' }] }), /no baseline/);
});
