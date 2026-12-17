import test from 'node:test';
import assert from 'node:assert/strict';
import { asWalk, walkProblems } from './result.mjs';

test('asWalk: an array is the results, an object keeps its groups and defaults them to none', () => {
  const r = [{ flow: 'a' }];
  assert.deepEqual(asWalk(r), { results: r, groups: [] });
  assert.deepEqual(asWalk({ results: r }), { results: r, groups: [] });
  const groups = [{ state: 'x' }];
  assert.deepEqual(asWalk({ results: r, groups }), { results: r, groups });
  assert.deepEqual(asWalk(undefined), { results: undefined, groups: [] });
});

test('walkProblems: a failed group, then per-flow errors with the way to see the step', () => {
  const walk = { groups: [{ error: 'data state "x": down' }], results: [{ flow: 'help', findings: [], checkpoints: [], errors: ['375px: click timeout', 'again'] }] };
  assert.deepEqual(walkProblems(walk), ['data state "x": down', 'help: 375px: click timeout\n    run `a11y walk --flow help` and open its summary.md in the evidence folder to see the step', 'help: again']);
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
  assert.deepEqual(walkProblems({ groups: [], results: [{ flow: 'b', errors: ['boom'] }] }, { flows: ['a', 'b'] }).map((p) => p.split('\n')[0]), ['b: boom', 'the second walk returned no result for flow "a"']);
});
