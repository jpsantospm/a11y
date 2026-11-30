import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGate, GATE_SOURCES, lintMissing } from './gate.mjs';

const f = (id, severity = 'required', source = 'axe', flow = 'sign-in') => ({ id, flow, checkpoint: 'cp', rule: 'r', target: id, severity, source });
const walkOf = (findings, flow = 'sign-in') => async () => [{ flow, findings, checkpoints: ['cp'] }];
const entry = (id, flow = 'sign-in') => ({ id, flow, checkpoint: 'cp', rule: 'r', target: id, severity: 'required', reason: 'x', addedOn: '2026-11-25', ticket: '' });

test('clean run exits 0', async () => {
  const r = await runGate({ walk: walkOf([]), knownFailures: [] });
  assert.equal(r.code, 0);
});

test('new required finding exits 1 and is named', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [] });
  assert.equal(r.code, 1);
  assert.match(r.output, /New/);
});

test('stale entry exits 1', async () => {
  const r = await runGate({ walk: walkOf([]), knownFailures: [entry('old')] });
  assert.equal(r.code, 1);
  assert.match(r.output, /stale/i);
});

test('accepted finding exits 0', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('a')] });
  assert.equal(r.code, 0);
});

test('optional finding does not fail', async () => {
  assert.equal((await runGate({ walk: walkOf([f('a', 'optional')]), knownFailures: [] })).code, 0);
});

test('heuristic sources stay out of the gate', async () => {
  assert.ok(!GATE_SOURCES.includes('contrast'));
  const r = await runGate({ walk: walkOf([f('a', 'required', 'contrast')]), knownFailures: [] });
  assert.equal(r.code, 0);
});

test('walk that throws exits 2', async () => {
  const r = await runGate({ walk: async () => { throw new Error('boom'); }, knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /boom/);
});

test('walk with no checkpoints exits 2', async () => {
  const r = await runGate({ walk: async () => [{ flow: 'sign-in', findings: [], checkpoints: [] }], knownFailures: [] });
  assert.equal(r.code, 2);
});

test('lint requested but invalid exits 2', async () => {
  const r = await runGate({ walk: walkOf([]), lint: () => { throw new Error('no report'); }, knownFailures: [] });
  assert.equal(r.code, 2);
});

test('lint findings fail the gate', async () => {
  const r = await runGate({ walk: walkOf([]), lint: () => [f('l', 'required', 'lint', 'static')], knownFailures: [] });
  assert.equal(r.code, 1);
});

test('stale check only covers flows that were walked', async () => {
  const r = await runGate({ walk: walkOf([]), knownFailures: [entry('x', 'other-flow')] });
  assert.equal(r.code, 0);
});

test('seed writes the file and exits 0', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [], seed: { file, reason: 'legacy', ticket: 'T', today: '2026-11-25' } });
  assert.equal(r.code, 0);
  assert.equal(JSON.parse(readFileSync(file, 'utf8'))[0].id, 'a');
});

test('lint-only gate needs no walk', async () => {
  const r = await runGate({ lint: () => [f('l', 'required', 'lint', 'static')], knownFailures: [] });
  assert.equal(r.code, 1);
  assert.equal((await runGate({ lint: () => [], knownFailures: [entry('x', 'sign-in')] })).code, 0);
  assert.equal((await runGate({ knownFailures: [] })).code, 2);
});

test('seed refuses to overwrite a non-empty known-failures file unless forced', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const opts = { file, reason: 'legacy', ticket: 'T', today: '2026-11-25' };
  const refused = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('old')], seed: opts });
  assert.equal(refused.code, 2);
  assert.match(refused.output, /--force/);
  const forced = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('old')], seed: { ...opts, force: true } });
  assert.equal(forced.code, 0);
});

test('the result carries the findings for the CI artifact', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [] });
  assert.equal(r.findings.length, 1);
});

