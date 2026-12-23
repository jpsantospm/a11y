import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { portPool, reap } from './stack-fixture.test-helper.mjs';
import { stackProgress } from './progress.mjs';
import { reporter } from '../output.mjs';
import { fakeStream } from '../stream.test-helper.mjs';
import { managedStack, groupByState, stackFor, waitForUrl, walkPerState, mockEnvFor, runSetup, STACK_STEP, STACK_STATUS } from './stack.mjs';

const freePort = portPool(20000, 25000);
const up = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(1000) }); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A mock that answers /health and /name with its own name, and an app whose page title is the name its mock gave it.
// Each writes `<name>.ready` next to its script once it is listening: proof that this fixture, not a foreign server on the
// port, is what answers. The stack only starts a fixture after its signal handlers are installed, so the file also means that.
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-stack-'));
  const announce = (name) => `import { writeFileSync } from 'node:fs'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const announce = (port) => writeFileSync(join(dirname(fileURLToPath(import.meta.url)), ${name}), JSON.stringify({ pid: process.pid, port }));`;
  writeFileSync(join(dir, 'mock.mjs'), `import http from 'node:http'; ${announce('`mock-${name}.ready`')}
const [port, name] = process.argv.slice(2);
http.createServer((q, r) => r.end(q.url === '/health' ? 'ok' : name)).listen(+port, () => announce(+port));`);
  writeFileSync(join(dir, 'app.mjs'), `import http from 'node:http'; ${announce("'app.ready'")}
http.createServer(async (q, r) => { const name = await (await fetch(process.env.MOCK_URL + '/name')).text(); r.setHeader('content-type', 'text/html'); r.end('<title>' + name + '</title>'); }).listen(+process.argv[2], () => announce(+process.argv[2]));`);
  return dir;
}

// One mock port for every state (like a real project: `ready` is one URL), so a mock left running would block the next state.
// `t` is the test context: whatever the test left running is reaped in t.after. `appPort` lets a test hold the app's port itself.
async function setup(t, { appPort } = {}) {
  const dir = fixture();
  t.after(() => reap(dir));
  const [mockPort, app] = [await freePort(), appPort ?? await freePort()];
  const mock = (name) => `node ${join(dir, 'mock.mjs')} ${mockPort} ${name}`;
  const config = {
    stack: { app: { start: `node ${join(dir, 'app.mjs')} ${app}`, baseUrl: `http://127.0.0.1:${app}/` },
      mockBackend: { start: mock('base'), ready: `http://127.0.0.1:${mockPort}/health`, env: { MOCK_URL: `http://127.0.0.1:${mockPort}` },
        states: { a: { start: mock('a'), env: { STATE: 'a' } }, b: { start: mock('b') } } } },
  };
  return { dir, config, urls: [`http://127.0.0.1:${mockPort}/health`, `http://127.0.0.1:${app}/`] };
}

// Runs the gate (walkPerState on one flow whose walk never ends) in a child process, for the signal tests. `exited` resolves to
// the exit code, or `signal <name>` for a child the signal killed. `ready(name)` waits for a fixture's `<name>.ready` file and
// rejects, naming the group's error, if the gate ends first (a refusal, say): the test then fails with that, not with a stray null.
function spawnGate(t, dir, config) {
  const script = join(dir, 'gate.mjs');
  writeFileSync(script, `import { writeFileSync } from 'node:fs'; import { join, dirname } from 'node:path';
import { walkPerState } from ${JSON.stringify(new URL('./stack.mjs', import.meta.url).href)};
const [config, logDir] = [JSON.parse(process.argv[2]), process.argv[3]];
const { groups } = await walkPerState(config, [{ id: 'x', steps: [] }], async () => new Promise(() => {}), { logDir, timeoutMs: 30000 });
writeFileSync(join(dirname(logDir), 'gate-groups.json'), JSON.stringify(groups));`);
  const child = spawn(process.execPath, [script, JSON.stringify(config), join(dir, 'logs')], { stdio: 'ignore' });
  const exited = new Promise((r) => child.once('close', (code, signal) => r(code ?? `signal ${signal}`)));
  const ready = async (name) => {
    const file = join(dir, `${name}.ready`);
    for (let i = 0; i < 400; i++) {
      try { return JSON.parse(readFileSync(file, 'utf8')); } catch { /* not written yet */ }
      if (child.exitCode !== null || child.signalCode !== null) {
        const groups = existsSync(join(dir, 'gate-groups.json')) ? readFileSync(join(dir, 'gate-groups.json'), 'utf8') : 'no groups written';
        throw new Error(`the gate ended (${child.exitCode ?? child.signalCode}) before the ${name} fixture announced it was up: ${groups}`);
      }
      await sleep(50);
    }
    throw new Error(`the ${name} fixture did not announce it was up within 20 s`);
  };
  return { child, exited, ready };
}

