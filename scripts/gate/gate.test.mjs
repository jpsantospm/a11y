import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGate, GATE_SOURCES, lintMissing } from './gate.mjs';
import { ROLES, linesText } from '../output.mjs';
import { exampleConfig } from '../config.test-helper.mjs';

// A config that loads: the kit's example with the test's paths. Lint-only runs never walk its flows.
const configWith = (docsAndGate) => JSON.stringify({ ...exampleConfig(), ...docsAndGate });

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

test('seed returns the entries, writes nothing itself, and exits 0', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [], seed: { file, reason: 'legacy', ticket: 'T', today: '2026-11-25' } });
  assert.equal(r.code, 0);
  assert.equal(r.seedEntries[0].id, 'a');
  assert.equal(existsSync(file), false);
});

test('main writes the seed file, and not on a dry run', async () => {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-seed-'));
  const kf = join(dir, 'sub', 'kf.json');
  const config = join(dir, 'a11y.config.json');
  writeFileSync(config, configWith({ docs: { rawOutput: join(dir, 'raw') }, gate: { knownFailures: kf } }));
  const report = join(dir, 'lint.json');
  writeFileSync(report, JSON.stringify([{ filePath: '/x/a.jsx', messages: [{ ruleId: 'jsx-a11y/alt-text', severity: 2, line: 1, column: 1, message: 'm' }] }]));
  const quiet = async (args) => { const w = process.stdout.write; process.stdout.write = () => true; try { return await main(args); } finally { process.stdout.write = w; } };
  assert.equal(await quiet(['--lint-only', '--config', config, '--lint', report, '--seed', '--dry-run']), 0);
  assert.equal(existsSync(kf), false);
  assert.equal(await quiet(['--lint-only', '--config', config, '--lint', report, '--seed']), 0);
  assert.ok(Array.isArray(JSON.parse(readFileSync(kf, 'utf8'))));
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
  assert.match(r.output, /3 required findings in 2 rules/);
  assert.match(r.output, /2 {2}image-alt/);
  assert.equal(r.seedEntries.length, 3);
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
  assert.equal(dry.seedEntries, undefined); // a dry run returns nothing to write
  assert.ok(real.seedEntries.length);
  assert.match(dry.output, /3 required findings in 2 rules/);
  assert.match(dry.output, /Flows:.*checkout 1.*home 2/s);
  assert.match(dry.output, /\nDRY RUN: 3 known failures would be seeded, nothing written\. .*dry\.json is unchanged\.\n$/);
  assert.match(real.output, /\nSEEDED: 3 known failures\.\n$/);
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
  const r = await runGate({ walk: walkOf([f('a'), f('b')]), knownFailures: [old], seed: { file, force: true, reason: 'seeded', ticket: '', today: '2026-11-26' } });
  const out = r.seedEntries;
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
  assert.match(r.output, /Gate could not finish: 2 problems/);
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
  writeFileSync(config, configWith({ docs: { rawOutput: join(dir, 'raw') }, gate: { knownFailures: join(dir, 'none.json') } }));
  const good = join(dir, 'good.json'), broken = join(dir, 'broken.json'), missing = join(dir, 'missing.json');
  writeFileSync(good, '[]');
  writeFileSync(broken, '{ not json');
  let out = '';
  const write = process.stdout.write;
  process.stdout.write = (s) => { out += s; return true; };
  let code;
  try { code = await main(['--lint-only', '--config', config, '--lint', broken, '--lint', good, '--lint', missing]); } finally { process.stdout.write = write; }
  assert.equal(code, 2);
  assert.match(out, /Gate could not finish: 2 problems\./);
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

test('a confirming walk that returns a plain array: unstable is listed and the gate passes', async () => {
  const r = await runGate({ walk: walkOf([f('flaky')]), confirm: async () => [res([])], knownFailures: [] });
  assert.equal(r.code, 0);
  assert.match(r.output, /Confirmed by a second walk of: sign-in/);
  assert.match(r.output, /Unstable[\s\S]*flaky/);
  assert.match(r.output, /^PASSED: /m);
  const hit = await runGate({ walk: walkOf([f('a')]), confirm: async () => [res([f('a')])], knownFailures: [] });
  assert.equal(hit.code, 1);
  assert.match(hit.output, /New required failures \(1\)/);
});

test('a confirming walk that returns { results, groups } is unwrapped the same way', async () => {
  const groups = [{ state: undefined, flows: ['sign-in'], count: 1 }];
  const r = await runGate({ walk: walked([res([f('flaky')])], groups), confirm: walked([res([])], groups), knownFailures: [] });
  assert.equal(r.code, 0);
  assert.match(r.output, /Unstable[\s\S]*flaky/);
  const hit = await runGate({ walk: walked([res([f('a')])], groups), confirm: walked([res([f('a')])], groups), knownFailures: [] });
  assert.equal(hit.code, 1);
  assert.match(hit.output, /New required failures \(1\)/);
});

test('a snapshot difference not seen again is unstable in the output; a missing snapshot fails with no second walk', async () => {
  const r = await runGate({ walk: walkOf([snap('s1')]), confirm: async () => [res([])], knownFailures: [] });
  assert.equal(r.code, 0);
  assert.match(r.output, /Unstable/);
  let walks = 0;
  const missing = { ...snap('m1'), rule: 'aria-snapshot-missing', message: 'No snapshot yet for "nav" (x.yml): run with --update-snapshots to write it.' };
  const m = await runGate({ walk: walkOf([missing]), confirm: async () => { walks++; return []; }, knownFailures: [] });
  assert.equal(m.code, 1);
  assert.equal(walks, 0);
  assert.match(m.output, /No snapshot yet/);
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

test('a real run overwrites the old result files; a dry run touches nothing under the gate folder', async () => {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-stale-'));
  const config = join(dir, 'a11y.config.json');
  const raw = join(dir, 'raw');
  writeFileSync(config, configWith({ docs: { rawOutput: raw }, gate: { knownFailures: join(dir, 'none.json') } }));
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

test('a flow missing from the second walk is a problem, never a pass', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), confirm: async () => [res([f('a')], 'other')], knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /no result for flow "sign-in"/);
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
  assert.deepEqual(r.seedEntries.map((e) => e.id), ['a']);
  assert.match(r.output, /1 ARIA snapshot difference was not seeded/);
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
  assert.match(r.output, /1 known failure uses a position or state selector/);
  assert.match(r.output, /day1 at sign-in \/ cp: li > \.tile/);
});

test('main reports every unusable lint report by path and exits 2', async () => {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-lint-'));
  const config = join(dir, 'a11y.config.json');
  writeFileSync(config, configWith({ docs: { rawOutput: join(dir, 'raw') }, gate: { knownFailures: join(dir, 'kf.json') } }));
  const good = join(dir, 'good.json'), bad = join(dir, 'bad.json'), missing = join(dir, 'missing.json'), shape = join(dir, 'shape.json');
  writeFileSync(good, '[]');
  writeFileSync(bad, '{not json');
  writeFileSync(shape, '{}');
  let out = '';
  const w = process.stdout.write;
  process.stdout.write = (c) => { out += c; return true; };
  let code;
  try { code = await main(['--lint-only', '--config', config, '--lint', good, '--lint', bad, '--lint', missing, '--lint', shape]); } finally { process.stdout.write = w; }
  assert.equal(code, 2);
  assert.match(out, /^Gate could not finish: 3 problems\.\n/);
  const lines = out.split('\n');
  assert.match(lines[1], new RegExp(`^  - ${bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: .*JSON`));
  assert.ok(lines[2].startsWith(`  - ${missing}: ENOENT`));
  assert.ok(lines[3].startsWith(`  - ${shape}: the lint report is not a list of file results`));
  assert.ok(!out.includes(good));
  assert.match(out, /Known failures were not compared, because of the problems above\.\nNo valid result, so the gate fails\. It never passes silently\.\nCOULD NOT FINISH: 3 problems\.\n/);
});

test('main exits 2 on an invalid config, naming every problem', async () => {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-invalid-'));
  const config = join(dir, 'a11y.config.json');
  writeFileSync(config, JSON.stringify({ ...JSON.parse(configWith({})), password: 'x', stack: { framework: 'react', lint: { tool: 'eslint' } } }));
  let err = '';
  const write = console.error;
  console.error = (s) => { err += `${s}\n`; };
  let code;
  try { code = await main(['--lint-only', '--config', config, '--lint', 'x.json']); } finally { console.error = write; }
  assert.equal(code, 2);
  assert.match(err, /^Gate could not run: .*is not valid:/);
  assert.match(err, /password/);
  assert.match(err, /\/stack\/lint.*command/);
});

test('the last line says PASSED, FAILED or COULD NOT FINISH, with the counts', async () => {
  const last = (r) => r.output.split('\n').filter((l) => /^(PASSED|FAILED|COULD NOT FINISH)/.test(l)).at(-1);
  const failed = await runGate({ walk: walkOf([f('a')]), knownFailures: [] });
  assert.match(last(failed), /^FAILED: 1 new, 0 stale, 0 snapshot, 0 known/);
  assert.match(failed.output, /not proof of accessibility\.\nFAILED: [^\n]*\n$/);
  assert.doesNotMatch(failed.output, /PASS:|FAIL:/);
  assert.match(last(await runGate({ walk: walkOf([]), knownFailures: [] })), /^PASSED: 0 new/);
  const stuck = await runGate({ walk: walkOf([f('a')]), confirm: async () => [res([f('a')], 'other')], knownFailures: [] });
  assert.match(last(stuck), /^COULD NOT FINISH: the second walk failed \(1 problem\)\.$/);
  const refused = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('a')], seed: { file: 'kf.json', reason: '', ticket: '', today: '2026-11-26' } });
  assert.match(last(refused), /^COULD NOT FINISH: not seeding, nothing was written \(1 existing entry\)\.$/);
});

