import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from '@playwright/test';
import { walkFlows } from './run.mjs';

let server, base, skip = false;
const PAGES = {
  '/login': '<html lang="en"><head><title>l</title></head><body><main><h1>Login</h1><button onclick="document.cookie=\'s=1; path=/\'">Sign in</button></main></body></html>',
  // logged out: an image without alt (an axe finding); logged in: clean
  '/err': '<html lang="en"><head><title>e</title></head><body><main><h1>Oops</h1><p>Problem connecting to server. Try again.</p></main></body></html>',
  '/dev504': '<html lang="en"><head><title>d</title></head><body><main><h1>Gateway timeout</h1></main></body></html>',
  '/boom': '<html lang="en"><head><title>b</title></head><body><main><h1>Server error</h1></main></body></html>',
  '/hid': '<html lang="en"><head><title>h</title></head><body><main><h1>Fine</h1><p style="display:none">Problem connecting to server. Try again.</p><p>Problem connecting to server. Try again. Please wait, we are loading your data.</p></main></body></html>',
  '/slow200': '<html lang="en"><head><title>Slow page</title></head><body><main><h1>Hello, Ana</h1></main></body></html>',
  '/start': '<html lang="en"><head><title>Start</title></head><body><main><h1>Start</h1><a href="/slow200">Go</a><a href="/slow500">Break</a></main></body></html>',
  '/slow500': '<html lang="en"><head><title>x</title></head><body><main><h1>Oops</h1></main></body></html>',
  '/mid': '<html lang="en"><head><title>m</title></head><body><main><h1>Mid</h1><script>if(document.cookie.includes("s=1"))document.cookie="t=1; path=/"</script></main></body></html>',
  '/top': '<html lang="en"><head><title>t</title></head><body><main><h1>Top</h1><script>if(!document.cookie.includes("t=1"))document.body.insertAdjacentHTML("beforeend","<img src=x.png>")</script></main></body></html>',
  '/spa': '<html lang="en"><head><title>s</title></head><body><main><h1>Spa</h1><button onclick="history.pushState({},\'\',\'/spa2\')">Go</button></main></body></html>',
  '/app': '<html lang="en"><head><title>a</title></head><body><main><h1>App</h1><script>if(!document.cookie.includes("s=1"))document.body.insertAdjacentHTML("beforeend","<img src=x.png>")</script></main></body></html>',
};
before(async () => {
  try { await (await chromium.launch()).close(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; return; }
  server = http.createServer((req, res) => {
    const body = PAGES[req.url];
    const send = () => { res.writeHead(req.url === '/dev504' ? 504 : req.url === '/boom' || req.url === '/slow500' ? 500 : body ? 200 : 404, { 'content-type': 'text/html' }); res.end(body ?? 'no'); };
    if (req.url.startsWith('/slow')) setTimeout(send, 400); else send();
  });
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

import { probeReady } from './run.mjs';

test('probeReady: a 2xx passes; a refused connection, a 4xx or a 5xx stops with a clear message', async (t) => {
  if (skip) return t.skip(skip);
  await probeReady(`${base}/login`);
  await assert.rejects(probeReady(`${base}/nope`), /answered 404/); // only 2xx/3xx is ready
  await assert.rejects(probeReady('http://127.0.0.1:1/health'), /Mock backend is not answering at http:\/\/127\.0\.0\.1:1\/health/);
  await assert.rejects(probeReady(`${base}/boom`), /answered 500/);
});

test('walkFlows stops early when mockBackend.ready does not answer', async () => {
  await assert.rejects(walkFlows({ flows: [login], stack: { app: { baseUrl: 'http://x.test' }, mockBackend: { start: 'x', ready: 'http://127.0.0.1:1/health' } } }, [login]), /Mock backend is not answering/);
});

test('a navigation answered with 4xx/5xx is an error, not findings', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'bad', widths: [1280], steps: [{ goto: '/boom' }, { waitFor: { role: 'heading', level: 1 } }, { scan: 'never' }] }];
  const [r] = await walkFlows({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'] });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /responded 500/);
  assert.equal(r.checkpoints.length, 0);
});

test('a 504 on every attempt is retried, then still fails the flow', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'gw', widths: [1280], steps: [{ goto: '/dev504' }, { scan: 'never' }] }];
  const logs = [];
  const [r] = await walkFlows({ flows, stack: { app: { baseUrl: `${base}/login` } } }, flows, { only: ['axe'], log: (m) => logs.push(m) });
  assert.match(r.errors[0], /responded 504/);
  assert.equal(logs.filter((m) => /warning:/.test(m)).length, 3);
});

