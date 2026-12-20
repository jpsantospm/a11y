import test from 'node:test';
import assert from 'node:assert/strict';
import { verdict, GATE_SOURCES, VERDICT_KINDS } from './verdict.mjs';

const f = (id, flow = 'sign-in', source = 'axe') => ({ id, flow, checkpoint: 'cp', rule: 'r', target: id, severity: 'required', source });
const res = (findings, flow = 'sign-in') => ({ flow, findings, checkpoints: ['cp'] });
const entry = (id, flow = 'sign-in') => ({ id, flow, checkpoint: 'cp', rule: 'r', target: id, severity: 'required', reason: 'x', addedOn: '2026-11-25', ticket: '' });
const snap = (id, flow = 'sign-in', rule = 'aria-snapshot-changed') => ({ id, flow, checkpoint: 'nav', rule, target: 'nav', severity: 'required', source: 'structure', message: 'differs' });
const seedOpts = (extra = {}) => ({ file: 'kf.json', reason: '', ticket: '', today: '2026-11-25', ...extra });
const counting = (results) => { const asked = []; const confirm = async (ids) => { asked.push(ids); return typeof results === 'function' ? results(ids) : results; }; return { asked, confirm }; };

test('GATE_SOURCES: heuristics stay out, rendered-html is in, snapshots are not a gate source', () => {
  assert.ok(!GATE_SOURCES.includes('contrast'));
  assert.ok(GATE_SOURCES.includes('rendered-html') && !GATE_SOURCES.includes('structure'));
});

test('no difference: no second walk and the verdict passes', async () => {
  const { asked, confirm } = counting([]);
  const v = await verdict({ flows: [res([f('a')])], knownFailures: [entry('a')], confirm });
  assert.deepEqual(asked, []);
  assert.equal(v.code, 0);
  assert.equal(v.kind, VERDICT_KINDS.JUDGED);
  assert.equal(v.acceptedCount, 1);
});

test('a partial run judges only the walked flows (and static when lint ran); the rest is skipped', async () => {
  const known = [entry('x', 'other-flow'), entry('s', 'static')];
  const walked = await verdict({ flows: [res([])], knownFailures: known });
  assert.equal(walked.code, 0);
  assert.equal(walked.skipped.length, 2);
  const linted = await verdict({ flows: [res([])], lintFindings: [], linted: true, knownFailures: known });
  assert.deepEqual(linted.stale.map((e) => e.id), ['s']);
  assert.equal(linted.code, 1);
  assert.deepEqual(linted.skipped.map((e) => e.id), ['x']);
});

test('only the differing flows are confirmed', async () => {
  const { asked, confirm } = counting([res([], 'sign-in')]);
  const v = await verdict({ flows: [res([f('flaky')], 'sign-in'), res([f('ok', 'cart')], 'cart')], knownFailures: [entry('ok', 'cart')], confirm });
  assert.deepEqual(asked, [['sign-in']]);
  assert.deepEqual(v.confirmed, ['sign-in']);
});

test('a new finding the second walk does not see is unstable, not failing', async () => {
  const v = await verdict({ flows: [res([f('flaky')])], confirm: counting([res([])]).confirm });
  assert.equal(v.code, 0);
  assert.deepEqual(v.unstable.map((u) => [u.kind, u.entry.id]), [['new', 'flaky']]);
  assert.equal(v.newFailures.length, 0);
});

test('a new finding confirmed by the second walk still fails', async () => {
  const v = await verdict({ flows: [res([f('a')])], confirm: counting([res([f('a')])]).confirm });
  assert.equal(v.code, 1);
  assert.deepEqual(v.newFailures.map((x) => x.id), ['a']);
});

test('a stale entry confirmed stale fails; one that comes back is unstable', async () => {
  const gone = await verdict({ flows: [res([])], knownFailures: [entry('old')], confirm: counting([res([])]).confirm });
  assert.equal(gone.code, 1);
  assert.equal(gone.stale.length, 1);
  const back = await verdict({ flows: [res([])], knownFailures: [entry('old')], confirm: counting([res([f('old')])]).confirm });
  assert.equal(back.code, 0);
  assert.deepEqual(back.unstable.map((u) => [u.kind, u.entry.id]), [['stale', 'old']]);
});