// walkPerState for a test that expects every group to pass: a refusal or a failed start fails here, with its own message,
// not later as a missing file or a wrong count.
async function walkOk(...args) {
  const r = await walkPerState(...args);
  for (const g of r.groups) assert.equal(g.error, undefined, `group ${g.state ?? 'base'} failed: ${g.error}`);
  return r;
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

test('each state is walked against its own mock and app, then everything is stopped', async (t) => {
  const { dir, config, urls } = await setup(t);
  const seen = [];
  const walk = async (flows) => {
    const title = /<title>(.*)<\/title>/.exec(await (await fetch(config.stack.app.baseUrl)).text())[1];
    seen.push(title);
    return flows.map((f) => ({ flow: f.id, findings: [], checkpoints: ['cp'], title }));
  };
  const { results, groups } = await walkOk(config, [flow('one', 'a'), flow('two'), flow('three', 'b'), flow('four', 'a')], walk, { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  assert.deepEqual(seen, ['a', 'base', 'b']);
  assert.deepEqual(groups, [{ state: 'a', flows: ['one', 'four'], count: 2 }, { state: null, flows: ['two'], count: 1 }, { state: 'b', flows: ['three'], count: 1 }]);
  assert.deepEqual(results.map((r) => [r.flow, r.title]), [['one', 'a'], ['four', 'a'], ['two', 'base'], ['three', 'b']]);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
  assert.ok(existsSync(join(dir, 'logs', 'a-app.log')) && existsSync(join(dir, 'logs', 'base-mock.log')));
});

test('the mock gets A11Y_DATA_STATE=<state>, from mockBackend.start and from a state\'s own start; the user\'s own value loses, except for a flow with no data state', async (t) => {
  const { dir, config } = await setup(t);
  const echo = (cmd) => cmd.replace(/ (base|a)$/, ' "${A11Y_DATA_STATE-unset}"');
  config.stack.mockBackend.start = echo(config.stack.mockBackend.start);
  config.stack.mockBackend.states.a.start = echo(config.stack.mockBackend.states.a.start); // its own start
  delete config.stack.mockBackend.states.b.start; // falls back to mockBackend.start
  const saved = process.env.A11Y_DATA_STATE;
  process.env.A11Y_DATA_STATE = 'from-user';
  t.after(() => { if (saved === undefined) delete process.env.A11Y_DATA_STATE; else process.env.A11Y_DATA_STATE = saved; });
  const titles = [];
  const walk = async (flows) => { titles.push(/<title>(.*)<\/title>/.exec(await (await fetch(config.stack.app.baseUrl)).text())[1]); return flows.map((f) => ({ flow: f.id })); };
  await walkOk(config, [flow('one', 'a'), flow('three'), flow('two', 'b')], walk, { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  assert.deepEqual(titles, ['a', 'from-user', 'b']); // a flow with no data state: the user's own value passes through
});

test('mockEnvFor: the state name for a state, nothing for the base mock', () => {
  assert.deepEqual(mockEnvFor(null), {});
  assert.deepEqual(mockEnvFor('x'), { A11Y_DATA_STATE: 'x' });
});

test('an app that never answers: the group gets an error naming the state and the log, and the mock is stopped', async (t) => {
  const { dir, config, urls } = await setup(t);
  config.stack.app.start = 'echo boom-from-app; sleep 30';
  const { results, groups } = await walkPerState(config, [flow('one', 'a')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 1500, stopMs: 1000 });
  assert.deepEqual(results, []);
  assert.match(groups[0].error, /data state "a": the app did not come up/);
  assert.ok(groups[0].error.includes(join(dir, 'logs', 'a-app.log')));
  assert.match(groups[0].error, /Open the log and check stack\.app\.start in the config/);
  assert.match(readFileSync(join(dir, 'logs', 'a-app.log'), 'utf8'), /boom-from-app/);
  for (const u of urls) assert.equal(await up(u), false);
});

test('a group error keeps earlier groups and starts no further group', async (t) => {
  const { dir, config } = await setup(t);
  const walk = async (flows) => { if (flows[0].id === 'two') throw new Error('walk blew up'); return flows.map((f) => ({ flow: f.id })); };
  const { results, groups } = await walkPerState(config, [flow('one', 'a'), flow('two', 'b'), flow('three')], walk, { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  assert.deepEqual(results, [{ flow: 'one' }]);
  assert.deepEqual(groups.map((g) => [g.state, g.count, !!g.error, !!g.skipped]), [['a', 1, false, false], ['b', 0, true, false], [null, 0, false, true]]);
  assert.match(groups[1].error, /data state "b": walk blew up/);
});

test('something already serving the app url fails the group instead of walking the wrong server', async (t) => {
  const { createServer: http } = await import('node:http');
  const s = http((q, r) => r.end('other app'));
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); // the foreign server picks its port; the config is built from it
  t.after(() => s.close());
  const { dir, config, urls } = await setup(t, { appPort: s.address().port });
  let walked = false;
  const { groups } = await walkPerState(config, [flow('one', 'a')], async () => { walked = true; return []; }, { logDir: join(dir, 'logs'), timeoutMs: 3000 });
  assert.match(groups[0].error, /already serving .*lsof -i :\d+.*a11y stop <group id>.*a11y-kit-proc.*--no-stack/);
  assert.equal(walked, false);
  assert.equal(await up(urls[0]), false);
});

test('a foreign server on the app port: waiting for the fixture fails naming the refusal, not with a null exit or a missing file', async (t) => {
  const { createServer: http } = await import('node:http');
  const s = http((q, r) => r.end('other app'));
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => s.close());
  const { dir, config } = await setup(t, { appPort: s.address().port });
  const gate = spawnGate(t, dir, config);
  await assert.rejects(gate.ready('app'), /the gate ended \(0\) before the app fixture announced it was up: .*already serving/);
  assert.equal(await gate.exited, 0);
});

test('an app that exits early fails the group at once, naming the log', async (t) => {
  const { dir, config } = await setup(t);
  config.stack.app.start = 'echo dying; exit 1';
  const t0 = Date.now();
  const { groups } = await walkPerState(config, [flow('one', 'a')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 60000 });
  assert.ok(Date.now() - t0 < 20000);
  assert.match(groups[0].error, /process exited.*a-app\.log/);
});

test('a managed stack without stack.app.baseUrl is an error up front', async (t) => {
  const { dir, config, urls } = await setup(t);
  delete config.stack.app.baseUrl;
  await assert.rejects(walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs') }), /stack\.app\.baseUrl/);
  assert.equal(await up(urls[0]), false);
});

test('state names are safe in log file names', async (t) => {
  const { dir, config } = await setup(t);
  config.stack.mockBackend.states['we ird/x'] = {};
  await walkOk(config, [flow('one', 'we ird/x')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 15000 });
  assert.ok(existsSync(join(dir, 'logs', 'we-ird-x-app.log')));
});


test('SIGTERM while the stack starts stops the groups already started', async (t) => {
  const { dir, config, urls } = await setup(t);
  const gate = spawnGate(t, dir, config);
  await gate.ready('mock-base');
  gate.child.kill('SIGTERM');
  assert.equal(await gate.exited, 143);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
});

test('a state that is not in the config stops the run before anything starts', async (t) => {
  const { dir, config, urls } = await setup(t);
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

test('the app and the setup commands get the same env: process, app.env, mockBackend.env, state env', async (t) => {
  const { dir, config } = await setup(t);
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

test('a failing app.setup command stops the run, naming the command and the log', async (t) => {
  const { dir, config } = await setup(t);
  config.stack.app.setup = ['echo first', 'echo nope >&2; exit 3'];
  await assert.rejects(walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs') }), /exit 3.*app-setup\.log/);
});

test('app.setup does not block the event loop, and a timeout kills the command', async (t) => {
  const { dir, config } = await setup(t);
  const logDir = join(dir, 'logs');
  config.stack.app.setup = ['sleep 0.5'];
  let ticks = 0;
  const timer = setInterval(() => ticks++, 25);
  try { await runSetup(config, { logDir }); } finally { clearInterval(timer); }
  assert.ok(ticks >= 8, `the loop ticked ${ticks} times during setup`);
  config.stack.app.setup = ['sleep 5'];
  const t0 = Date.now();
  await assert.rejects(runSetup(config, { logDir, timeoutMs: 200 }), /timed out.*app-setup\.log/);
  assert.ok(Date.now() - t0 < 3000);
});

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitFor = async (fn) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error('timed out waiting'); };
const readPid = (file) => () => { try { return Number(readFileSync(file, 'utf8')) || null; } catch { return null; } };

test('a setup timeout kills the command\'s whole process group', async (t) => {
  const { dir, config } = await setup(t);
  const pidFile = join(dir, 'pid');
  config.stack.app.setup = [`sleep 30 & echo $! > ${pidFile}; wait`];
  await assert.rejects(runSetup(config, { logDir: join(dir, 'logs'), timeoutMs: 500 }), /timed out/);
  const pid = readPid(pidFile)();
  await waitFor(() => !alive(pid));
});

test('SIGINT during app setup kills the setup, reports the step failed and exits 130', async (t) => {
  // the process.emit calls are safe: node --test runs each file in its own process
  const { dir, config } = await setup(t);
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
  const { dir, config } = await setup(t);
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
  assert.deepEqual(Object.values(STACK_STEP), ['env', 'setup', 'mock', 'app', 'ready', 'stop']);
  assert.deepEqual(Object.values(STACK_STATUS), ['start', 'ok', 'fail', 'warn']);
  assert.ok(Object.isFrozen(STACK_STEP) && Object.isFrozen(STACK_STATUS));
});

test('waitForUrl rejects a 500 and times out', async () => {
  const { createServer: http } = await import('node:http');
  const s = http((q, r) => { r.statusCode = 500; r.end(); });
  await new Promise((r) => s.listen(0, r));
  try { await assert.rejects(waitForUrl(`http://127.0.0.1:${s.address().port}/`, { timeoutMs: 600, intervalMs: 100 }), /answered 500/); } finally { s.close(); }
});

test('two SIGINTs in quick succession still stop everything that was started', async (t) => {
  const { dir, config, urls } = await setup(t);
  const gate = spawnGate(t, dir, config);
  await gate.ready('app');
  gate.child.kill('SIGINT'); gate.child.kill('SIGINT');
  assert.equal(await gate.exited, 130);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
});

test('setup: false skips stack.app.setup', async (t) => {
  const { dir, config } = await setup(t);
  const marker = join(dir, 'setup-ran');
  config.stack.app.setup = [`touch ${marker}`];
  await walkOk(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 15000, setup: false });
  assert.equal(existsSync(marker), false);
});

test('with stack.clock the mock and the app are pinned, the app keeps its own NODE_OPTIONS, and the setup is pinned too', async (t) => {
  const { dir, config } = await setup(t);
  const dump = (name) => `node -e "require('fs').writeFileSync(process.argv[1], JSON.stringify({ TZ: process.env.TZ, A11Y_CLOCK: process.env.A11Y_CLOCK, SINCE: process.env.A11Y_CLOCK_SINCE, NODE_OPTIONS: process.env.NODE_OPTIONS }))" ${join(dir, name)}; `;
  config.stack.clock = { time: '2026-07-02T10:00:00', timeZone: 'Europe/Lisbon', since: 1234 };
  config.stack.mockBackend.start = dump('mock.json') + config.stack.mockBackend.start;
  config.stack.app.start = dump('app.json') + config.stack.app.start;
  config.stack.app.setup = [dump('setup.json')];
  config.stack.mockBackend.env.NODE_OPTIONS = '--max-old-space-size=256';
  await walkOk(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 15000 });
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
for (const [sig, code, when, fixture] of [['SIGHUP', 129, 'starts', 'mock-base'], ['SIGHUP', 129, 'is walked', 'app']]) {
  test(`${sig} while the stack ${when} stops everything that was started`, async (t) => {
    const { dir, config, urls } = await setup(t);
    const gate = spawnGate(t, dir, config);
    await gate.ready(fixture);
    gate.child.kill(sig);
    assert.equal(await gate.exited, code);
    for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
  });
}

test('a start that fails stops what was already started', async (t) => {
  const { dir, config, urls } = await setup(t);
  config.stack.app.start = 'exit 3';
  const { groups } = await walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 5000 });
  assert.match(groups[0].error, /app did not come up/);
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
});

const listen = async (t, handler) => {
  const { createServer: http } = await import('node:http');
  const s = http(handler);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => s.close());
  return `http://127.0.0.1:${s.address().port}`;
};

test('waitForUrl names a redirect loop and the first hop', async (t) => {
  const self = await listen(t, (q, r) => { r.statusCode = 307; r.setHeader('location', '/en/404'); r.end(); });
  await assert.rejects(waitForUrl(`${self}/`, { timeoutMs: 800, intervalMs: 100 }), (e) => {
    assert.match(e.message, /^redirect loop at http:\/\/127\.0\.0\.1:\d+\/ \(307 → \/en\/404\) after 1 s$/);
    assert.equal(e.kind, 'redirect-loop');
    return true;
  });
});

test('waitForUrl names a loop that redirects to itself', async (t) => {
  const base = await listen(t, (q, r) => { r.statusCode = 302; r.setHeader('location', q.url); r.end(); });
  await assert.rejects(waitForUrl(`${base}/x`, { timeoutMs: 800, intervalMs: 100 }), /redirect loop at .*\/x \(302 → \/x\)/);
});

test('waitForUrl still treats a redirect that ends in a 200 as up', async (t) => {
  const base = await listen(t, (q, r) => { if (q.url === '/') { r.statusCode = 307; r.setHeader('location', '/home'); r.end(); } else r.end('ok'); });
  await waitForUrl(`${base}/`, { timeoutMs: 800 });
});

test('waitForUrl reports an HTTP error status with its kind, and a refused connection readably', async (t) => {
  const base = await listen(t, (q, r) => { r.statusCode = 500; r.end(); });
  await assert.rejects(waitForUrl(`${base}/`, { timeoutMs: 400, intervalMs: 100 }), (e) => e.kind === 'status' && /answered 500/.test(e.message));
  const port = await freePort();
  await assert.rejects(waitForUrl(`http://127.0.0.1:${port}/`, { timeoutMs: 400, intervalMs: 100 }), (e) => e.kind === 'no-answer' && /ECONNREFUSED/.test(e.message));
});

test('a redirect loop: the gate error names the loop and points at routing, not at stack.app.start', async (t) => {
  const { dir, config } = await setup(t);
  config.stack.app.start = `node -e "require('http').createServer((q,r)=>{r.statusCode=307;r.setHeader('location','/en/404');r.end()}).listen(${new URL(config.stack.app.baseUrl).port})"`;
  const { groups } = await walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 1500, stopMs: 1000 });
  assert.match(groups[0].error, /data state "base": the app did not come up: redirect loop at http:\/\/127\.0\.0\.1:\d+\/ \(307 → \/en\/404\) after 2 s; log: /);
  assert.match(groups[0].error, /routing and middleware.*retry/s);
  assert.doesNotMatch(groups[0].error, /stack\.app\.start/);
});

test('an app that answers an error status: the hint points at routing too', async (t) => {
  const { dir, config } = await setup(t);
  config.stack.app.start = `node -e "require('http').createServer((q,r)=>{r.statusCode=500;r.end()}).listen(${new URL(config.stack.app.baseUrl).port})"`;
  const { groups } = await walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 1200, stopMs: 1000 });
  assert.match(groups[0].error, /answered 500 at .*routing and middleware/s);
});

test('each run starts its logs empty; within a run the setup log keeps every command', async (t) => {
  const { dir, config } = await setup(t);
  const logDir = join(dir, 'logs');
  config.stack.app.setup = ['echo setup-one-$RUN', 'echo setup-two-$RUN'];
  config.stack.app.start = config.stack.app.start.replace(/^/, 'echo app-$RUN; ');
  const run = async (n) => { process.env.RUN = n; try { await walkOk(config, [flow('one'), flow('two', 'a')], async () => [], { logDir, timeoutMs: 15000 }); } finally { delete process.env.RUN; } };
  await run('first');
  const first = readFileSync(join(logDir, 'app-setup.log'), 'utf8');
  assert.match(first, /setup-one-first[\s\S]*setup-two-first/);
  mkdirSync(join(logDir, 'confirm'), { recursive: true });
  writeFileSync(join(logDir, 'confirm', 'stale.log'), 'old');
  await run('second');
  const setupLog = readFileSync(join(logDir, 'app-setup.log'), 'utf8');
  assert.match(setupLog, /setup-one-second[\s\S]*setup-two-second/);
  assert.doesNotMatch(setupLog, /first/);
  assert.doesNotMatch(readFileSync(join(logDir, 'base-app.log'), 'utf8'), /first/);
  assert.match(readFileSync(join(logDir, 'base-app.log'), 'utf8'), /app-second/);
  assert.equal(existsSync(join(logDir, 'confirm', 'stale.log')), false);
});

test('a server that never answers: the plain no-answer message is kept and points at stack.app.start', async (t) => {
  const { dir, config } = await setup(t);
  config.stack.app.start = 'sleep 30';
  const { groups } = await walkPerState(config, [flow('one')], async () => [], { logDir: join(dir, 'logs'), timeoutMs: 800, stopMs: 1000 });
  assert.match(groups[0].error, /ECONNREFUSED at .* after 1 s; log: .*Open the log and check stack\.app\.start in the config/);
});

// The check the stack start runs on the app folder: a local env file that sets a variable the mock backend sets.
const envEvents = async (t, files, { mockEnv } = {}) => {
  const { dir, config } = await setup(t);
  const appDir = join(dir, 'app-folder');
  mkdirSync(appDir);
  for (const [name, text] of Object.entries(files)) { if (text === null) symlinkSync(join(appDir, 'nowhere'), join(appDir, name)); else writeFileSync(join(appDir, name), text); } // null: a dangling link
  if (mockEnv === null) { config.stack.app.env = config.stack.mockBackend.env; delete config.stack.mockBackend.env; } // else the fixture's own MOCK_URL
  const events = [];
  const stderr = fakeStream();
  const draw = stackProgress(reporter({ stream: stderr, env: {} }));
  const onEvent = (e) => { events.push(e); draw(e); };
  await walkOk(config, [flow('one')], async (f) => f.map((x) => ({ flow: x.id })), { logDir: join(dir, 'logs'), timeoutMs: 15000, appDir, onEvent });
  return { warnings: events.filter((e) => e.step === STACK_STEP.env), stderr: stderr.out };
};

test('a local env file that sets a mock variable: one warning line per file, names only, and the stack still starts', async (t) => {
  const { warnings, stderr } = await envEvents(t, { '.env.local': 'MOCK_URL=secret-value\nOTHER=secret-value\n', '.env': 'MOCK_URL=secret-value\n', '.env.example': 'MOCK_URL=secret-value\n' });
  assert.deepEqual(warnings.map((w) => w.status), [STACK_STATUS.warn, STACK_STATUS.warn]);
  assert.match(stderr, /^! \.env sets MOCK_URL, also in stack\.mockBackend\.env: check that the app talks to the mock$/m);
  assert.match(stderr, /^! \.env\.local sets MOCK_URL, also in/m);
  assert.equal(stderr.split('\n').filter((l) => l.includes('.env')).length, 2); // the example file is not loaded by the app
  assert.doesNotMatch(stderr, /secret-value|OTHER/);
  assert.match(stderr, /start app \(base\)/);
});

test('no local env file sets a mock variable, or the config has no mockBackend.env: nothing is printed', async (t) => {
  assert.equal((await envEvents(t, { '.env': 'OTHER=1\n' })).warnings.length, 0);
  const none = await envEvents(t, { '.env': 'MOCK_URL=1\n' }, { mockEnv: null });
  assert.equal(none.warnings.length, 0);
  assert.doesNotMatch(none.stderr, /\.env/);
});

test('an env file that cannot be read gives one warning and the run carries on', async (t) => {
  const { warnings, stderr } = await envEvents(t, { '.env.old': null });
  assert.equal(warnings.length, 1);
  assert.match(stderr, /^! could not read \.env\.old$/m);
  assert.match(stderr, /start app \(base\)/);
});

test('the check runs after stack.app.setup: a setup that creates a .env with a mock name gives the warning, in the events and in the result', async (t) => {
  const { dir, config } = await setup(t);
  const appDir = join(dir, 'app-folder');
  mkdirSync(appDir);
  config.stack.app.setup = [`cd ${appDir} && echo MOCK_URL=secret-value > .env`];
  const events = [];
  const r = await walkOk(config, [flow('one')], async (f) => f.map((x) => ({ flow: x.id })), { logDir: join(dir, 'logs'), timeoutMs: 15000, appDir, onEvent: (e) => events.push(e) });
  const warned = events.filter((e) => e.step === STACK_STEP.env);
  assert.equal(warned.length, 1);
  assert.equal(warned[0].message, '.env sets MOCK_URL, also in stack.mockBackend.env: check that the app talks to the mock');
  assert.deepEqual(r.warnings, [warned[0].message]);
  assert.ok(events.findIndex((e) => e.step === STACK_STEP.env) > events.findIndex((e) => e.step === STACK_STEP.setup && e.status === STACK_STATUS.ok)); // after the setup finished
});

test('a start command that sets a mock variable gives a warning in the events and the result, names only, and the stack still starts', async (t) => {
  const { dir, config } = await setup(t);
  config.stack.app.start = `env MOCK_URL=${config.stack.mockBackend.env.MOCK_URL}/secret-value ${config.stack.app.start}`;
  const events = [];
  const r = await walkOk(config, [flow('one')], async (f) => f.map((x) => ({ flow: x.id })), { logDir: join(dir, 'logs'), timeoutMs: 15000, appDir: dir, onEvent: (e) => events.push(e) });
  const warned = events.filter((e) => e.step === STACK_STEP.env);
  assert.deepEqual(warned.map((e) => e.message), ["stack.app.start sets MOCK_URL after the kit sets it from stack.mockBackend.env: check that it is the mock's value"]);
  assert.deepEqual(r.warnings, [warned[0].message]);
  assert.doesNotMatch(r.warnings.join(), /secret-value/);
});

test('stack.app.env without a mock env: a start command that sets one of its names warns, names only; a .env file alone does not', async (t) => {
  const { dir, config } = await setup(t);
  const url = config.stack.mockBackend.env.MOCK_URL;
  config.stack.app.env = { MOCK_URL: url };
  delete config.stack.mockBackend.env;
  writeFileSync(join(dir, '.env.local'), 'MOCK_URL=secret-value\n');
  const run = () => walkOk(config, [flow('one')], async (f) => f.map((x) => ({ flow: x.id })), { logDir: join(dir, 'logs'), timeoutMs: 15000, appDir: dir });
  assert.deepEqual((await run()).warnings, []);
  config.stack.app.start = `env MOCK_URL=${url}/secret-value ${config.stack.app.start}`;
  assert.deepEqual((await run()).warnings, ["stack.app.start sets MOCK_URL after the kit sets it from stack.app.env: check that it is stack.app.env's value"]);
});
