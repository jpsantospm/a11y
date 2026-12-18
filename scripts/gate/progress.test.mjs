import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createHttp } from 'node:http';
import { exampleConfig } from '../config.test-helper.mjs';
import { main } from './gate.mjs';
import { fakeStream } from '../stream.test-helper.mjs';
import { portPool, reap } from './stack-fixture.test-helper.mjs';

const freePort = portPool(25000, 30000);
const PAGE = '<html lang="en"><head><title>t</title></head><body><main><h1>Hi</h1></main></body></html>';
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

let skip = false;
before(async () => {
  try { await (await chromium.launch()).close(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; }
});

// A project with a managed stack (mock on /health, app on any path), one flow, one width.
async function project(t, { appStart, knownFailures = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-progress-'));
  t.after(() => reap(dir)); // the stack's groups are stopped by the gate; this catches what a failing test would leave
  writeFileSync(join(dir, 'mock.mjs'), `import http from 'node:http'; http.createServer((q, r) => r.end('ok')).listen(+process.argv[2]);`);
  writeFileSync(join(dir, 'app.mjs'), `import http from 'node:http'; http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(${JSON.stringify(PAGE)}); }).listen(+process.argv[2]);`);
  const [mock, app] = [await freePort(), await freePort()];
  const ex = exampleConfig();
  const { clock, ...stack } = ex.stack;
  const raw = join(dir, 'raw');
  const kf = join(dir, 'known.json');
  writeFileSync(kf, JSON.stringify(knownFailures));
  const config = join(dir, 'a11y.config.json');
  const baseUrl = `http://127.0.0.1:${app}/`;
  const ready = `http://127.0.0.1:${mock}/health`;
  writeFileSync(config, JSON.stringify({ ...ex, widths: [320], docs: { ...ex.docs, rawOutput: raw }, gate: { ...ex.gate, knownFailures: kf },
    stack: { ...stack, lint: { tool: 'none' }, app: { start: appStart ?? `node ${join(dir, 'app.mjs')} ${app}`, baseUrl, setup: ['true'] }, mockBackend: { start: `node ${join(dir, 'mock.mjs')} ${mock}`, ready, env: {} } },
    flows: [{ id: 'home', story: 's', priority: 'main', steps: [{ goto: '/' }, { scan: 'page' }] }] }));
  const gateDir = () => join(raw, readdirSync(raw)[0], 'gate');
  return { dir, config, baseUrl, ready, gateDir };
}

const run = async (p, flags = [], env = {}) => {
  const [stdout, stderr] = [fakeStream(), fakeStream()];
  const code = await main(['--config', p.config, '--flows', 'all', ...flags], { stdout, stderr, env });
  return { code, stdout: stdout.out, stderr: stderr.out };
};

test('managed stack: progress on stderr in order, the result alone on stdout', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run(await project(t));
  assert.equal(r.code, 0, r.stderr + r.stdout);
  assert.equal(r.stderr, '✓ run app setup\n✓ start mock (base)\n✓ start app (base)\n✓ stack ready (base)\n✓ home @ 320px\n✓ stop stack (base)\n');
  assert.match(r.stdout, /\nPASSED: /);
  assert.doesNotMatch(r.stdout, /start mock|stop stack|home @/);
});

test('--no-stack: only the walk is shown, nothing is started or stopped', async (t) => {
  if (skip) return t.skip(skip);
  const p = await project(t);
  const servers = [new URL(p.baseUrl).port, new URL(p.ready).port].map((port) => createHttp((q, r) => { r.setHeader('content-type', 'text/html'); r.end(PAGE); }).listen(+port, '127.0.0.1'));
  await Promise.all(servers.map((s) => new Promise((r) => s.once('listening', r))));
  try {
    const r = await run(p, ['--no-stack']);
    assert.equal(r.stderr, '✓ home @ 320px\n');
    assert.equal(r.code, 0);
  } finally { servers.forEach((s) => s.close()); }
});

test('a failed app start still says it stopped what it started', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run(await project(t, { appStart: 'exit 1' }));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, '✓ run app setup\n✓ start mock (base)\n✗ start app (base)\n✓ stop stack (base)\n');
  assert.match(r.stdout, /COULD NOT FINISH/);
});

