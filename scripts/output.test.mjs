import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { useColor, styler, reporter, plural, LEVEL, levelOf, ROLES, resultLine, colorLines, linesText, openOutput } from './output.mjs';
import { fakeStream as stream } from './stream.test-helper.mjs';

test('useColor: TTY on, piped off', () => {
  assert.equal(useColor(stream(true), {}), true);
  assert.equal(useColor(stream(false), {}), false);
  assert.equal(useColor({ write() {} }, {}), false);
});

test('useColor: NO_COLOR turns a TTY off, empty value does not', () => {
  assert.equal(useColor(stream(true), { NO_COLOR: '1' }), false);
  assert.equal(useColor(stream(true), { NO_COLOR: '' }), true);
});

test('useColor: FORCE_COLOR turns piped on, 0 and empty do not', () => {
  assert.equal(useColor(stream(false), { FORCE_COLOR: '1' }), true);
  assert.equal(useColor(stream(false), { FORCE_COLOR: 'true' }), true);
  assert.equal(useColor(stream(false), { FORCE_COLOR: '0' }), false);
  assert.equal(useColor(stream(false), { FORCE_COLOR: '' }), false);
});

test('useColor: FORCE_COLOR wins over NO_COLOR, FORCE_COLOR=0 turns a TTY off', () => {
  assert.equal(useColor(stream(false), { FORCE_COLOR: '1', NO_COLOR: '1' }), true);
  assert.equal(useColor(stream(true), { FORCE_COLOR: '1', NO_COLOR: '1' }), true);
  assert.equal(useColor(stream(true), { FORCE_COLOR: '0' }), false);
  assert.equal(useColor(stream(true), { FORCE_COLOR: '0', NO_COLOR: '' }), false);
});

test('styler wraps with 16-colour codes when on, returns the text when off', () => {
  const on = styler(true);
  assert.equal(on.pass('ok'), '\x1b[32mok\x1b[39m');
  assert.equal(on.fail('no'), '\x1b[31mno\x1b[39m');
  assert.equal(on.warn('hm'), '\x1b[33mhm\x1b[39m');
  assert.equal(on.dim('d'), '\x1b[2md\x1b[22m');
  assert.equal(on.bold('b'), '\x1b[1mb\x1b[22m');
  const off = styler(false);
  for (const role of ['pass', 'fail', 'warn', 'dim', 'bold']) assert.equal(off[role]('x'), 'x');
});

test('plain step (not a TTY): lines only, no escape codes', () => {
  const s = stream(false);
  const r = reporter({ stream: s, env: {} });
  const a = r.step('Start');
  a.detail('extra');
  a.pass();
  r.step('Other').fail('Other failed');
  assert.equal(s.out, '  extra\n✓ Start\n✗ Other failed\n');
  assert.ok(!s.out.includes('\x1b'));
  assert.ok(!s.out.includes('\r'));
});

test('plain step with FORCE_COLOR is coloured but still has no cursor movement', () => {
  const s = stream(false);
  reporter({ stream: s, env: { FORCE_COLOR: '1' } }).step('Go').pass();
  assert.equal(s.out, '\x1b[32m✓\x1b[39m Go\n');
});

test('spinner step on a TTY redraws the line and resolves with ✓/✗', async () => {
  const s = stream(true);
  const r = reporter({ stream: s, env: { NO_COLOR: '1' }, interval: 5 });
  const a = r.step('Working');
  await new Promise((res) => setTimeout(res, 40));
  assert.match(s.out, /\r\x1b\[2K. Working/);
  a.detail('note');
  a.pass();
  const after = s.out;
  assert.ok(after.endsWith('\r\x1b[2K✓ Working\n'));
  assert.ok(after.includes('\r\x1b[2K  note\n'));
  await new Promise((res) => setTimeout(res, 30));
  assert.equal(s.out, after, 'timer stopped after resolve');
  const b = r.step('Bad');
  b.fail();
  assert.ok(s.out.endsWith('\r\x1b[2K✗ Bad\n'));
});

test('a process with a spinner step open on a TTY can still exit', () => {
  const code = `import { reporter } from './scripts/output.mjs';
    const out = { isTTY: true, write() { return true; } };
    reporter({ stream: out, env: {}, interval: 1000 }).step('open');`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 5000 });
  assert.equal(r.status, 0);
});

test('exiting with a spinner open clears the line; the handler is gone once the step resolves', () => {
  const proc = new EventEmitter();
  const s = stream(true);
  const r = reporter({ stream: s, env: {}, interval: 1000, proc });
  const a = r.step('open');
  assert.equal(proc.listenerCount('exit'), 1);
  const before = s.out;
  proc.emit('exit');
  assert.equal(s.out, `${before}\r\x1b[2K`);
  a.pass();
  assert.equal(proc.listenerCount('exit'), 0);
  r.step('plain-less quiet').fail();
  assert.equal(proc.listenerCount('exit'), 0);
  const p = reporter({ stream: stream(false), env: {}, proc });
  p.step('x');
  assert.equal(proc.listenerCount('exit'), 0, 'no listener without a live spinner');
});