test('recommended findings never fail the gate, and neither does a rendered-html one', async () => {
  assert.equal((await runGate({ walk: walkOf([f('a', 'recommended')]), knownFailures: [] })).code, 0);
  assert.ok(GATE_SOURCES.includes('rendered-html') && !GATE_SOURCES.includes('aria-snapshot'));
  assert.equal((await runGate({ walk: walkOf([f('a', 'required', 'rendered-html')]), knownFailures: [] })).code, 1);
});

test('a failed flow exits 2 and names it, but the other flows are in the result', async () => {
  const walk = async () => [{ flow: 'a', findings: [f('x')], checkpoints: ['cp'], errors: ['320px: timeout'] }, { flow: 'b', findings: [], checkpoints: ['cp'], errors: [] }];
  const r = await runGate({ walk, knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /a: 320px: timeout/);
  assert.equal(r.findings.length, 1);
});

test('seed prints a count by rule and seeds required findings only', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const fs = [{ ...f('a'), rule: 'image-alt' }, { ...f('b'), rule: 'image-alt' }, { ...f('c'), rule: 'label' }, f('d', 'recommended')];
  const r = await runGate({ walk: walkOf(fs), knownFailures: [], seed: { file, reason: 'legacy', ticket: '', today: '2026-11-25' } });
  assert.match(r.output, /3 required finding\(s\) in 2 rule\(s\)/);
  assert.match(r.output, /2 {2}image-alt/);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).length, 3);
});

test('lintMissing: a project that lints must pass --lint', () => {
  assert.match(lintMissing({ stack: { lint: { tool: 'eslint', command: 'npx eslint -f json .' } } }, []), /eslint/);
  assert.equal(lintMissing({ stack: { lint: { tool: 'eslint' } } }, ['r.json']), null);
  assert.equal(lintMissing({ stack: { lint: { tool: 'none' } } }, []), null);
  assert.equal(lintMissing({ stack: {} }, []), null);
});

test('seed --dry-run prints the same summary as the real seed, with the flows, and writes nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  const fs = [{ ...f('a'), rule: 'image-alt', flow: 'home' }, { ...f('b'), rule: 'image-alt', flow: 'home' }, { ...f('c'), rule: 'label', flow: 'checkout' }];
  const base = { reason: 'legacy', ticket: '', today: '2026-11-25' };
  const dry = await runGate({ walk: walkOf(fs), knownFailures: [], seed: { ...base, file: join(dir, 'dry.json'), dryRun: true } });
  const real = await runGate({ walk: walkOf(fs), knownFailures: [], seed: { ...base, file: join(dir, 'real.json') } });
  assert.equal(dry.code, 0);
  assert.equal(existsSync(join(dir, 'dry.json')), false);
  assert.match(dry.output, /3 required finding\(s\) in 2 rule\(s\)/);
  assert.match(dry.output, /Flows:.*checkout 1.*home 2/s);
  assert.match(dry.output, /Dry run: nothing written/);
  const summary = (o) => o.split('\n').slice(0, 4).join('\n');
  assert.equal(summary(dry.output), summary(real.output));
});

test('--dry-run without --seed exits 2', async () => {
  const { main } = await import('./gate.mjs');
  assert.equal(await main(['--dry-run', '--lint-only', '--lint', 'x.json', '--config', 'nope.json']), 2);
});

test('new findings show their id and produce paste-ready entries', async () => {
  const r = await runGate({ walk: walkOf([f('abc')]), knownFailures: [] });
  assert.match(r.output, /id abc/);
  assert.equal(r.newEntries[0].id, 'abc');
  assert.equal(r.newEntries[0].reason, '');
});

test('--seed --force keeps reason and ticket of surviving ids', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const old = { ...entry('a'), reason: 'mine', ticket: 'T-1', owner: 'ana' };
  await runGate({ walk: walkOf([f('a'), f('b')]), knownFailures: [old], seed: { file, force: true, reason: 'seeded', ticket: '', today: '2026-11-26' } });
  const out = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual([out[0].reason, out[0].ticket, out[0].owner], ['mine', 'T-1', 'ana']);
  assert.equal(out[1].reason, 'seeded');
});