test('a snapshot difference is confirmed; seen once it is unstable, twice it fails, even with other contents', async () => {
  const once = counting([res([])]);
  const v1 = await verdict({ flows: [res([snap('s1')])], confirm: once.confirm });
  assert.deepEqual(once.asked, [['sign-in']]);
  assert.equal(v1.code, 0);
  assert.equal(v1.unstable.length, 1);
  assert.equal(v1.snapshotFails.length, 0);
  const v2 = await verdict({ flows: [res([snap('s1')])], confirm: counting([res([{ ...snap('s1'), message: 'other' }])]).confirm });
  assert.equal(v2.code, 1);
  assert.equal(v2.snapshotFails.length, 1);
});

test('a snapshot finding is never matched by a known-failures entry', async () => {
  const v = await verdict({ flows: [res([snap('s1')])], knownFailures: [entry('s1')] });
  assert.equal(v.code, 1);
  assert.equal(v.snapshotFails.length, 1);
  assert.equal(v.stale.length, 1);
});

test('the second walk failing is code 2 with the flows and problems; the first walk findings are kept', async () => {
  const thrown = await verdict({ flows: [res([f('a')])], confirm: async () => { throw Object.assign(new Error('x'), { problems: ['p1', 'p2'] }); } });
  assert.equal(thrown.code, 2);
  assert.equal(thrown.kind, VERDICT_KINDS.CONFIRM_FAILED);
  assert.deepEqual([thrown.ids, thrown.problems], [['sign-in'], ['p1', 'p2']]);
  assert.equal(thrown.findings.length, 1);
  const plain = await verdict({ flows: [res([f('a')])], confirm: async () => { throw new Error('stack down'); } });
  assert.deepEqual(plain.problems, ['stack down']);
});

test('seed refuses a non-empty list before any second walk; a dry run and --force never refuse', async () => {
  const { asked, confirm } = counting([res([f('a')])]);
  const v = await verdict({ flows: [res([f('a')])], knownFailures: [entry('old')], seed: seedOpts(), confirm });
  assert.equal(v.code, 2);
  assert.equal(v.kind, VERDICT_KINDS.REFUSED);
  assert.deepEqual([v.file, v.entries], ['kf.json', 1]);
  assert.deepEqual(asked, []);
  assert.equal((await verdict({ flows: [res([f('a')])], knownFailures: [entry('old')], seed: seedOpts({ dryRun: true }) })).code, 0);
  assert.equal((await verdict({ flows: [res([f('a')])], knownFailures: [entry('old')], seed: seedOpts({ force: true }) })).code, 0);
});

test('seed entries are the gated findings only, not snapshot differences, and need no second walk on an empty list', async () => {
  const { asked, confirm } = counting([]);
  const v = await verdict({ flows: [res([f('a'), snap('s1')])], seed: seedOpts(), confirm });
  assert.equal(v.kind, VERDICT_KINDS.SEED);
  assert.deepEqual(v.seedEntries.map((e) => e.id), ['a']);
  assert.deepEqual(asked, []);
  assert.equal(v.snapshotFails.length, 1);
});

test('seeding over an existing list drops a finding the second walk does not confirm', async () => {
  const v = await verdict({ flows: [res([f('a'), f('flaky')])], knownFailures: [entry('a')], seed: seedOpts({ force: true }), confirm: counting([res([f('a')])]).confirm });
  assert.equal(v.code, 0);
  assert.deepEqual(v.seedEntries.map((e) => e.id), ['a']);
});

test('seed keeps an entry that one walk missed and the other found', async () => {
  const v = await verdict({ flows: [res([])], knownFailures: [entry('a')], seed: seedOpts({ force: true }), confirm: counting([res([f('a')])]).confirm });
  assert.equal(v.code, 0);
  assert.deepEqual(v.seedEntries.map((e) => e.id), ['a']);
  assert.deepEqual(v.unstable.map((u) => u.kind), ['stale']);
});