test('a state that was not walked is one line, not a list of flows', async () => {
  const r = await runGate({
    walk: walked([res([], 'sign-in')], [{ state: undefined, flows: ['sign-in'], count: 1 }, { state: 'subscribed', flows: ['a', 'b', 'c', 'd'], count: 0, error: 'x' }, { state: 'late', flows: ['z'], count: 0, skipped: true }]),
    knownFailures: [],
  });
  assert.match(r.output, /^State subscribed: not walked, 4 flows$/m);
  assert.match(r.output, /^State late: not walked, 1 flow$/m);
  assert.doesNotMatch(r.output, /\(not walked\)/);
});

test('a flow with errors or no scan checkpoint says how to see it', async () => {
  const walk = async () => [{ flow: 'help', findings: [], checkpoints: [], errors: ['375px: click timeout'] }, { flow: 'cart', findings: [], checkpoints: [] }];
  const r = await runGate({ walk, knownFailures: [] });
  assert.match(r.output, /help: 375px: click timeout\n.*a11y walk --flow help.*evidence/);
  assert.match(r.output, /"cart" reached no scan checkpoint.*a11y walk --flow cart/);
});

test('every line carries a role set where it is built, and output is their plain text', async () => {
  const role = (r, start) => r.lines.find((l) => l.text.startsWith(start))?.role;
  const failed = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('gone')] });
  assert.equal(failed.output, linesText(failed.lines));
  assert.equal(role(failed, 'New required failures'), ROLES.FAIL);
  assert.equal(role(failed, '  - '), ROLES.PLAIN); // the problem under a fail heading is not the faintest text
  assert.equal(role(failed, 'Stale entries'), ROLES.FAIL);
  assert.equal(role(failed, 'Automated checks'), ROLES.DIM);
  assert.equal(role(failed, 'FAILED'), ROLES.FAIL);
  assert.equal(role(await runGate({ walk: walkOf([]), knownFailures: [] }), 'PASSED'), ROLES.PASS);
  const stuck = await runGate({ walk: walked([res([], 'x')], [{ state: 's', flows: ['x'], count: 0, error: 'boom' }]), knownFailures: [] });
  assert.equal(role(stuck, 'State s'), ROLES.HEADING);
  assert.equal(role(stuck, '  error: boom'), ROLES.FAIL);
  assert.equal(role(stuck, 'COULD NOT FINISH'), ROLES.FAIL);
  assert.equal(role(stuck, 'Known failures were not compared'), ROLES.PLAIN);
});