test('not judged entries are counted by cause', async () => {
  const r = await runGate({ walk: walkOf([]), knownFailures: [entry('x', 'later'), entry('y', 'gone')], configFlows: ['sign-in', 'later'] });
  assert.match(r.output, /Not judged in this run: 2 entries \(1 from flows not walked, 1 from flows not in the config\)\./);
  assert.doesNotMatch((await runGate({ walk: walkOf([]), knownFailures: [] })).output, /Not judged/);
});

test('additions since the base ref are listed and never change the exit code', async () => {
  const kf = [entry('a'), { ...entry('b'), reason: 'legacy page' }];
  const r = await runGate({ walk: walkOf([f('a'), f('b')]), knownFailures: kf, baseRef: 'origin/main', baseKnown: [entry('a')] });
  assert.equal(r.code, 0);
  assert.match(r.output, /Added to known failures since origin\/main: 1\n {2}- b: legacy page/);
  const absent = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('a')], baseRef: 'r', baseKnown: null });
  assert.match(absent.output, /since r: 1/);
  const failed = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('a')], baseRef: 'r', baseKnown: 'failed' });
  assert.match(failed.output, /Couldn't compare known failures with r\./);
  assert.equal(failed.code, 0);
});

test('knownFailuresAt tells an absent file from another git failure', async () => {
  const { knownFailuresAt } = await import('./gate.mjs');
  const err = (stderr) => () => { throw Object.assign(new Error('x'), { stderr }); };
  assert.equal(knownFailuresAt('r', 'p', err("fatal: path 'p' does not exist in 'r'")), null);
  assert.equal(knownFailuresAt('r', 'p', err('fatal: bad revision')), 'failed');
  assert.deepEqual(knownFailuresAt('r', 'p', () => '[{"id":"a"}]'), [{ id: 'a' }]);
});

const lintProblems = (...problems) => () => { throw Object.assign(new Error(problems.join('; ')), { problems }); };