test('app.errorText: visible after waitFor or at a scan → "landed on the app\'s error page"', async (t) => {
  if (skip) return t.skip(skip);
  const stack = { app: { baseUrl: base, errorText: ['Problem connecting to server. Try again.'] } };
  const afterWait = [{ id: 'w', widths: [1280], steps: [{ goto: '/err' }, { waitFor: { role: 'heading', level: 1 } }, { scan: 'x' }] }];
  const [a] = await walkFlows({ flows: afterWait, stack }, afterWait, { only: ['axe'] });
  assert.match(a.errors[0], /landed on the app's error page/);
  assert.equal(a.checkpoints.length, 0);
  const atScan = [{ id: 's', widths: [1280], steps: [{ goto: '/err' }, { scan: 'x' }] }];
  const [b] = await walkFlows({ flows: atScan, stack }, atScan, { only: ['axe'] });
  assert.match(b.errors[0], /landed on the app's error page/);
  const ok = [{ id: 'o', widths: [1280], steps: [{ goto: '/login' }, { waitFor: { role: 'heading', name: 'Login' } }, { scan: 'x' }] }];
  const [c] = await walkFlows({ flows: ok, stack }, ok, { only: ['axe'] });
  assert.deepEqual(c.errors, []);
});

test('errorText is the whole text of a visible element: a hidden copy or a longer sentence is not an error', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'h', widths: [1280], steps: [{ goto: '/hid' }, { waitFor: { role: 'heading', name: 'Fine' } }, { scan: 'x' }] }];
  const [r] = await walkFlows({ flows, stack: { app: { baseUrl: base, errorText: ['Problem connecting to server. Try again.', 'Please wait'] } } }, flows, { only: ['axe'] });
  assert.deepEqual(r.errors, []);
});

test('expectStatus: scan a 404 page on purpose; another status is an error', async (t) => {
  if (skip) return t.skip(skip);
  const run = async (expectStatus) => {
    const flows = [{ id: 'nf', widths: [1280], steps: [{ goto: '/nope', ...(expectStatus ? { expectStatus } : {}) }, { scan: 'not found' }] }];
    return (await walkFlows({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'] }))[0];
  };
  assert.deepEqual((await run(404)).errors, []);
  assert.match((await run()).errors[0], /responded 404/);
  assert.match((await run(410)).errors[0], /responded 404, but this step expects 410/);
});

test('a click whose document answers 500 after the step returned is still caught before the scan', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'late', widths: [1280], steps: [{ goto: '/start' }, { click: { role: 'link', name: 'Break' } }, { scan: 'never' }] }];
  const [r] = await walkFlows({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'] });
  assert.match(r.errors[0], /responded 500/);
  assert.equal(r.checkpoints.length, 0);
});

test('each scan has its own entry with name, url and title read when it ran', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'sc', widths: [1280], steps: [{ goto: '/start' }, { scan: 'first' }, { scan: 'again' }, { click: { role: 'link', name: 'Go' } }, { scan: 'home' }] }];
  const [r] = await walkFlows({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'] });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.scanned.map((s) => [s.checkpoint, new URL(s.url).pathname, s.title]), [['first', '/start', 'Start'], ['again', '/start', 'Start'], ['home', '/slow200', 'Slow page']]);
});

import { withSetups } from './run.mjs';

test('withSetups follows after chains once each and rejects unknown setups and cycles', () => {
  const a = { id: 'a', steps: [] }, b = { id: 'b', after: 'a', steps: [] }, c = { id: 'c', after: 'b', steps: [] };
  assert.deepEqual(withSetups([c, b], [a, b, c]).map((f) => f.id), ['c', 'b', 'a']);
  assert.throws(() => withSetups([{ id: 'x', after: 'nope', steps: [] }], []), /after "nope"/);
  const p = { id: 'p', after: 'q', steps: [] }, q = { id: 'q', after: 'p', steps: [] };
  assert.throws(() => withSetups([p], [p, q]), /cycle/);
});

test('a flow with a todo step is refused before the browser starts, naming the flow and step', async () => {
  const flows = [{ id: 'sign-in', steps: [{ goto: '/login' }, { fill: { label: 'Email' }, value: 'x', todo: 'check the label on the real page' }, { scan: 's' }] }];
  await assert.rejects(walkFlows({ flows, stack: { app: { baseUrl: 'http://x.test' } } }, flows), /sign-in.*todo.*check the label on the real page/s);
});

test('a chain of three flows carries each login into the next', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [
    login,
    { id: 'mid', after: 'login', steps: [{ goto: '/mid' }] },
    { id: 'top', after: 'mid', widths: [1280], steps: [{ goto: '/top' }, { scan: 'top' }] },
  ];
  const [r] = await walkFlows({ flows, stack: { app: { baseUrl: base } } }, [flows[2]], { only: ['axe'] });
  assert.deepEqual(r.errors, []);
  assert.ok(!r.findings.some((f) => f.rule === 'image-alt'), 'the cookie set in the middle flow reached the last one');
});