test('a seed run and a dry run end with a verdict line; a refused seed and a failed second walk carry counts', async () => {
  const last = (r) => { const { gap, ...l } = r.lines.at(-1); return l; };
  const seeded = await runGate({ walk: walkOf([f('a'), f('b')]), knownFailures: [], seed: { file: 'kf.json', reason: '', ticket: '', today: '2026-12-16' } });
  assert.deepEqual(last(seeded), { role: ROLES.PASS, text: 'SEEDED: 2 known failures.' });
  const dry = await runGate({ walk: walkOf([f('a')]), knownFailures: [], seed: { file: 'kf.json', dryRun: true, reason: '', ticket: '', today: '2026-12-16' } });
  assert.deepEqual(last(dry), { role: ROLES.PASS, text: 'DRY RUN: 1 known failure would be seeded, nothing written. kf.json is unchanged.' });
  const refused = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('a'), entry('b')], seed: { file: 'kf.json', reason: '', ticket: '', today: '2026-12-16' } });
  assert.equal(last(refused).text, 'COULD NOT FINISH: not seeding, nothing was written (2 existing entries).');
  const stuck = await runGate({ walk: walkOf([f('a')]), confirm: async () => [res([f('a')], 'other')], knownFailures: [] });
  assert.equal(last(stuck).text, 'COULD NOT FINISH: the second walk failed (1 problem).');
});