test('a lint fatal and a walk error are both reported, exit 2', async () => {
  const walk = async () => [{ flow: 'help', findings: [], checkpoints: [], errors: ['locator.click timeout'] }];
  const r = await runGate({ walk, lint: lintProblems('Help.jsx: Parsing error (the file could not be linted)'), knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /Gate could not finish: 2 problem\(s\)/);
  assert.match(r.output, /^ {2}- help: locator\.click timeout$/m);
  assert.match(r.output, /^ {2}- Help\.jsx: Parsing error \(the file could not be linted\)$/m);
});

test('two lint fatals in different files are both listed, exit 2', async () => {
  const r = await runGate({ walk: walkOf([]), lint: lintProblems('a.jsx: x (the file could not be linted)', 'b.jsx: y (the file could not be linted)'), knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /a\.jsx: x/);
  assert.match(r.output, /b\.jsx: y/);
});

test('main gathers a problem per bad --lint file and exits 2', async () => {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-lint-'));
  const config = join(dir, 'a11y.config.json');
  writeFileSync(config, JSON.stringify({ docs: { rawOutput: join(dir, 'raw') }, gate: { knownFailures: join(dir, 'none.json') } }));
  const good = join(dir, 'good.json'), broken = join(dir, 'broken.json'), missing = join(dir, 'missing.json');
  writeFileSync(good, '[]');
  writeFileSync(broken, '{ not json');
  let out = '';
  const write = process.stdout.write;
  process.stdout.write = (s) => { out += s; return true; };
  let code;
  try { code = await main(['--lint-only', '--config', config, '--lint', broken, '--lint', good, '--lint', missing]); } finally { process.stdout.write = write; }
  assert.equal(code, 2);
  assert.match(out, /Gate could not finish: 2 problem\(s\)\./);
  assert.ok(out.includes(broken) && out.includes(missing));
  assert.ok(!out.includes(good));
  assert.match(out, /Known failures were not compared/);
});

test('the lint hint expands <a11y> with kit.commit', () => {
  const sha = 'a'.repeat(40);
  const hint = lintMissing({ kit: { commit: sha }, stack: { lint: { tool: 'html-validate', command: '<a11y> html-validate -f json=r.json .' } } }, []);
  assert.match(hint, new RegExp(`npx -y github:jpsantospm/a11y#${sha} a11y html-validate`));
  assert.doesNotMatch(lintMissing({ stack: { lint: { tool: 'eslint', command: 'npx eslint .' } } }, []), /undefined/);
});

// --- confirm by a second walk, per-state output
const res = (findings, flow = 'sign-in') => ({ flow, findings, checkpoints: ['cp'] });
const walked = (results, groups) => async () => ({ results, groups });

test('no difference: no second walk', async () => {
  let calls = 0;
  const r = await runGate({ walk: walkOf([f('a')]), confirm: async () => { calls++; return []; }, knownFailures: [entry('a')] });
  assert.equal(calls, 0);
  assert.equal(r.code, 0);
});

test('a new finding that the second walk does not see is unstable: listed, not failing', async () => {
  const asked = [];
  const r = await runGate({
    walk: async () => [res([f('flaky'), f('ok', 'required', 'axe', 'cart')], 'sign-in'), res([], 'cart')],
    confirm: async (ids) => { asked.push(ids); return [res([], 'sign-in')]; }, knownFailures: [entry('ok', 'cart')],
  });
  assert.deepEqual(asked, [['sign-in']]);
  assert.equal(r.code, 0);
  assert.match(r.output, /Unstable/);
  assert.match(r.output, /flaky/);
  assert.match(r.output, /PASS/);
});

test('a new finding confirmed by the second walk still fails', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), confirm: async () => [res([f('a')])], knownFailures: [] });
  assert.equal(r.code, 1);
  assert.match(r.output, /New required failures \(1\)/);
});

test('a stale entry confirmed stale fails; one that comes back is unstable', async () => {
  const gone = await runGate({ walk: walkOf([]), confirm: async () => [res([])], knownFailures: [entry('old')] });
  assert.equal(gone.code, 1);
  const back = await runGate({ walk: walkOf([]), confirm: async () => [res([f('old')])], knownFailures: [entry('old')] });
  assert.equal(back.code, 0);
  assert.match(back.output, /Unstable[\s\S]*old/);
});

test('the confirm walk failing exits 2', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), confirm: async () => { throw new Error('stack down'); }, knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /stack down/);
});

test('without a confirm function the first walk decides (unmanaged tests, lint-only)', async () => {
  assert.equal((await runGate({ walk: walkOf([f('a')]), knownFailures: [] })).code, 1);
});

test('the output lists each state group with its flows and counts', async () => {
  const r = await runGate({
    walk: walked([res([f('a')], 'sign-in'), res([], 'cart')], [{ state: undefined, flows: ['sign-in'], count: 1 }, { state: 'empty-cart', flows: ['cart'], count: 0 }]),
    knownFailures: [entry('a')],
  });
  assert.match(r.output, /base: sign-in \(1\)/);
  assert.match(r.output, /empty-cart: cart \(0\)/);
});

test('a failed group exits 2, names the state, and keeps the earlier groups findings', async () => {
  const r = await runGate({
    walk: walked([res([f('a')], 'sign-in')], [{ state: undefined, flows: ['sign-in'], count: 1 }, { state: 'broken', flows: ['cart'], count: 0, error: 'data state "broken": the app did not come up' }]),
    knownFailures: [],
  });
  assert.equal(r.code, 2);
  assert.match(r.output, /broken.*did not come up/);
  assert.deepEqual(r.findings.map((x) => x.id), ['a']);
});

