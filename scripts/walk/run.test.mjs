import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from '@playwright/test';
import { walkFlows } from './run.mjs';

let server, base, skip = false;
const PAGES = {
  '/login': '<html lang="en"><head><title>l</title></head><body><main><h1>Login</h1><button onclick="document.cookie=\'s=1; path=/\'">Sign in</button></main></body></html>',
  // logged out: an image without alt (an axe finding); logged in: clean
  '/app': '<html lang="en"><head><title>a</title></head><body><main><h1>App</h1><script>if(!document.cookie.includes("s=1"))document.body.insertAdjacentHTML("beforeend","<img src=x.png>")</script></main></body></html>',
};
before(async () => {
  try { await (await chromium.launch()).close(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; return; }
  server = http.createServer((req, res) => { const body = PAGES[req.url]; res.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); res.end(body ?? 'no'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());

const login = { id: 'login', steps: [{ goto: '/login' }, { click: { role: 'button', name: 'Sign in' } }] };

test('`after` reuses the setup flow storageState once per width; widths limit flows and steps; a failing flow does not stop the run', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [
    login,
    { id: 'app', after: 'login', steps: [{ goto: '/app' }, { scan: 'app' }, { goto: '/app', widths: [320] }, { scan: 'narrow only', widths: [320] }] },
    { id: 'anon', steps: [{ goto: '/app' }, { scan: 'anon app' }] },
    { id: 'broken', widths: [1280], steps: [{ goto: 'http://127.0.0.1:1/' }, { scan: 'never' }] },
    { id: 'wide', widths: [1280], steps: [{ goto: '/login' }, { scan: 'wide only' }] },
  ];
  const results = await walkFlows({ flows, stack: { app: { baseUrl: base } } }, flows.slice(1), { widths: [320, 1280], only: ['axe'] });
  const by = Object.fromEntries(results.map((r) => [r.flow, r]));
  assert.ok(!by.app.findings.some((f) => f.rule === 'image-alt'), 'signed in through the setup flow');
  assert.ok(by.anon.findings.some((f) => f.rule === 'image-alt'));
  assert.deepEqual(by.app.checkpoints.sort(), ['app', 'narrow only']);
  assert.deepEqual(by.wide.widths, [1280]);
  assert.equal(by.broken.errors.length, 1);
  assert.match(by.broken.errors[0], /^1280px:/);
  assert.equal(by.anon.errors.length, 0);
  assert.equal(by.wide.checkpoints[0], 'wide only');
});

import { spotConfig, resolveRun, DEFAULT_WIDTHS } from './run.mjs';
import { GATE_CHECKS } from './checks.mjs';
import { tmpdir } from 'node:os';

test('--url builds a one-page config: one flow, one scan, default widths, raw output in tmp', () => {
  const c = spotConfig('http://localhost:3000/settings');
  assert.equal(c.flows.length, 1);
  assert.deepEqual(c.flows[0].steps, [{ goto: 'http://localhost:3000/settings' }, { scan: 'page' }]);
  const r = resolveRun({ url: 'http://localhost:3000/settings' });
  assert.deepEqual(r.flows, c.flows);
  assert.deepEqual(r.only, GATE_CHECKS);
  assert.equal(r.widths, undefined);
  assert.ok(r.raw.startsWith(tmpdir()), r.raw);
  assert.equal(resolveRun({ url: 'http://x.test/', out: '/tmp/somewhere' }).raw, '/tmp/somewhere');
});

test('--url with --config: --url wins, with a one-line note; the config file is not read', () => {
  const r = resolveRun({ url: 'http://x.test/', config: 'does-not-exist.json', configGiven: true });
  assert.match(r.note, /^--url given: ignoring --config/);
  assert.equal(r.flows.length, 1);
  assert.equal(resolveRun({ url: 'http://x.test/' }).note, undefined);
});

test('a url that is not http(s) is rejected; widths default to the walk defaults', () => {
  assert.throws(() => resolveRun({ url: 'not a url' }), /--url/);
  assert.deepEqual(spotConfig('http://x.test/').widths ?? DEFAULT_WIDTHS, DEFAULT_WIDTHS);
});