test('LEVEL is a frozen const object and levelOf maps the flags to it', () => {
  assert.ok(Object.isFrozen(LEVEL));
  assert.deepEqual({ ...LEVEL }, { QUIET: 'quiet', DEFAULT: 'default', VERBOSE: 'verbose' });
  assert.equal(levelOf({ quiet: true, verbose: false }), LEVEL.QUIET);
  assert.equal(levelOf({ quiet: false, verbose: true }), LEVEL.VERBOSE);
  assert.equal(levelOf({ quiet: false, verbose: false }), LEVEL.DEFAULT);
  assert.equal(levelOf({ quiet: true, verbose: true }), null);
});

test('resolving twice prints once', () => {
  const s = stream(false);
  const a = reporter({ stream: s, env: {} }).step('x');
  a.pass();
  a.fail();
  assert.equal(s.out, '✓ x\n');
});

test('levels: quiet prints nothing', () => {
  const s = stream(true);
  const r = reporter({ stream: s, env: {}, level: LEVEL.QUIET });
  const a = r.step('x');
  a.detail('d');
  a.verbose('v');
  a.fail();
  r.verbose('v');
  r.info('i');
  assert.equal(s.out, '');
});

test('levels: verbose lines show only at verbose', () => {
  const def = stream(false);
  const d = reporter({ stream: def, env: {} });
  d.verbose('hidden');
  d.step('x').verbose('hidden too');
  assert.equal(def.out, '');
  const verb = stream(false);
  const v = reporter({ stream: verb, env: {}, level: LEVEL.VERBOSE });
  v.verbose('shown');
  const st = v.step('x');
  st.verbose('shown too');
  st.pass();
  assert.equal(verb.out, '  shown\n  shown too\n✓ x\n');
});

test('info prints a plain line at default and verbose', () => {
  const s = stream(false);
  reporter({ stream: s, env: {} }).info('hello');
  assert.equal(s.out, 'hello\n');
});

test('unknown level throws', () => {
  assert.throws(() => reporter({ stream: stream(false), env: {}, level: 'loud' }), /level/);
});

test('plural: one is singular, everything else plural, with an optional irregular form', () => {
  assert.equal(plural(1, 'problem'), '1 problem');
  assert.equal(plural(0, 'problem'), '0 problems');
  assert.equal(plural(2, 'entry', 'entries'), '2 entries');
});

test('colorLines styles each physical line by its role, not by its wording; PLAIN is left alone', () => {
  const style = { pass: (t) => `<p>${t}</p>`, fail: (t) => `<f>${t}</f>`, warn: (t) => `<w>${t}</w>`, dim: (t) => `<d>${t}</d>`, bold: (t) => `<b>${t}</b>` };
  const lines = [resultLine(ROLES.PASS, 'anything'), resultLine(ROLES.PLAIN, 'x\n  y'), resultLine(ROLES.DIM, 'PASSED'), resultLine(ROLES.HEADING, 'h'), resultLine(ROLES.FAIL, 'a\nb'), resultLine(ROLES.WARN, 'w')];
  assert.equal(colorLines(lines, style), '<p>anything</p>\nx\n  y\n<d>PASSED</d>\n<b>h</b>\n<f>a</f>\n<f>b</f>\n<w>w</w>\n');
  assert.equal(linesText(lines), 'anything\nx\n  y\nPASSED\nh\na\nb\nw\n');
  assert.equal(colorLines(lines, styler(false)), linesText(lines));
  assert.ok(Object.isFrozen(ROLES));
  assert.deepEqual(resultLine(ROLES.PASS, 't'), { role: 'pass', text: 't' });
});

test('openOutput: refuses --quiet with --verbose, --prune-snapshots alone, and --update-snapshots when CI is set', () => {
  const io = (env = {}) => ({ stdout: stream(), stderr: stream(), env });
  assert.match(openOutput({ quiet: true, verbose: true }, io()).refusal, /--quiet and --verbose cannot be used together/);
  assert.equal(openOutput({ 'prune-snapshots': true }, io()).refusal, '--prune-snapshots needs --update-snapshots');
  assert.match(openOutput({ 'update-snapshots': true }, io({ CI: 'true' })).refusal, /CI/);
  assert.equal(openOutput({ 'update-snapshots': true, 'prune-snapshots': true }, io()).refusal, undefined);
});

test('openOutput: the level, a reporter on stderr, and print to stdout in the level\'s view', () => {
  const stdout = stream(); const stderr = stream();
  const lines = [resultLine(ROLES.PLAIN, 'always'), resultLine(ROLES.PLAIN, 'detail', { view: 'full' }), resultLine(ROLES.PLAIN, 'short', { view: 'brief' })];
  const o = openOutput({ quiet: false, verbose: false }, { stdout, stderr, env: {} });
  assert.equal(o.level, LEVEL.DEFAULT);
  o.report.info('hello');
  assert.equal(stderr.out, 'hello\n');
  o.print(lines);
  assert.equal(stdout.out, 'always\ndetail\n');
  const v = openOutput({ verbose: true }, { stdout: stream(), stderr, env: {} });
  assert.equal(v.level, LEVEL.VERBOSE);
  v.print(lines, v.view);
  assert.equal(v.view, 'full');
  assert.equal(o.view, 'brief');
  assert.equal(openOutput({ quiet: true }, { stdout, stderr, env: {} }).level, LEVEL.QUIET);
});

test('openOutput: print colours with FORCE_COLOR', () => {
  const stdout = stream();
  openOutput({}, { stdout, stderr: stream(), env: { FORCE_COLOR: '1' } }).print([resultLine(ROLES.FAIL, 'bad')]);
  assert.equal(stdout.out, '\x1b[31mbad\x1b[39m\n');
});
