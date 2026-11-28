import test from 'node:test';
import assert from 'node:assert/strict';
import { afterChain } from './flows.mjs';

const byId = (...flows) => new Map(flows.map((f) => [f.id, f]));

test('afterChain lists a flow and its setups, nearest first', () => {
  const m = byId({ id: 'a' }, { id: 'b', after: 'a' }, { id: 'c', after: 'b' });
  assert.deepEqual(afterChain('c', m), ['c', 'b', 'a']);
  assert.deepEqual(afterChain('a', m), ['a']);
});

test('afterChain throws on an unknown setup flow and on a cycle', () => {
  assert.throws(() => afterChain('x', byId({ id: 'x', after: 'nope' })), (e) => e.code === 'unknown' && /after "nope"/.test(e.message));
  assert.throws(() => afterChain('p', byId({ id: 'p', after: 'q' }, { id: 'q', after: 'p' })), (e) => e.code === 'cycle' && /p -> q -> p/.test(e.message));
});
