import test from 'node:test';
import assert from 'node:assert/strict';
import { asWalk, walkProblems } from './result.mjs';

test('asWalk: an array is the results, an object keeps its groups and defaults them and the warnings to none', () => {
  const r = [{ flow: 'a' }];
  assert.deepEqual(asWalk(r), { results: r, groups: [], warnings: [] });
  assert.deepEqual(asWalk({ results: r }), { results: r, groups: [], warnings: [] });
  const groups = [{ state: 'x' }];
  assert.deepEqual(asWalk({ results: r, groups }), { results: r, groups, warnings: [] });
  assert.deepEqual(asWalk({ results: r, warnings: ['w'] }).warnings, ['w']);
  assert.deepEqual(asWalk(undefined), { results: undefined, groups: [], warnings: [] });
});

test('walkProblems: a failed group, then per-flow errors with the way for what it reached', () => {
  const walk = { groups: [{ error: 'data state "x": down' }], results: [{ flow: 'help', findings: [], checkpoints: [], errors: ['375px: click timeout', 'again'] }] };
  assert.deepEqual(walkProblems(walk), ['data state "x": down', 'help: `375px: click timeout`\n    run `a11y walk --flow help` (it also walks the locale runs `help` lists, if any; the plain run cannot be selected alone) and open its summary.md in the evidence folder for what it reached', 'help: `again`']);
});

test('walkProblems: a localized run is named exactly in the rerun hint, with no locale caveat', () => {
  const [p] = walkProblems({ groups: [], results: [{ flow: 'home@pt', findings: [], checkpoints: [], errors: ['boom'] }] });
  assert.equal(p, 'home@pt: `boom`\n    run `a11y walk --flow home@pt` and open its summary.md in the evidence folder for what it reached');
});

test('walkProblems: no findings list and no scan checkpoint are problems', () => {
  const [a, b] = walkProblems({ groups: [], results: [{ flow: 'cart', checkpoints: ['cp'] }, { flow: 'pay', findings: [], checkpoints: [] }] });
  assert.equal(a, 'the walk of "cart" returned no findings list');
  assert.match(b, /^the walk of "pay" reached no scan checkpoint: run `a11y walk --flow pay`/);
});

test('walkProblems: no flows throws, unless a failed group explains it', () => {
  assert.throws(() => walkProblems({ groups: [], results: [] }), /the walk returned no flows/);
  assert.throws(() => walkProblems({ groups: [], results: undefined }), /the walk returned no flows/);
  assert.deepEqual(walkProblems({ groups: [{ error: 'down' }], results: [] }), ['down']);
});

test('walkProblems: requested flows must each return a result, after the other problems', () => {
  const ok = { flow: 'a', findings: [], checkpoints: ['cp'] };
  assert.deepEqual(walkProblems({ groups: [], results: [ok] }, { flows: ['a'] }), []);
  assert.deepEqual(walkProblems({ groups: [], results: [ok] }), []);
  assert.deepEqual(walkProblems({ groups: [], results: [{ flow: 'b', errors: ['boom'] }] }, { flows: ['a', 'b'] }).map((p) => p.split('\n')[0]), ['b: `boom`', 'no result for flow "a"']);
});

test('walkProblems: an error is fenced (page markup in a matched-elements list stays data) and the rerun hint stays on its own line', () => {
  const e = '1280px: locator.waitFor: Error: strict mode violation: getByRole(\'link\') resolved to 2 elements:\n    1) <a href="#a">Home</a> aka x\n    2) <a href="#b">Home</a> aka y';
  const [p] = walkProblems({ groups: [], results: [{ flow: 'f', findings: [], checkpoints: [], errors: [e] }] });
  const [first, hint, ...rest] = p.split('\n');
  assert.match(first, /^f: `1280px: .*resolved to 2 elements: 1\) ‹a href="#a">Home‹\/a> aka x 2\) ‹a href="#b">Home‹\/a> aka y`$/);
  assert.match(hint, /^ {4}run `a11y walk --flow f`/);
  assert.deepEqual(rest, []);
});