test('a second walk is announced before it runs', async (t) => {
  if (skip) return t.skip(skip);
  const entry = { id: 'gone', rule: 'image-alt', flow: 'home', checkpoint: 'page', target: 'img', reason: 'r', ticket: '' };
  const r = await run(await project(t, { knownFailures: [entry] }));
  assert.equal(r.code, 1);
  assert.match(r.stderr, /✓ home @ 320px\n✓ stop stack \(base\)\nWalking again to confirm: home\n✓ start mock \(base\)\n✓ start app \(base\)\n✓ stack ready \(base\)\n✓ home @ 320px\n✓ stop stack \(base\)\n$/);
});

test('--quiet prints no progress; --verbose adds urls, logs and timings; both together is exit 2', async (t) => {
  if (skip) return t.skip(skip);
  const p = await project(t);
  const q = await run(p, ['--quiet']);
  assert.equal(q.stderr, '');
  assert.match(q.stdout, /PASSED/);
  const v = await run(p, ['--verbose']);
  assert.match(v.stderr, new RegExp(escaped(p.baseUrl)));
  assert.ok(v.stderr.includes(p.ready));
  assert.match(v.stderr, /app-setup\.log/);
  assert.match(v.stderr, /base-app\.log/);
  assert.match(v.stderr, /^ {2}\d+ ms$/m);
  assert.doesNotMatch(v.stdout, /\d+ ms|\.log/);
  const err = t.mock.method(console, 'error', () => {});
  assert.equal((await run(p, ['--quiet', '--verbose'])).code, 2);
  assert.deepEqual(err.mock.calls.map((c) => c.arguments[0]), ['Gate could not run: --quiet and --verbose cannot be used together']);
});

test('colour follows each stream; result.txt is never coloured', async (t) => {
  const p = await project(t);
  const lint = join(p.dir, 'lint.json');
  writeFileSync(lint, '[]');
  const flags = ['--lint-only', '--lint', lint];
  const on = await run(p, flags, { FORCE_COLOR: '1' });
  assert.match(on.stdout, /\x1b\[32mPASSED/);
  assert.equal(readFileSync(join(p.gateDir(), 'result.txt'), 'utf8').includes('\x1b'), false);
  const plain = await run(p, flags, {});
  assert.doesNotMatch(plain.stdout, /\x1b/);
  assert.equal(readFileSync(join(p.gateDir(), 'result.txt'), 'utf8'), `exit code 0\n${plain.stdout}`);
  assert.equal(on.stdout.replace(/\x1b\[\d+m/g, ''), plain.stdout);
});

test('stackProgress ignores an unknown step and fails an open step when the stop begins', async () => {
  const { stackProgress } = await import('./progress.mjs');
  const calls = [];
  const report = { step: (t) => ({ pass: () => calls.push(`pass ${t}`), fail: () => calls.push(`fail ${t}`), verbose() {} }) };
  const on = stackProgress(report);
  on({ step: 'nope', status: 'start' });
  on({ step: 'app', status: 'start', state: 'base' });
  on({ step: 'stop', status: 'start', state: 'base' });
  on({ step: 'app', status: 'fail', state: 'base' }); // late event of the step the stop already failed
  on({ step: 'stop', status: 'ok', state: 'base' });
  assert.deepEqual(calls, ['fail start app (base)', 'pass stop stack (base)']);
});

test('the verdict is the last line of stdout, also when new entries were written', async (t) => {
  const p = await project(t);
  const lint = join(p.dir, 'lint.json');
  writeFileSync(lint, JSON.stringify([{ filePath: 'a.html', messages: [{ ruleId: 'jsx-a11y/alt-text', severity: 2, message: 'm', line: 1, column: 1 }] }]));
  const r = await run(p, ['--lint-only', '--lint', lint]);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.match(lines.at(-1), /^FAILED: /);
  assert.ok(lines.some((l) => l.startsWith('Paste-ready entries for the new findings')));
  const file = readFileSync(join(p.gateDir(), 'result.txt'), 'utf8');
  assert.equal(file, `exit code 1\n${r.stdout}`);
});