test('without a confirm function the first walk decides', async () => {
  assert.equal((await verdict({ flows: [res([f('a')])] })).code, 1);
});

test('no known-failures file (null): REPORT, no second walk, code by required findings', async () => {
  const { asked, confirm } = counting([]);
  const v = await verdict({ flows: [res([f('a'), { ...f('b'), severity: 'recommended' }])], knownFailures: null, confirm });
  assert.equal(v.kind, VERDICT_KINDS.REPORT);
  assert.equal(v.code, 1);
  assert.deepEqual(v.required.map((x) => x.id), ['a']);
  assert.deepEqual(v.others, { recommended: 1, optional: 0, 'needs-human': 0 });
  assert.deepEqual(asked, []);
  assert.equal((await verdict({ flows: [res([])], knownFailures: null })).code, 0);
});

test('null with --seed is a seed, not a report; an empty list is still the ratchet', async () => {
  assert.equal((await verdict({ flows: [res([f('a')])], knownFailures: null, seed: seedOpts() })).kind, VERDICT_KINDS.SEED);
  assert.equal((await verdict({ flows: [res([f('a')])], knownFailures: [] })).kind, VERDICT_KINDS.JUDGED);
});

test('an entry whose finding is now recommended is a downgrade: exit 0, no second walk; a gone one is still stale', async () => {
  const rec = { ...f('kept'), severity: 'recommended' };
  const { asked, confirm } = counting([]);
  const only = await verdict({ flows: [res([rec])], knownFailures: [entry('kept')], confirm });
  assert.equal(only.code, 0);
  assert.deepEqual(only.downgraded.map((e) => e.id), ['kept']);
  assert.deepEqual(only.stale, []);
  assert.deepEqual(asked, []);
  const mixed = await verdict({ flows: [res([rec])], knownFailures: [entry('kept'), entry('gone')], confirm: counting([res([rec])]).confirm });
  assert.equal(mixed.code, 1);
  assert.deepEqual(mixed.downgraded.map((e) => e.id), ['kept']);
  assert.deepEqual(mixed.stale.map((e) => e.id), ['gone']);
});

test('an entry for a rendered-html rule now left to axe is retired: exit 0, no second walk; with a real stale one it still fails; with a downgrade both warn', async () => {
  const old = { ...entry('old'), rule: 'wcag/h37' };
  const rec = { ...f('kept'), severity: 'recommended' };
  const { asked, confirm } = counting([]);
  const only = await verdict({ flows: [res([])], knownFailures: [old], confirm });
  assert.equal(only.code, 0);
  assert.deepEqual(only.retired.map((e) => [e.id, e.axe]), [['old', 'image-alt']]);
  assert.deepEqual(only.stale, []);
  assert.deepEqual(asked, []);
  const mixed = await verdict({ flows: [res([])], knownFailures: [old, entry('gone')], confirm: counting([res([])]).confirm });
  assert.equal(mixed.code, 1);
  assert.deepEqual(mixed.retired.map((e) => e.id), ['old']);
  assert.deepEqual(mixed.stale.map((e) => e.id), ['gone']);
  const both = await verdict({ flows: [res([rec])], knownFailures: [old, entry('kept')], confirm });
  assert.equal(both.code, 0);
  assert.deepEqual(both.retired.map((e) => e.id), ['old']);
  assert.deepEqual(both.downgraded.map((e) => e.id), ['kept']);
  assert.deepEqual(asked, []);
});

test('the old required entry inside <noscript> is retired: exit 0, no second walk', async () => {
  const old = { ...entry('old'), rule: 'wcag/h30', target: 'html > body > noscript:nth-child(7) > nav > div > a' };
  const { asked, confirm } = counting([]);
  const v = await verdict({ flows: [res([])], knownFailures: [old], confirm });
  assert.equal(v.code, 0);
  assert.deepEqual(v.retired.map((e) => e.id), ['old']);
  assert.deepEqual(v.stale, []);
  assert.deepEqual(asked, []);
});
