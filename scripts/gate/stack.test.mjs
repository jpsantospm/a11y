import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { managedStack, groupByState, stackFor, waitForUrl, withStack, walkPerState } from './stack.mjs';
import { runGate } from './gate.mjs';

const freePort = () => new Promise((res) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => res(port)); }); });
const up = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(1000) }); return true; } catch { return false; } };

// A mock that answers /health and /name with its own name, and an app whose page title is the name its mock gave it.
function fixture(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-stack-'));
  writeFileSync(join(dir, 'mock.mjs'), `import http from 'node:http'; const [port, name] = process.argv.slice(2);
http.createServer((q, r) => r.end(q.url === '/health' ? 'ok' : name)).listen(+port);`);
  writeFileSync(join(dir, 'app.mjs'), `import http from 'node:http';
http.createServer(async (q, r) => { const name = await (await fetch(process.env.MOCK_URL + '/name')).text(); r.setHeader('content-type', 'text/html'); r.end('<title>' + name + '</title>'); }).listen(+process.argv[2]);`);
  return dir;
}

// One mock port for every state (like a real project: `ready` is one URL), so a mock left running would block the next state.
async function setup() {
  const dir = fixture();
  const [mockPort, app] = [await freePort(), await freePort()];
  const mock = (name) => `node ${join(dir, 'mock.mjs')} ${mockPort} ${name}`;
  const config = {
    stack: { app: { start: `node ${join(dir, 'app.mjs')} ${app}`, baseUrl: `http://127.0.0.1:${app}/` },
      mockBackend: { start: mock('base'), ready: `http://127.0.0.1:${mockPort}/health`, env: { MOCK_URL: `http://127.0.0.1:${mockPort}` },
        states: { a: { start: mock('a'), env: { STATE: 'a' } }, b: { start: mock('b') } } } },
  };
  return { dir, config, urls: [`http://127.0.0.1:${mockPort}/health`, `http://127.0.0.1:${app}/`] };
}

const flow = (id, state) => ({ id, steps: [], ...(state ? { data: { state } } : {}) });

test('managed only when the config has stack.app.start and --no-stack is absent', () => {
  assert.equal(managedStack({ stack: { app: { start: 'x' } } }), true);
  assert.equal(managedStack({ stack: { app: { start: 'x' } } }, true), false);
  assert.equal(managedStack({ stack: { app: { baseUrl: 'x' } } }), false);
  assert.equal(managedStack({}), false);
});

test('groupByState keeps the order of first appearance; no state is the base group', () => {
  const g = groupByState([flow('x', 'b'), flow('y'), flow('z', 'b'), flow('w', 'a')]);
  assert.deepEqual(g.map((x) => [x.state, x.flows.map((f) => f.id)]), [['b', ['x', 'z']], [null, ['y']], ['a', ['w']]]);
});

test('stackFor: a state start replaces the base start, its env merges over mockBackend.env; an unknown state throws', () => {
  const config = { stack: { mockBackend: { start: 'base', env: { A: '1', B: '1' }, states: { s: { start: 'own', env: { B: '2' } }, t: {} } } } };
  assert.deepEqual(stackFor(config, null), { mockStart: 'base', appEnv: { A: '1', B: '1' } });
  assert.deepEqual(stackFor(config, 's'), { mockStart: 'own', appEnv: { A: '1', B: '2' } });
  assert.equal(stackFor(config, 't').mockStart, 'base');
  assert.throws(() => stackFor(config, 'nope'), /"nope".*mockBackend\.states/);
});

test('each state is walked against its own mock and app, then everything is stopped', async () => {
  const { dir, config, urls } = await setup();
  const seen = [];
  const walk = async (flows) => {
    const title = /<title>(.*)<\/title>/.exec(await (await fetch(config.stack.app.baseUrl)).text())[1];
    seen.push(title);
    return flows.map((f) => ({ flow: f.id, findings: [], checkpoints: ['cp'], title }));
  };
  const results = await walkPerState(config, [flow('one', 'a'), flow('two'), flow('three', 'b'), flow('four', 'a')], walk, { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  assert.deepEqual(seen, ['a', 'base', 'b']);
  assert.deepEqual(results.map((r) => [r.flow, r.title]), [['one', 'a'], ['four', 'a'], ['two', 'base'], ['three', 'b']]);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
  assert.ok(existsSync(join(dir, 'logs', 'a-app.log')) && existsSync(join(dir, 'logs', 'base-mock.log')));
});

test('merged results go through the gate as one verdict', async () => {
  const { dir, config } = await setup();
  const fnd = (flowId) => ({ id: flowId, flow: flowId, checkpoint: 'cp', rule: 'r', target: flowId, severity: 'required', source: 'axe' });
  const walk = async (flows) => flows.map((f) => ({ flow: f.id, findings: [fnd(f.id)], checkpoints: ['cp'] }));
  const r = await runGate({ walk: () => walkPerState(config, [flow('one', 'a'), flow('three', 'b')], walk, { logDir: join(dir, 'logs'), timeoutMs: 15000 }), knownFailures: [] });
  assert.equal(r.code, 1);
  assert.deepEqual(r.findings.map((x) => x.flow).sort(), ['one', 'three']);
});

test('an app that never answers: exit-2 problem names the state and the log, and the mock is stopped', async () => {
  const { dir, config, urls } = await setup();
  config.stack.app.start = 'echo boom-from-app; sleep 30';
  const r = await runGate({ walk: () => walkPerState(config, [flow('one', 'a')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 1500, stopMs: 1000 }), knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /data state "a": the app did not come up/);
  assert.ok(r.output.includes(join(dir, 'logs', 'a-app.log')));
  assert.match(readFileSync(join(dir, 'logs', 'a-app.log'), 'utf8'), /boom-from-app/);
  for (const u of urls) assert.equal(await up(u), false);
});

test('a state that is not in the config stops the run before anything starts', async () => {
  const { dir, config, urls } = await setup();
  await assert.rejects(walkPerState(config, [flow('one', 'zzz')], async () => [], { logDir: join(dir, 'logs') }), /"zzz"/);
  assert.equal(await up(urls[0]), false);
  assert.equal(existsSync(join(dir, 'logs')), false);
});

test('a failing app.setup command stops the run, naming the command and the log', async () => {
  const { dir, config } = await setup();
  config.stack.app.setup = ['echo first', 'echo nope >&2; exit 3'];
  await assert.rejects(walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs') }), /exit 3.*app-setup\.log/);
});

test('waitForUrl rejects a 500 and times out', async () => {
  const { createServer: http } = await import('node:http');
  const s = http((q, r) => { r.statusCode = 500; r.end(); });
  await new Promise((r) => s.listen(0, r));
  try { await assert.rejects(waitForUrl(`http://127.0.0.1:${s.address().port}/`, { timeoutMs: 600, intervalMs: 100 }), /answered 500/); } finally { s.close(); }
});