// Result readability: grouped volatile warnings, detail levels, blank lines between sections.
const POS = (n) => `li:nth-child(${n}) > a`;
const vol = (id, rule, flow, checkpoint, target = POS(2)) => ({ ...entry(id, flow), rule, checkpoint, target });
const judged = (kf, found = [], extra = {}) => runGate({ walk: async () => [...new Set(kf.map((e) => e.flow))].map((flow) => ({ flow, checkpoints: ['cp'], findings: found.filter((x) => x.flow === flow) })), knownFailures: kf, ...extra });
const textOf = (r, view) => linesText(r.lines, view);

test('volatile warnings are grouped by rule, most first then by name, with where they occur', async () => {
  const kf = [vol('a1', 'rule-b', 'home', 'top'), vol('a2', 'rule-b', 'home', 'top'), vol('a3', 'rule-b', 'home', 'top'),
    vol('b1', 'rule-a', 'cart', 'x'), vol('b2', 'rule-a', 'shop', 'y'),
    vol('c1', 'rule-c', 'cart', 'x'), vol('c2', 'rule-c', 'cart', 'z')];
  const found = kf.map((e) => ({ ...e, target: POS(5), severity: 'required', source: 'axe' }));
  const brief = textOf(await judged(kf, found), 'brief');
  assert.match(brief, /^7 known failures use a position or state selector, so a markup change can stop them matching:\n {2}- rule-b: 3 \(home \/ top\)\n {2}- rule-a: 2 \(cart, shop\)\n {2}- rule-c: 2 \(cart\)\n {2}Run with --verbose/m);
  assert.doesNotMatch(brief, /a1|nth-child/);
});

test('one volatile entry reads in the singular', async () => {
  const kf = [vol('a1', 'rule-a', 'home', 'top')];
  const r = await judged(kf, [{ ...kf[0], severity: 'required', source: 'axe' }]);
  assert.match(textOf(r, 'brief'), /^1 known failure uses a position or state selector, so a markup change can stop it matching:/m);
});

test('the full detail adds ids and selectors; the default detail adds the --verbose hint instead', async () => {
  const kf = [vol('a1', 'rule-a', 'home', 'top'), vol('a2', 'rule-a', 'home', 'top')];
  const r = await judged(kf, kf.map((e) => ({ ...e, severity: 'required', source: 'axe' })));
  assert.match(textOf(r, 'full'), /rule-a: 2 \(home \/ top\)\n {6}a1 at home \/ top: li > a\n {6}a2 at home \/ top: li > a\n/);
  assert.doesNotMatch(textOf(r, 'full'), /--verbose/);
  assert.equal(r.output, textOf(r, 'full'));
});

test('unstable lines drop the selector in the default detail', async () => {
  const flaky = { ...f('flaky'), rule: 'rule-a', target: 'button.go' };
  const r = await runGate({ walk: async () => [{ flow: 'sign-in', findings: [flaky], checkpoints: ['cp'] }], confirm: async () => [{ flow: 'sign-in', findings: [], checkpoints: ['cp'] }], knownFailures: [] });
  assert.match(textOf(r, 'brief'), /^ {2}- new rule-a at sign-in \/ cp$/m);
  assert.doesNotMatch(textOf(r, 'brief'), /button\.go/);
  assert.match(textOf(r, 'full'), /^ {2}- new rule-a at sign-in \/ cp: button\.go$/m);
});

test('sections are separated by one blank line; the closing sentence and the verdict stay together at the end', async () => {
  const kf = [vol('a1', 'rule-a', 'home', 'top')];
  const r = await judged(kf, [{ ...kf[0], severity: 'required', source: 'axe' }, f('n1', 'required', 'axe', 'home')]);
  for (const view of ['brief', 'full']) {
    const t = textOf(r, view);
    assert.doesNotMatch(t, /^\n|\n\n\n|\n\n$/);
    assert.match(t, /\(id n1\)\n\n1 known failure uses[^]*\n\nAutomated checks cover only part of the problem; this gate is not proof of accessibility\.\nFAILED: [^\n]*\n$/);
  }
});