test('seeding over an existing list drops findings the second walk does not confirm', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const r = await runGate({
    walk: walkOf([f('a'), f('flaky')]), confirm: async () => [res([f('a')])], knownFailures: [entry('a')],
    seed: { file, force: true, reason: 'x', ticket: '', today: '2026-11-25' },
  });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).map((e) => e.id), ['a']);
});

test('a real run overwrites the old result files; a dry run touches nothing under the gate folder', async () => {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-stale-'));
  const config = join(dir, 'a11y.config.json');
  const raw = join(dir, 'raw');
  writeFileSync(config, JSON.stringify({ docs: { rawOutput: raw }, gate: { knownFailures: join(dir, 'none.json') } }));
  const good = join(dir, 'good.json');
  writeFileSync(good, '[]');
  const gateDir = join(raw, new Date().toISOString().slice(0, 10), 'gate');
  mkdirSync(join(gateDir, 'html'), { recursive: true });
  writeFileSync(join(gateDir, 'result.txt'), 'exit code 1\nold');
  writeFileSync(join(gateDir, 'new-entries.json'), '[]');
  const quiet = async (args) => { const w = process.stdout.write; process.stdout.write = () => true; try { return await main(args); } finally { process.stdout.write = w; } };
  assert.equal(await quiet(['--lint-only', '--config', config, '--lint', good, '--seed', '--dry-run']), 0);
  assert.match(readFileSync(join(gateDir, 'result.txt'), 'utf8'), /old/); // untouched
  assert.equal(await quiet(['--lint-only', '--config', config, '--lint', good]), 0);
  assert.match(readFileSync(join(gateDir, 'result.txt'), 'utf8'), /^exit code 0/);
  assert.equal(existsSync(join(gateDir, 'new-entries.json')), false);
  assert.equal(existsSync(join(gateDir, 'html')), false);
});

test('seed refusal happens before any second walk', async () => {
  let confirms = 0;
  const r = await runGate({ walk: walkOf([f('a')]), confirm: async () => { confirms++; return [res([f('a')])]; }, knownFailures: [entry('old')], seed: { file: 'x.json', reason: '', ticket: '', today: '2026-11-25' } });
  assert.equal(r.code, 2);
  assert.equal(confirms, 0);
});

test('a flow missing from the second walk is a problem, never a pass', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), confirm: async () => [res([f('a')], 'other')], knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /no result for flow "sign-in"/);
});

test('seed --force keeps an entry that one walk missed and the other found', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const r = await runGate({
    walk: walkOf([]), confirm: async () => [res([f('a')])], knownFailures: [entry('a')],
    seed: { file, force: true, reason: 'x', ticket: '', today: '2026-11-25' },
  });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).map((e) => e.id), ['a']);
});

const snap = (id, flow = 'sign-in') => ({ id, flow, checkpoint: 'nav', rule: 'aria-snapshot-changed', target: 'getByRole("navigation")', severity: 'required', source: 'structure', message: 'ARIA snapshot "nav" differs\n- a\n+ b' });

test('a snapshot difference fails the gate, is not a known failure, and shows the diff', async () => {
  const r = await runGate({ walk: walkOf([snap('s1')]), knownFailures: [entry('s1')] });
  assert.equal(r.code, 1);
  assert.match(r.output, /ARIA snapshot differences \(1\)/);
  assert.match(r.output, /\+ b/);
  assert.match(r.output, /--update-snapshots/);
  assert.equal(r.newEntries.length, 0, 'never offered as a known-failures entry');
  assert.match(r.output, /Stale entries/, 'an entry for it does not accept it');
});

