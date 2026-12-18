import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { managedStack, groupByState, stackFor, waitForUrl, walkPerState, runSetup, STACK_STEP, STACK_STATUS } from './stack.mjs';

const freePort = () => new Promise((res) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => res(port)); }); });
const up = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(1000) }); return true; } catch { return false; } };

// A mock that answers /health and /name with its own name, and an app whose page title is the name its mock gave it.
function fixture() {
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
  const { results, groups } = await walkPerState(config, [flow('one', 'a'), flow('two'), flow('three', 'b'), flow('four', 'a')], walk, { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  assert.deepEqual(seen, ['a', 'base', 'b']);
  assert.deepEqual(groups, [{ state: 'a', flows: ['one', 'four'], count: 2 }, { state: null, flows: ['two'], count: 1 }, { state: 'b', flows: ['three'], count: 1 }]);
  assert.deepEqual(results.map((r) => [r.flow, r.title]), [['one', 'a'], ['four', 'a'], ['two', 'base'], ['three', 'b']]);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
  assert.ok(existsSync(join(dir, 'logs', 'a-app.log')) && existsSync(join(dir, 'logs', 'base-mock.log')));
});

test('an app that never answers: the group gets an error naming the state and the log, and the mock is stopped', async () => {
  const { dir, config, urls } = await setup();
  config.stack.app.start = 'echo boom-from-app; sleep 30';
  const { results, groups } = await walkPerState(config, [flow('one', 'a')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 1500, stopMs: 1000 });
  assert.deepEqual(results, []);
  assert.match(groups[0].error, /data state "a": the app did not come up/);
  assert.ok(groups[0].error.includes(join(dir, 'logs', 'a-app.log')));
  assert.match(groups[0].error, /Open the log and check stack\.app\.start in the config/);
  assert.match(readFileSync(join(dir, 'logs', 'a-app.log'), 'utf8'), /boom-from-app/);
  for (const u of urls) assert.equal(await up(u), false);
});

test('a group error keeps earlier groups and starts no further group', async () => {
  const { dir, config } = await setup();
  const walk = async (flows) => { if (flows[0].id === 'two') throw new Error('walk blew up'); return flows.map((f) => ({ flow: f.id })); };
  const { results, groups } = await walkPerState(config, [flow('one', 'a'), flow('two', 'b'), flow('three')], walk, { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  assert.deepEqual(results, [{ flow: 'one' }]);
  assert.deepEqual(groups.map((g) => [g.state, g.count, !!g.error, !!g.skipped]), [['a', 1, false, false], ['b', 0, true, false], [null, 0, false, true]]);
  assert.match(groups[1].error, /data state "b": walk blew up/);
});

test('something already serving the app url fails the group instead of walking the wrong server', async () => {
  const { createServer: http } = await import('node:http');
  const { dir, config, urls } = await setup();
  const s = http((q, r) => r.end('other app'));
  await new Promise((r) => s.listen(+new URL(urls[1]).port, '127.0.0.1', r));
  try {
    let walked = false;
    const { groups } = await walkPerState(config, [flow('one', 'a')], async () => { walked = true; return []; }, { logDir: join(dir, 'logs'), timeoutMs: 3000 });
    assert.match(groups[0].error, /already serving .*lsof -i :\d+.*a11y stop <group id>.*a11y-kit-proc.*--no-stack/);
    assert.equal(walked, false);
    assert.equal(await up(urls[0]), false);
  } finally { s.close(); }
});

test('an app that exits early fails the group at once, naming the log', async () => {
  const { dir, config } = await setup();
  config.stack.app.start = 'echo dying; exit 1';
  const t = Date.now();
  const { groups } = await walkPerState(config, [flow('one', 'a')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 60000 });
  assert.ok(Date.now() - t < 20000);
  assert.match(groups[0].error, /process exited.*a-app\.log/);
});

test('a managed stack without stack.app.baseUrl is an error up front', async () => {
  const { dir, config, urls } = await setup();
  delete config.stack.app.baseUrl;
  await assert.rejects(walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs') }), /stack\.app\.baseUrl/);
  assert.equal(await up(urls[0]), false);
});

test('state names are safe in log file names', async () => {
  const { dir, config } = await setup();
  config.stack.mockBackend.states['we ird/x'] = {};
  await walkPerState(config, [flow('one', 'we ird/x')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  assert.ok(existsSync(join(dir, 'logs', 'we-ird-x-app.log')));
});


test('SIGTERM while the stack starts stops the groups already started', async () => {
  const { dir, config, urls } = await setup();
  const script = join(dir, 'run.mjs');
  writeFileSync(script, `import { walkPerState } from ${JSON.stringify(new URL('./stack.mjs', import.meta.url).href)};
const config = JSON.parse(process.argv[2]);
await walkPerState(config, [{ id: 'x', steps: [] }], async () => [], { logDir: process.argv[3], timeoutMs: 30000 });`);
  const child = spawn(process.execPath, [script, JSON.stringify(config), join(dir, 'logs')], { stdio: 'ignore' });
  const exited = new Promise((r) => child.once('close', r));
  for (let i = 0; i < 100 && !(await up(urls[0])); i++) await new Promise((r) => setTimeout(r, 100));
  child.kill('SIGTERM');
  assert.equal(await exited, 143);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
});

test('a state that is not in the config stops the run before anything starts', async () => {
  const { dir, config, urls } = await setup();
  await assert.rejects(walkPerState(config, [flow('one', 'zzz')], async () => [], { logDir: join(dir, 'logs') }), /"zzz"/);
  assert.equal(await up(urls[0]), false);
  assert.equal(existsSync(join(dir, 'logs')), false);
});

test('stackFor: app.env, then mockBackend.env, then the state env; later wins; works without a mock', () => {
  const config = { stack: { app: { env: { A: 'app', B: 'app', C: 'app', D: 'app' } }, mockBackend: { start: 'm', env: { B: 'mock', C: 'mock', D: 'mock' }, states: { s: { env: { C: 'state', D: 'state' } } } } } };
  assert.deepEqual(stackFor(config, null).appEnv, { A: 'app', B: 'mock', C: 'mock', D: 'mock' });
  assert.deepEqual(stackFor(config, 's').appEnv, { A: 'app', B: 'mock', C: 'state', D: 'state' });
  assert.deepEqual(stackFor({ stack: { app: { env: { A: '1' } } } }, null), { mockStart: undefined, appEnv: { A: '1' } });
});

test('the app and the setup commands get the same env: process, app.env, mockBackend.env, state env', async () => {
  const { dir, config } = await setup();
  process.env.A11Y_TEST_LAYER = 'process';
  try {
    config.stack.app.env = { A11Y_TEST_LAYER: 'app', A11Y_TEST_APP: 'app' };
    config.stack.app.setup = [`echo "$A11Y_TEST_LAYER $A11Y_TEST_APP" > ${join(dir, 'setup-env.txt')}`];
    await runSetup(config, { logDir: join(dir, 'logs') });
    assert.equal(readFileSync(join(dir, 'setup-env.txt'), 'utf8'), 'app app\n'); // app.env over the process env
    config.stack.mockBackend.env.A11Y_TEST_LAYER = 'mock';
    await runSetup(config, { logDir: join(dir, 'logs') });
    assert.equal(readFileSync(join(dir, 'setup-env.txt'), 'utf8'), 'mock app\n'); // mockBackend.env over app.env
  } finally { delete process.env.A11Y_TEST_LAYER; }
});

test('a failing app.setup command stops the run, naming the command and the log', async () => {
  const { dir, config } = await setup();
  config.stack.app.setup = ['echo first', 'echo nope >&2; exit 3'];
  await assert.rejects(walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs') }), /exit 3.*app-setup\.log/);
});

test('app.setup does not block the event loop, and a timeout kills the command', async () => {
  const { dir, config } = await setup();
  const logDir = join(dir, 'logs');
  config.stack.app.setup = ['sleep 0.5'];
  let ticks = 0;
  const t = setInterval(() => ticks++, 25);
  try { await runSetup(config, { logDir }); } finally { clearInterval(t); }
  assert.ok(ticks >= 8, `the loop ticked ${ticks} times during setup`);
  config.stack.app.setup = ['sleep 5'];
  const t0 = Date.now();
  await assert.rejects(runSetup(config, { logDir, timeoutMs: 200 }), /timed out.*app-setup\.log/);
  assert.ok(Date.now() - t0 < 3000);
});

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitFor = async (fn) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error('timed out waiting'); };
const readPid = (file) => () => { try { return Number(readFileSync(file, 'utf8')) || null; } catch { return null; } };

test('a setup timeout kills the command\'s whole process group', async () => {
  const { dir, config } = await setup();
  const pidFile = join(dir, 'pid');
  config.stack.app.setup = [`sleep 30 & echo $! > ${pidFile}; wait`];
  await assert.rejects(runSetup(config, { logDir: join(dir, 'logs'), timeoutMs: 500 }), /timed out/);
  const pid = readPid(pidFile)();
  await waitFor(() => !alive(pid));
});

test('SIGINT during app setup kills the setup, reports the step failed and exits 130', async () => {
  // the process.emit calls are safe: node --test runs each file in its own process
  const { dir, config } = await setup();
  const pidFile = join(dir, 'pid');
  config.stack.app.setup = [`sleep 30 & echo $! > ${pidFile}; wait`];
  const events = [];
  let exit;
  const exited = new Promise((r) => { exit = r; });
  const run = runSetup(config, { logDir: join(dir, 'logs'), onEvent: (e) => events.push(e), exit }).catch(() => {});
  const pid = await waitFor(readPid(pidFile));
  process.emit('SIGINT');
  process.emit('SIGINT'); // a repeat is swallowed
  assert.equal(await exited, 130);
  await waitFor(() => !alive(pid));
  await run;
  assert.deepEqual(events.map((e) => [e.step, e.status]), [['setup', 'start'], ['setup', 'fail']]);
});

test('a real SIGINT during app setup exits the process with 130', async (t) => {
  const { dir, config } = await setup();
  const pidFile = join(dir, 'pid');
  config.stack.app.setup = [`sleep 30 & echo $! > ${pidFile}; wait`];
  const script = join(dir, 'setup-run.mjs');
  writeFileSync(script, `import { runSetup } from ${JSON.stringify(new URL('./stack.mjs', import.meta.url).href)};
await runSetup(${JSON.stringify(config)}, { logDir: ${JSON.stringify(join(dir, 'logs'))} });`);
  const p = spawn(process.execPath, [script], { stdio: 'ignore' });
  let pid;
  t.after(() => { p.kill('SIGKILL'); if (pid) try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } });
  const exited = new Promise((r) => p.once('close', (code) => r(code)));
  pid = await waitFor(readPid(pidFile));
  p.kill('SIGINT');
  assert.equal(await exited, 130);
  await waitFor(() => !alive(pid));
});

test('the stack events use the exported step and status names', () => {
  assert.deepEqual(Object.values(STACK_STEP), ['setup', 'mock', 'app', 'ready', 'stop']);
  assert.deepEqual(Object.values(STACK_STATUS), ['start', 'ok', 'fail']);
  assert.ok(Object.isFrozen(STACK_STEP) && Object.isFrozen(STACK_STATUS));
});

test('waitForUrl rejects a 500 and times out', async () => {
  const { createServer: http } = await import('node:http');
  const s = http((q, r) => { r.statusCode = 500; r.end(); });
  await new Promise((r) => s.listen(0, r));
  try { await assert.rejects(waitForUrl(`http://127.0.0.1:${s.address().port}/`, { timeoutMs: 600, intervalMs: 100 }), /answered 500/); } finally { s.close(); }
});

test('two SIGINTs in quick succession still stop everything that was started', async () => {
  const { dir, config, urls } = await setup();
  const script = join(dir, 'run2.mjs');
  writeFileSync(script, `import { walkPerState } from ${JSON.stringify(new URL('./stack.mjs', import.meta.url).href)};
const config = JSON.parse(process.argv[2]);
await walkPerState(config, [{ id: 'x', steps: [] }], async () => new Promise(() => {}), { logDir: process.argv[3], timeoutMs: 30000 });`);
  const child = spawn(process.execPath, [script, JSON.stringify(config), join(dir, 'logs')], { stdio: 'ignore' });
  const exited = new Promise((r) => child.once('close', r));
  for (let i = 0; i < 100 && !(await up(urls[1])); i++) await new Promise((r) => setTimeout(r, 100));
  child.kill('SIGINT'); child.kill('SIGINT');
  assert.equal(await exited, 130);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
});

test('setup: false skips stack.app.setup', async () => {
  const { dir, config } = await setup();
  const marker = join(dir, 'setup-ran');
  config.stack.app.setup = [`touch ${marker}`];
  await walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 15000, setup: false });
  assert.equal(existsSync(marker), false);
});

test('with stack.clock the mock and the app are pinned, the app keeps its own NODE_OPTIONS, and the setup is pinned too', async () => {
  const { dir, config } = await setup();
  const dump = (name) => `node -e "require('fs').writeFileSync(process.argv[1], JSON.stringify({ TZ: process.env.TZ, A11Y_CLOCK: process.env.A11Y_CLOCK, SINCE: process.env.A11Y_CLOCK_SINCE, NODE_OPTIONS: process.env.NODE_OPTIONS }))" ${join(dir, name)}; `;
  config.stack.clock = { time: '2026-07-02T10:00:00', timeZone: 'Europe/Lisbon', since: 1234 };
  config.stack.mockBackend.start = dump('mock.json') + config.stack.mockBackend.start;
  config.stack.app.start = dump('app.json') + config.stack.app.start;
  config.stack.app.setup = [dump('setup.json')];
  config.stack.mockBackend.env.NODE_OPTIONS = '--max-old-space-size=256';
  await walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  const read = (n) => JSON.parse(readFileSync(join(dir, n), 'utf8'));
  for (const n of ['mock.json', 'app.json', 'setup.json']) {
    assert.equal(read(n).TZ, 'Europe/Lisbon', n);
    assert.equal(read(n).A11Y_CLOCK, '2026-07-02T09:00:00.000Z', n);
    assert.equal(read(n).SINCE, '1234', n);
  }
  assert.match(read('app.json').NODE_OPTIONS, /^--max-old-space-size=256 --import file:/); // the app's own (mockBackend.env) is kept
  assert.match(read('setup.json').NODE_OPTIONS, /^--max-old-space-size=256 --import file:/);
  assert.match(read('mock.json').NODE_OPTIONS, /--import file:/);
});

// Closing the terminal sends SIGHUP; the mock is detached, so it would not get it and would outlive the gate.
for (const [sig, code, when] of [['SIGHUP', 129, 'starts'], ['SIGHUP', 129, 'is walked']]) {
  test(`${sig} while the stack ${when} stops everything that was started`, async () => {
    const { dir, config, urls } = await setup();
    const script = join(dir, 'run3.mjs');
    writeFileSync(script, `import { walkPerState } from ${JSON.stringify(new URL('./stack.mjs', import.meta.url).href)};
const config = JSON.parse(process.argv[2]);
await walkPerState(config, [{ id: 'x', steps: [] }], async () => new Promise(() => {}), { logDir: process.argv[3], timeoutMs: 30000 });`);
    const child = spawn(process.execPath, [script, JSON.stringify(config), join(dir, 'logs')], { stdio: 'ignore' });
    const exited = new Promise((r) => child.once('close', r));
    for (let i = 0; i < 100 && !(await up(urls[when === 'starts' ? 0 : 1])); i++) await new Promise((r) => setTimeout(r, 100));
    child.kill(sig);
    assert.equal(await exited, code);
    for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
  });
}

test('a start that fails stops what was already started', async () => {
  const { dir, config, urls } = await setup();
  config.stack.app.start = 'exit 3';
  const { groups } = await walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 5000 });
  assert.match(groups[0].error, /app did not come up/);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
});
