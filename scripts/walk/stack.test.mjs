import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import http from 'node:http';
import { main } from './run.mjs';
import { fakeStream } from '../stream.test-helper.mjs';

// `a11y walk --stack` runs the gate's stack code (scripts/gate/stack.mjs); the stack itself is tested there.
// Here: the walk starts the app from the config, walks, and stops it.

const freePort = () => new Promise((res) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => res(port)); }); });
const up = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(1000) }); return true; } catch { return false; } };

let skip = false;
try { await (await chromium.launch()).close(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; }

// A mock that answers /health and /name with its name; an app whose title is APP_TITLE plus the mock's name.
async function fixture({ appEnv = { APP_TITLE: 'from-config' } } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'walk-stack-'));
  writeFileSync(join(root, 'mock.mjs'), `import http from 'node:http'; const [port, name] = process.argv.slice(2);
http.createServer((q, r) => r.end(q.url === '/health' ? 'ok' : name)).listen(+port);`);
  writeFileSync(join(root, 'app.mjs'), `import http from 'node:http';
http.createServer(async (q, r) => { const name = process.env.MOCK_URL ? await (await fetch(process.env.MOCK_URL + '/name')).text() : ''; r.setHeader('content-type', 'text/html');
r.end('<html lang="en"><head><title>' + (process.env.APP_TITLE ?? 'none') + '-' + name + '</title></head><body><main><h1>Hi</h1></main></body></html>'); }).listen(+process.argv[2]);`);
  const [mockPort, appPort] = [await freePort(), await freePort()];
  const mock = (name) => `node ${join(root, 'mock.mjs')} ${mockPort} ${name}`;
  const example = JSON.parse(readFileSync('schema/a11y.config.light.example.json', 'utf8'));
  const flow = (id, state) => ({ id, story: 's', priority: 'main', ...(state ? { data: { state } } : {}), steps: [{ goto: '/' }, { scan: 'page' }] });
  const config = {
    ...example, kit: { commit: 'a'.repeat(40) }, widths: [320], docs: { ...example.docs, rawOutput: join(root, 'raw') },
    stack: { ...example.stack,
      app: { baseUrl: `http://127.0.0.1:${appPort}`, start: `node ${join(root, 'app.mjs')} ${appPort}`, env: appEnv },
      mockBackend: { start: mock('base'), ready: `http://127.0.0.1:${mockPort}/health`, env: { MOCK_URL: `http://127.0.0.1:${mockPort}` }, states: { a: { start: mock('a') } } } },
    flows: [flow('plain'), flow('stated', 'a')],
  };
  const file = join(root, 'a11y.config.json');
  writeFileSync(file, JSON.stringify(config));
  return { root, file, config, urls: [config.stack.app.baseUrl, config.stack.mockBackend.ready] };
}

const run = async (args, env = {}) => {
  const [stdout, stderr] = [fakeStream(), fakeStream()];
  let err = '';
  const write = console.error;
  console.error = (s) => { err += `${s}\n`; };
  let code;
  try { code = await main(args, { stdout, stderr, env }); } finally { console.error = write; }
  return { code, stdout: stdout.out, stderr: stderr.out, err };
};
const summaryOf = (root, flow) => {
  const raw = join(root, 'raw');
  const [date] = readdirSync(raw);
  return readFileSync(join(raw, date, flow, 'summary.md'), 'utf8');
};

test('walk --stack starts the mock and the app from the config, walks each data state, and stops everything', async (t) => {
  if (skip) return t.skip(skip);
  const { root, file, urls } = await fixture();
  const r = await run(['--config', file, '--stack'], {});
  assert.equal(r.code, 0, r.stderr + r.err + r.stdout);
  assert.match(summaryOf(root, 'plain'), /title: `from-config-base`\)/); // stack.app.env reached the app, the base mock answered
  assert.match(summaryOf(root, 'stated'), /title: `from-config-a`\)/); // the flow's data state started its own mock
  assert.match(r.stderr, /start app \(base\)/);
  assert.match(r.stderr, /start mock \(a\)/);
  assert.ok(existsSync(join(root, 'raw', readdirSync(join(root, 'raw'))[0], 'walk-logs', 'base-app.log')));
  for (const u of urls) assert.equal(await up(u), false, `${u} still answers`);
});

test('walk --stack refuses when something already answers at the app URL, and walks nothing', async (t) => {
  if (skip) return t.skip(skip);
  const { root, file, config } = await fixture();
  const port = new URL(config.stack.app.baseUrl).port;
  const squatter = http.createServer((q, r) => r.end('x'));
  await new Promise((ok) => squatter.listen(+port, '127.0.0.1', ok));
  try {
    const r = await run(['--config', file, '--stack'], {});
    assert.equal(r.code, 1);
    assert.match(r.stderr + r.err + r.stdout, /already serving/);
    assert.equal(existsSync(join(root, 'raw')), false);
  } finally { squatter.close(); }
});

test('walk --stack lists unset secretEnv names with the flows\' valueEnv, before starting anything', async () => {
  const { file, config, urls } = await fixture();
  writeFileSync(file, JSON.stringify({ ...config, stack: { ...config.stack, app: { ...config.stack.app, secretEnv: ['APP_SECRET'] } } }));
  const r = await run(['--config', file, '--stack'], {});
  assert.equal(r.code, 1);
  assert.match(r.err, /Environment variables not set: APP_SECRET/);
  assert.equal(await up(urls[0]), false);
});

test('--stack with --url is refused: a spot check has no config to start from', async () => {
  const r = await run(['--url', 'http://127.0.0.1:9/', '--stack'], {});
  assert.equal(r.code, 1);
  assert.match(r.err, /--stack needs a config/);
});

// The check looks in the cwd, where the kit starts the app.
async function inDir(dir, fn) { const before = process.cwd(); process.chdir(dir); try { return await fn(); } finally { process.chdir(before); } }

test('walk --stack: a local env file that sets a mock variable is a result line, also with --quiet, and the value is never printed', async (t) => {
  if (skip) return t.skip(skip);
  const { root, file } = await fixture();
  writeFileSync(join(root, '.env.local'), 'MOCK_URL=secret-value\n');
  const quiet = await inDir(root, () => run(['--config', file, '--stack', '--quiet'], {}));
  assert.equal(quiet.code, 0, quiet.stderr + quiet.err + quiet.stdout);
  assert.match(quiet.stdout, /^warning: \.env\.local sets MOCK_URL, also in stack\.mockBackend\.env: check that the app talks to the mock$/m);
  assert.equal(quiet.stderr, ''); // quiet: not twice
  assert.doesNotMatch(quiet.stdout + quiet.stderr, /secret-value/);
  const normal = await inDir(root, () => run(['--config', file, '--stack'], {}));
  assert.match(normal.stderr, /^! \.env\.local sets MOCK_URL/m);
  assert.match(normal.stdout, /^warning: \.env\.local sets MOCK_URL/m);
});
