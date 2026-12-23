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

test('a scan the walk did not scroll is said above PASSED, one line per kind, at every level, with the same exit code', async () => {
  const notes = [{ kind: 'modal', checkpoint: 'cp', width: 390 }, { kind: 'modal', checkpoint: 'cp', width: 1280 }];
  const r = await runGate({ walk: async () => [{ flow: 'sign-in', findings: [], checkpoints: ['cp'], notes }], knownFailures: [] });
  assert.equal(r.code, 0);
  const line = 'warning: scroll: not scrolled, a modal dialog is open; content shown only on scroll is not scanned (2 scans): sign-in / cp (390, 1280px)';
  assert.deepEqual(r.lines.filter((l) => l.text.includes('scroll:')).map((l) => [l.text, l.view]), [[line, undefined]]); // no view: --quiet prints it too
  assert.ok(r.output.indexOf(line) < r.output.indexOf('PASSED'));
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
  const r = await runGate({ walk: walkOf([]), lint: () => read([f('l', 'required', 'lint', 'static')]), knownFailures: [] });
  assert.equal(r.code, 1);
});

test('the result says how many lint messages were skipped and for which plugins; nothing when none', async () => {
  const skipped = { count: 6, plugins: ['@next/next', 'react-hooks'] };
  const line = "Skipped 6 lint messages about rules from plugins this config doesn't load (@next/next, react-hooks).";
  const judged = await runGate({ lint: () => read([], skipped), knownFailures: [] });
  assert.equal(judged.code, 0);
  assert.ok(judged.output.split('\n').includes(line));
  assert.ok(judged.lines.some((l) => l.text === line && l.view === undefined)); // in every view, so --quiet prints it too
  assert.ok((await runGate({ lint: () => read([], skipped), knownFailures: null })).output.split('\n').includes(line)); // report mode
  assert.doesNotMatch((await runGate({ lint: () => read([]), knownFailures: [] })).output, /Skipped/);
  const core = (await runGate({ lint: () => read([], { count: 2, plugins: [] }), knownFailures: [] })).output;
  assert.ok(core.split('\n').includes("Skipped 2 lint messages about rules this config doesn't know."));
  assert.match((await runGate({ lint: () => read([], { count: 3, plugins: ['react-hooks'] }), knownFailures: [] })).output, /Skipped 3 lint messages about rules from plugins this config doesn't load \(react-hooks\)\./); // core and plugin together: the list stays
  assert.match((await runGate({ lint: () => read([], { count: 1, plugins: ['react-hooks'] }), knownFailures: [] })).output, /Skipped 1 lint message about/);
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

// A config with secretEnv, and the gate's stderr; `env` is the gate's injected environment.
async function gateEnvRun(extraArgs, env, appPatch = {}) {
  const { main } = await import('./gate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'gate-env-'));
  const config = join(dir, 'a11y.config.json');
  const base = exampleConfig();
  writeFileSync(config, JSON.stringify({ ...base, stack: { ...base.stack, lint: { tool: 'none' }, app: { ...base.stack.app, secretEnv: ['A11Y_TEST_SECRET', 'A11Y_TEST_OTHER'], ...appPatch } }, docs: { rawOutput: join(dir, 'raw') }, gate: { knownFailures: join(dir, 'kf.json') } }));
  const errors = []; const err = console.error; console.error = (m) => errors.push(m);
  let code;
  try { code = await main(['--config', config, ...extraArgs], { env, stdout: { write() {}, isTTY: false }, stderr: { write() {}, isTTY: false } }); } finally { console.error = err; }
  return { code, errors, raw: join(dir, 'raw') };
}

test('a managed gate stops before starting anything, listing every missing env name (valueEnv and secretEnv) in one message, no values', async () => {
  const r = await gateEnvRun([], { A11Y_TEST_OTHER: 'hunter2' });
  assert.equal(r.code, 2);
  assert.deepEqual(r.errors, ['Gate could not run: Environment variables not set: A11Y_PASSWORD, A11Y_TEST_SECRET, A11Y_USER']);
  assert.ok(!r.errors.join('').includes('hunter2'));
  assert.equal(existsSync(r.raw), false);
});

test('with --no-stack, secretEnv is not checked (a dev server reads its own env files); valueEnv still is', async () => {
  const r = await gateEnvRun(['--no-stack'], {});
  assert.equal(r.code, 2);
  assert.deepEqual(r.errors, ['Gate could not run: Environment variables not set: A11Y_PASSWORD, A11Y_USER']);
});

test('lint-only gate needs no walk', async () => {
  const r = await runGate({ lint: () => read([f('l', 'required', 'lint', 'static')]), knownFailures: [] });
  assert.equal(r.code, 1);
  assert.equal((await runGate({ lint: () => read([]), knownFailures: [entry('x', 'sign-in')] })).code, 0);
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
  assert.match(r.output, /a: `320px: timeout`/);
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

test('knownFailuresAt tells an absent file from another git failure', async () => {
  const { knownFailuresAt } = await import('./gate.mjs');
  const err = (stderr) => () => { throw Object.assign(new Error('x'), { stderr }); };
  assert.equal(knownFailuresAt('r', 'p', err("fatal: path 'p' does not exist in 'r'")), null);
  assert.equal(knownFailuresAt('r', 'p', err('fatal: bad revision')), 'failed');
  assert.deepEqual(knownFailuresAt('r', 'p', () => '[{"id":"a"}]'), [{ id: 'a' }]);
});

const read = (findings, skipped = { count: 0, plugins: [] }) => ({ findings, skipped });
const lintProblems = (...problems) => () => { throw Object.assign(new Error(problems.join('; ')), { problems }); };

test('a lint fatal and a walk error are both reported, exit 2', async () => {
  const walk = async () => [{ flow: 'help', findings: [], checkpoints: [], errors: ['locator.click timeout'] }];
  const r = await runGate({ walk, lint: lintProblems('Help.jsx: Parsing error (the file could not be linted)'), knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /Gate could not finish: 2 problems/);
  assert.match(r.output, /^ {2}- help: `locator\.click timeout`$/m);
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
  assert.match(hint, new RegExp(`npx -y github:premium-minds/a11y#${sha} a11y html-validate`));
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

test('a snapshot difference not seen again is unstable in the output', async () => {
  const r = await runGate({ walk: walkOf([snap('s1')]), confirm: async () => [res([])], knownFailures: [] });
  assert.equal(r.code, 0);
  assert.match(r.output, /Unstable/);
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
  assert.match(r.output, /Gate could not finish: the second walk \(sign-in\) failed\.\n  - no result for flow "sign-in"/);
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

test('--seed does not seed snapshot differences and says so', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const r = await runGate({ walk: walkOf([f('a'), snap('s1')]), knownFailures: [], seed: { file, reason: 'x', ticket: '', today: '2026-11-28' } });
  assert.equal(r.code, 0);
  assert.deepEqual(r.seedEntries.map((e) => e.id), ['a']);
  assert.match(r.output, /1 ARIA snapshot difference was not seeded/);
});

test('a known failure with a position/state selector matches across days and warns', async () => {
  const t = (s) => `li${s} > .tile`;
  const fnd = { ...f('day2'), target: t(':nth-child(6)') };
  const known = { ...entry('day1'), target: t('[aria-current="date"]') };
  const r = await runGate({ walk: walkOf([fnd]), knownFailures: [known] });
  assert.equal(r.code, 0);
  assert.match(r.output, /1 known failure uses a position or state selector/);
  assert.match(r.output, /day1 at sign-in \/ cp: `li > \.tile`/);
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

test('every context key reaches the result text', async () => {
  const walk = async () => [{ flow: 'sign-in', findings: [], checkpoints: ['cp'], orphans: ['docs/old.aria.yml'], snapshots: [{ file: 'a.aria.yml', status: 'created' }, { file: 'b.aria.yml', status: 'skipped' }] }];
  const out = (await runGate({ walk, knownFailures: [entry('a'), entry('x', 'later')], updateSnapshots: true, snapshotsDir: 'docs/snaps', baseRef: 'origin/main', baseKnown: [], configFlows: ['sign-in'], knownFailuresPath: 'unused.json' })).output;
  assert.match(out, /Orphan snapshot files \(1\)[\s\S]*docs\/old\.aria\.yml/);
  assert.match(out, /Snapshots: 1 created, 0 updated, 0 pruned, 0 unchanged\./);
  assert.match(out, /No ARIA snapshots in docs\/snaps/);
  assert.match(out, /Added to known failures since origin\/main: 2/);
  assert.match(out, /Not judged in this run: 1 entry \(0 from flows not walked, 1 from flows not in the config\)/);
  assert.match((await runGate({ walk, knownFailures: null, knownFailuresPath: 'docs/kf.json' })).output, /No known-failures file at docs\/kf\.json/);
  assert.doesNotMatch(out, /Lint only/);
  assert.match((await runGate({ lint: () => read([]), knownFailures: [] })).output, /^Lint only: the browser walk was not run\.$/m);
  assert.match((await runGate({ walk: walkOf([f('n')]), knownFailures: [], newEntriesPath: 'out/new.json' })).output, /Paste-ready entries for the new findings \(fill in each reason\): out\/new\.json/);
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

// Known failures that match on a position or state selector
const POS = (n) => `li:nth-child(${n}) > a`;
const vol = (id, rule, flow, checkpoint, target = POS(2)) => ({ ...entry(id, flow), rule, checkpoint, target });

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
    assert.match(file, /a1 at static \/ cp: `li > a`/);
    assert.doesNotMatch(file, /--verbose/);
  }
  const { out, file } = await run(['--verbose']);
  assert.match(out, /a1 at static \/ cp: `li > a`/);
  assert.doesNotMatch(out, /Run with --verbose/);
  assert.match(file, /a1 at static \/ cp: `li > a`/);
});

test('the lint hint uses kit.source when set', () => {
  const sha = 'a'.repeat(40), source = 'git+https://git.example.com/team/a11y.git';
  const hint = lintMissing({ kit: { commit: sha, source }, stack: { lint: { tool: 'html-validate', command: '<a11y> html-validate .' } } }, []);
  assert.ok(hint.includes(`npx -y ${source}#${sha} a11y html-validate`));
});

// Report mode: no known-failures file on disk (knownFailures null), so nothing is compared.
const rf = (id, rule, severity = 'required') => ({ ...f(id, severity), rule, target: `#${id}` });
const last = (r) => r.lines.at(-1);

test('report mode: lint findings count, and there is no second walk', async () => {
  let walks = 0;
  const r = await runGate({ walk: walkOf([rf('a', 'r')]), lint: () => read([{ ...f('l', 'required', 'lint', 'static'), rule: 'jsx-a11y/alt-text' }]), confirm: async () => { walks++; return []; }, knownFailures: null });
  assert.equal(walks, 0);
  assert.equal(r.code, 1);
  assert.match(last(r).text, /^FOUND: 2 required/);
  assert.equal((await runGate({ lint: () => read([]), knownFailures: null })).code, 0);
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

test('some snapshot files present: a missing one is an info line, not a failure', async () => {
  const r = await runGate({ walk: async () => [{ flow: 'sign-in', findings: [], checkpoints: ['cp'], snapshots: [{ file: 'a.aria.yml', status: 'same' }, { file: 'b.aria.yml', status: 'missing' }] }], knownFailures: [] });
  assert.equal(r.code, 0);
  assert.match(r.output, /1 ARIA snapshot has no baseline: run with --update-snapshots to create it\./);
  assert.doesNotMatch(r.output, /compare skipped|Snapshot missing/);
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

test('stack warnings from the walk are result lines, on a pass and on a problem, and in the output text', async () => {
  const warnings = ['.env.local sets BACKEND_URL, also in stack.mockBackend.env: check that the app talks to the mock'];
  const ok = await runGate({ walk: async () => ({ results: [{ flow: 'x', findings: [], checkpoints: ['cp'] }], groups: [], warnings }), knownFailures: [] });
  assert.equal(ok.code, 0);
  assert.ok(ok.lines.some((l) => l.role === ROLES.WARN && l.text === `warning: ${warnings[0]}`));
  assert.match(ok.output, /^warning: \.env\.local sets BACKEND_URL/m);
  const bad = await runGate({ walk: async () => ({ results: [{ flow: 'x', findings: [], checkpoints: ['cp'], errors: ['boom'] }], groups: [], warnings }), knownFailures: [] });
  assert.equal(bad.code, 2);
  assert.match(bad.output, /^warning: \.env\.local sets BACKEND_URL/m);
  assert.doesNotMatch((await runGate({ walk: walkOf([]), knownFailures: [] })).output, /warning:/);
});