test('expectStatus on a step that makes no document request is a flow error', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'spa', widths: [1280], steps: [{ goto: '/spa' }, { click: { role: 'button', name: 'Go' }, expectStatus: 404 }, { scan: 'x' }] }];
  const [r] = await walkFlows({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'] });
  assert.match(r.errors[0], /expectStatus set but the step made no document request/);
});

import { noteScanned } from './run.mjs';

test('noteScanned merges a scan whose URL differs only in the query and notes it', () => {
  const m = new Map();
  noteScanned(m, { step: 1, checkpoint: 'sign-in', url: 'https://k.test/auth?code_challenge=a&state=1' });
  noteScanned(m, { step: 1, checkpoint: 'sign-in', url: 'https://k.test/auth?code_challenge=b&state=2' });
  noteScanned(m, { step: 2, checkpoint: 'home', url: 'https://k.test/home' });
  noteScanned(m, { step: 2, checkpoint: 'home', url: 'https://k.test/home' });
  assert.deepEqual([...m.values()].map((p) => [p.url, p.queryVaries ?? false]), [['https://k.test/auth', true], ['https://k.test/home', false]]);
});

import { mkdtempSync, readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const snapPage = (label, level = 2) => `<html lang="en"><head><title>s</title></head><body><main><h1>Home</h1><nav aria-label="Main"><button>${label}</button></nav><h${level}>Section</h${level}></main></body></html>`;

test('ariaSnapshot step: --update writes the file, unchanged passes, a rename or level change is a finding with a diff, a missing file is a finding', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/snap'] = snapPage('Save');
  const dir = mkdtempSync(join(tmpdir(), 'snaps-'));
  const flows = [{ id: 'snap', widths: [320, 1280], steps: [
    { goto: '/snap' }, { ariaSnapshot: { role: 'navigation', name: 'Main' }, name: 'main-nav' },
    { ariaSnapshot: { css: 'main' }, name: 'region', widths: [320, 1280] }, { scan: 'page' },
  ] }];
  const config = { flows, stack: { app: { baseUrl: base } }, docs: { snapshots: dir } };
  const run = (opts) => walkFlows(config, flows, { only: ['axe'], ...opts }).then((r) => r[0]);
  const none = await run();
  assert.deepEqual(none.findings.filter((f) => f.rule.startsWith('aria-snapshot')).map((f) => f.rule), ['aria-snapshot-missing', 'aria-snapshot-missing', 'aria-snapshot-missing']);
  assert.match(none.findings.find((f) => f.rule === 'aria-snapshot-missing').message, /--update-snapshots/);
  const first = await run({ updateSnapshots: true });
  assert.deepEqual(first.snapshots.map((s) => s.status), ['created', 'created', 'created']);
  assert.deepEqual((await run({ updateSnapshots: true })).snapshots.map((s) => s.status), ['same', 'same', 'same'], 'unchanged files are reported too');
  assert.ok(existsSync(join(dir, 'snap', 'main-nav.yml')), 'no widths: one file, from the widest width');
  assert.ok(existsSync(join(dir, 'snap', 'region-320.yml')) && existsSync(join(dir, 'snap', 'region-1280.yml')));
  assert.match(readFileSync(join(dir, 'snap', 'main-nav.yml'), 'utf8'), /navigation "Main"[\s\S]*button "Save"/);
  assert.deepEqual((await run()).findings.filter((f) => f.rule.startsWith('aria-snapshot')), []);
  PAGES['/snap'] = snapPage('Submit', 3);
  const changed = (await run()).findings.filter((f) => f.rule === 'aria-snapshot-changed');
  assert.deepEqual(changed.map((f) => f.checkpoint).sort(), ['main-nav', 'region-1280', 'region-320'], 'one finding per file: the width is in the checkpoint');
  const nav = changed.find((f) => f.checkpoint === 'main-nav');
  assert.deepEqual([nav.source, nav.severity, nav.wcag], ['structure', 'required', ['1.3.1', '4.1.2']]);
  assert.match(nav.message, /- .*button "Save"\n\+ .*button "Submit"/);
  assert.match(changed.find((f) => f.checkpoint === 'region-1280').message, /heading "Section" \[level=2\]|\[level=3\]/);
  const upd = await run({ updateSnapshots: true });
  assert.deepEqual(upd.findings.filter((f) => f.rule.startsWith('aria-snapshot')), []);
  assert.ok(upd.snapshots.every((s) => s.status === 'updated'));
});