test('a snapshot difference must differ in both walks; contents may differ between walks; not seen the second time it is unstable', async () => {
  const seen = [];
  const confirm = (second) => async (ids) => { seen.push(ids); return [{ flow: 'sign-in', findings: second, checkpoints: ['cp'] }]; };
  const once = await runGate({ walk: walkOf([snap('s1')]), confirm: confirm([]), knownFailures: [] });
  assert.equal(once.code, 0);
  assert.deepEqual(seen[0], ['sign-in']);
  assert.match(once.output, /Unstable/);
  const twice = await runGate({ walk: walkOf([snap('s1')]), confirm: confirm([{ ...snap('s1'), message: 'ARIA snapshot "nav" differs\n- a\n+ c' }]), knownFailures: [] });
  assert.equal(twice.code, 1, 'the id does not depend on what was seen, so a page that changes between walks still fails');
});

test('a missing snapshot fails at once, with no second walk', async () => {
  let walked = 0;
  const missing = { ...snap('m1'), rule: 'aria-snapshot-missing', message: 'No snapshot yet for "nav" (x.yml): run with --update-snapshots to write it.' };
  const r = await runGate({ walk: walkOf([missing]), confirm: async () => { walked++; return []; }, knownFailures: [] });
  assert.equal(r.code, 1);
  assert.equal(walked, 0);
  assert.match(r.output, /No snapshot yet/);
});

test('findings.json carries snapshot findings on a failed run and on a seed', async () => {
  const bad = await runGate({ walk: async () => [{ flow: 'sign-in', findings: [snap('s1')], checkpoints: [], errors: ['boom'] }], knownFailures: [] });
  assert.equal(bad.code, 2);
  assert.ok(bad.findings.some((x) => x.id === 's1'));
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const seeded = await runGate({ walk: walkOf([f('a'), snap('s1')]), knownFailures: [], seed: { file, reason: 'x', ticket: '', today: '2026-11-28' } });
  assert.ok(seeded.findings.some((x) => x.id === 's1'));
});

test('orphan snapshot files are listed and do not fail; update runs say how many were unchanged', async () => {
  const walk = async () => [{ flow: 'sign-in', findings: [], checkpoints: ['cp'], orphans: ['docs/old.yml'], snapshots: [{ file: 'a.yml', status: 'same' }, { file: 'b.yml', status: 'created' }, { file: 'c.yml', status: 'pruned' }] }];
  const r = await runGate({ walk, knownFailures: [], updateSnapshots: true });
  assert.equal(r.code, 0);
  assert.match(r.output, /Orphan snapshot files \(1\)[\s\S]*docs\/old\.yml/);
  assert.match(r.output, /1 unchanged/);
  assert.match(r.output, /Snapshot created: b\.yml/);
  assert.match(r.output, /Snapshot pruned: c\.yml/);
  assert.doesNotMatch((await runGate({ walk, knownFailures: [] })).output, /unchanged/);
});

test('--seed does not seed snapshot differences and says so', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const r = await runGate({ walk: walkOf([f('a'), snap('s1')]), knownFailures: [], seed: { file, reason: 'x', ticket: '', today: '2026-11-28' } });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).map((e) => e.id), ['a']);
  assert.match(r.output, /1 ARIA snapshot difference\(s\) were not seeded/);
});

test('written snapshots are listed', async () => {
  const r = await runGate({ walk: async () => [{ flow: 'sign-in', findings: [], checkpoints: ['cp'], snapshots: [{ file: 'docs/a.yml', status: 'updated' }] }], knownFailures: [] });
  assert.equal(r.code, 0);
  assert.match(r.output, /Snapshot updated: docs\/a\.yml/);
});

test('a known failure with a position/state selector matches across days and warns', async () => {
  const t = (s) => `li${s} > .tile`;
  const fnd = { ...f('day2'), target: t(':nth-child(6)') };
  const known = { ...entry('day1'), target: t('[aria-current="date"]') };
  const r = await runGate({ walk: walkOf([fnd]), knownFailures: [known] });
  assert.equal(r.code, 0);
  assert.match(r.output, /Warning: known failure day1 .*position\/state selector; it now matches on li > \.tile/);
});