test('main: stdout follows the level, result.txt always has the full detail and no colour', async () => {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-detail-'));
  const kf = join(dir, 'kf.json');
  const config = join(dir, 'a11y.config.json');
  writeFileSync(config, configWith({ docs: { rawOutput: join(dir, 'raw') }, gate: { knownFailures: kf } }));
  writeFileSync(kf, JSON.stringify([vol('a1', 'rule-a', 'static', 'cp'), vol('a2', 'rule-b', 'static', 'cp')]));
  const report = join(dir, 'lint.json');
  writeFileSync(report, '[]');
  const run = async (extra) => {
    let out = '';
    const stdout = { write: (t) => { out += t; return true; }, isTTY: false };
    await main(['--lint-only', '--config', config, '--lint', report, ...extra], { stdout, stderr: { write() {}, isTTY: false }, env: { FORCE_COLOR: '1' } });
    return { out, file: readFileSync(join(dir, 'raw', new Date().toISOString().slice(0, 10), 'gate', 'result.txt'), 'utf8') };
  };
  for (const extra of [[], ['--quiet']]) {
    const { out, file } = await run(extra);
    assert.match(out, /\x1b\[/); // stdout is coloured (FORCE_COLOR)
    assert.match(out, /Run with --verbose/);
    assert.doesNotMatch(out, /a1 at static/);
    assert.doesNotMatch(file, /\x1b\[/);
    assert.match(file, /a1 at static \/ cp: li > a/);
    assert.doesNotMatch(file, /--verbose/);
  }
  const { out, file } = await run(['--verbose']);
  assert.match(out, /a1 at static \/ cp: li > a/);
  assert.doesNotMatch(out, /Run with --verbose/);
  assert.match(file, /a1 at static \/ cp: li > a/);
});

test('the lint hint uses kit.source when set', () => {
  const sha = 'a'.repeat(40), source = 'git+https://git.example.com/team/a11y.git';
  const hint = lintMissing({ kit: { commit: sha, source }, stack: { lint: { tool: 'html-validate', command: '<a11y> html-validate .' } } }, []);
  assert.ok(hint.includes(`npx -y ${source}#${sha} a11y html-validate`));
});

// Report mode: no known-failures file on disk (knownFailures null), so nothing is compared.
const rf = (id, rule, severity = 'required') => ({ ...f(id, severity), rule, target: `#${id}` });
const last = (r) => r.lines.at(-1);

test('report mode: required findings are grouped by rule, FOUND is last, exit 1', async () => {
  const fs = [rf('a', 'image-alt'), rf('b', 'image-alt'), rf('c', 'label'), rf('d', 'color', 'recommended'), rf('e', 'x', 'needs-human')];
  const r = await runGate({ walk: walkOf(fs), knownFailures: null, knownFailuresPath: 'docs/kf.json' });
  assert.equal(r.code, 1);
  assert.match(r.output, /Found 3 required findings in 2 rules/);
  assert.ok(r.output.indexOf('image-alt: 2') < r.output.indexOf('label: 1'));
  assert.match(r.output, /Also found: 1 recommended, 1 needs-human/);
  assert.match(r.output, /No known-failures file at docs\/kf\.json.*--seed --dry-run.*--seed/);
  assert.match(last(r).text, /^FOUND: 3 required, 1 recommended, 0 optional, 1 needs-human/);
  assert.equal(last(r).role, ROLES.FAIL);
  assert.match(r.lines.at(-2).text, /not proof of accessibility/);
  assert.doesNotMatch(r.output, /Stale|New required failures|FAILED/);
});

test('report mode: ids and selectors only in the full view', async () => {
  const r = await runGate({ walk: walkOf([rf('abc', 'image-alt')]), knownFailures: null });
  assert.match(linesText(r.lines, 'full'), /abc at sign-in \/ cp: #abc/);
  assert.doesNotMatch(linesText(r.lines, 'brief'), /#abc/);
  assert.match(linesText(r.lines, 'brief'), /--verbose/);
});

test('report mode: nothing required is exit 0 and a pass-role verdict', async () => {
  const r = await runGate({ walk: walkOf([rf('d', 'color', 'optional')]), knownFailures: null });
  assert.equal(r.code, 0);
  assert.match(last(r).text, /^FOUND: 0 required, 0 recommended, 1 optional, 0 needs-human/);
  assert.equal(last(r).role, ROLES.PASS);
});

test('report mode: lint findings count, and there is no second walk', async () => {
  let walks = 0;
  const r = await runGate({ walk: walkOf([rf('a', 'r')]), lint: () => [{ ...f('l', 'required', 'lint', 'static'), rule: 'jsx-a11y/alt-text' }], confirm: async () => { walks++; return []; }, knownFailures: null });
  assert.equal(walks, 0);
  assert.equal(r.code, 1);
  assert.match(last(r).text, /^FOUND: 2 required/);
  assert.equal((await runGate({ lint: () => [], knownFailures: null })).code, 0);
});

test('report mode: a gate that could not finish is still exit 2', async () => {
  const r = await runGate({ walk: async () => { throw new Error('boom'); }, knownFailures: null });
  assert.equal(r.code, 2);
  assert.match(last(r).text, /^COULD NOT FINISH/);
});

test('with the file present (even an empty list) the ratchet is unchanged', async () => {
  const r = await runGate({ walk: walkOf([rf('a', 'r')]), knownFailures: [] });
  assert.match(last(r).text, /^FAILED: 1 new/);
});

test('seeding with no file still works', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const r = await runGate({ walk: walkOf([rf('a', 'r')]), knownFailures: null, seed: { file, reason: 'x', ticket: '', today: '2026-12-01' } });
  assert.equal(r.code, 0);
  assert.deepEqual(r.seedEntries.map((e) => e.id), ['a']);
  assert.match(last(r).text, /^SEEDED/);
});

test('no snapshot files: one line, no effect on the exit code, in report mode and with a file', async () => {
  const walk = async () => [{ flow: 'sign-in', findings: [], checkpoints: ['cp'], snapshots: [{ file: 'docs/a.yml', status: 'skipped' }, { file: 'docs/b.yml', status: 'skipped' }] }];
  for (const knownFailures of [null, []]) {
    const r = await runGate({ walk, knownFailures, snapshotsDir: 'docs/snaps' });
    assert.equal(r.code, 0);
    assert.equal(r.output.match(/No ARIA snapshots in docs\/snaps: snapshot compare skipped \(write them with --update-snapshots\)/g).length, 1);
    assert.doesNotMatch(r.output, /Snapshot skipped|No snapshot yet/);
  }
});

test('some snapshot files present: a missing one still fails, as before', async () => {
  const missing = { ...snap('m1'), rule: 'aria-snapshot-missing', message: 'No snapshot yet for "nav"' };
  const r = await runGate({ walk: async () => [{ flow: 'sign-in', findings: [missing], checkpoints: ['cp'], snapshots: [{ file: 'a.yml', status: 'same' }] }], knownFailures: [] });
  assert.equal(r.code, 1);
  assert.doesNotMatch(r.output, /compare skipped/);
});

test('main in report mode: exit codes and a plain, full result.txt', async () => {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-report-'));
  const raw = join(dir, 'raw');
  const kf = join(dir, 'kf.json');
  const config = join(dir, 'a11y.config.json');
  writeFileSync(config, configWith({ docs: { rawOutput: raw }, gate: { knownFailures: kf } }));
  const lint = (n) => { const p = join(dir, `lint${n}.json`); writeFileSync(p, JSON.stringify(n ? [{ filePath: '/x/a.jsx', messages: [{ ruleId: 'jsx-a11y/alt-text', severity: 2, line: 1, column: 1, message: 'm' }] }] : [])); return p; };
  let out = '';
  const io = { stdout: { write: (t) => { out += t; }, isTTY: false }, stderr: { write() {}, isTTY: false }, env: { FORCE_COLOR: '1' } };
  assert.equal(await main(['--lint-only', '--config', config, '--lint', lint(1)], io), 1);
  assert.match(out, /\x1b\[/); // stdout is coloured
  const day = new Date().toISOString().slice(0, 10);
  const text = readFileSync(join(raw, day, 'gate', 'result.txt'), 'utf8');
  assert.doesNotMatch(text, /\x1b\[/);
  assert.match(text, /^exit code 1\n/);
  assert.match(text, /jsx-a11y\/alt-text: 1/);
  assert.match(text, /at static \//);
  assert.match(text.trimEnd().split('\n').at(-1), /^FOUND: 1 required/);
  assert.equal(await main(['--lint-only', '--config', config, '--lint', lint(0)], io), 0);
  assert.equal(existsSync(kf), false);
});