test('ariaSnapshot step: a hidden region, 0 or 2 matches are flow errors; checked before waiting', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/snap2'] = '<html lang="en"><head><title>s</title></head><body><main><h1>Home</h1><div class="wide" style="display:none"><p>x</p></div><button>A</button><button>B</button></main></body></html>';
  const dir = mkdtempSync(join(tmpdir(), 'snaps-'));
  const flow = (snap) => [{ id: 'snap2', widths: [1280], steps: [{ goto: '/snap2' }, snap, { scan: 'page' }] }];
  const walk = async (snap) => { const flows = flow(snap); const t0 = Date.now(); const r = (await walkFlows({ flows, stack: { app: { baseUrl: base } }, docs: { snapshots: dir } }, flows, { only: ['axe'], updateSnapshots: true }))[0]; return { r, ms: Date.now() - t0 }; };
  const hidden = await walk({ ariaSnapshot: { css: '.wide' }, name: 'wide' });
  assert.match(hidden.r.errors[0], /ariaSnapshot `wide`: region not visible at 1280px; set `widths`/);
  assert.ok(!existsSync(join(dir, 'snap2', 'wide.yml')), 'never written');
  const none = await walk({ ariaSnapshot: { css: '.nope' }, name: 'nope' });
  assert.match(none.r.errors[0], /ariaSnapshot `nope`: 0 elements match/);
  assert.ok(none.ms < 10000, 'no 30 s wait');
  const many = await walk({ ariaSnapshot: { role: 'button' }, name: 'btns' });
  assert.match(many.r.errors[0], /ariaSnapshot `btns`: 2 elements match/);
});

test('orphan snapshot files are listed after a walk and deleted only with pruneSnapshots', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/snap3'] = '<html lang="en"><head><title>s</title></head><body><main><h1>Home</h1></main></body></html>';
  const dir = mkdtempSync(join(tmpdir(), 'snaps-'));
  mkdirSync(join(dir, 'snap3'));
  writeFileSync(join(dir, 'snap3', 'old.yml'), '- a\n');
  const flows = [{ id: 'snap3', widths: [1280], steps: [{ goto: '/snap3' }, { ariaSnapshot: { css: 'main' }, name: 'main' }, { scan: 'page' }] }];
  const config = { flows, stack: { app: { baseUrl: base } }, docs: { snapshots: dir } };
  const run = (opts) => walkFlows(config, flows, { only: ['axe'], ...opts }).then((r) => r[0]);
  const listed = await run({ updateSnapshots: true });
  assert.deepEqual(listed.orphans.map((f) => f.slice(-7)), ['old.yml']);
  assert.ok(existsSync(join(dir, 'snap3', 'old.yml')), 'update alone keeps it');
  const pruned = await run({ updateSnapshots: true, pruneSnapshots: true });
  assert.ok(!existsSync(join(dir, 'snap3', 'old.yml')));
  assert.deepEqual(pruned.snapshots.filter((x) => x.status === 'pruned').map((x) => x.file.slice(-7)), ['old.yml']);
  assert.deepEqual((await run()).orphans, []);
});
