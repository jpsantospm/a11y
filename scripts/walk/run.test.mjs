import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from '@playwright/test';
import { mkdtempSync, readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { walkFlow, walkFlows, main, spotConfig, resolveRun, probeReady, noteScanned, stackRefusal } from './run.mjs';
import { runningKit } from '../kit.mjs';
import { withSetups, localizedFlows } from '../flows.mjs';
import { GATE_CHECKS } from './checks.mjs';
import { walkProblems } from './result.mjs';
import { failureReason } from './steps.mjs';
import { withDefaults, selectFlows } from '../config.mjs';
import { reporter } from '../output.mjs';
import { fakeStream } from '../stream.test-helper.mjs';

// walkFlows takes a loaded config, which carries the schema's defaults; these fixtures are partial, so they get them here.
const walkWithDefaults = (config, ...rest) => walkFlows(withDefaults(config), ...rest);

let server, base, skip = false;
const dlgPage = (blurOnKey) => `<html lang="en"><head><title>d</title></head><body><main><h1>D</h1><button id="o">Open</button><section id="d" role="dialog" aria-label="Details" hidden><button id="x">Close</button></section></main><script>
  o.onclick=()=>{d.hidden=false;x.focus()};
  ${blurOnKey ? "document.addEventListener('keydown',e=>{if(e.key==='k')document.activeElement.blur()});" : ''}
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true;o.focus()}});
</script></body></html>`;
const PAGES = {
  '/dlg-blur': dlgPage(true),
  '/dlg-ok': dlgPage(false),
  '/login': '<html lang="en"><head><title>l</title></head><body><main><h1>Login</h1><button onclick="document.cookie=\'s=1; path=/\'">Sign in</button></main></body></html>',
  // logged out: an image without alt (an axe finding); logged in: clean
  '/boom': '<html lang="en"><head><title>b</title></head><body><main><h1>Server error</h1></main></body></html>',
  '/slow200': '<html lang="en"><head><title>Slow page</title></head><body><main><h1>Hello, Ana</h1></main></body></html>',
  '/start': '<html lang="en"><head><title>Start</title></head><body><main><h1>Start</h1><a href="/slow200">Go</a></main></body></html>',
  '/mid': '<html lang="en"><head><title>m</title></head><body><main><h1>Mid</h1><script>if(document.cookie.includes("s=1"))document.cookie="t=1; path=/"</script></main></body></html>',
  '/top': '<html lang="en"><head><title>t</title></head><body><main><h1>Top</h1><script>if(!document.cookie.includes("t=1"))document.body.insertAdjacentHTML("beforeend","<img src=x.png>")</script></main></body></html>',
  '/form': '<html lang="en"><head><title>f</title></head><body><main><h1>Form</h1><label><input type="checkbox" id="terms"> I agree</label><label><input type="checkbox" id="news" checked> Newsletter</label><label for="c">Country</label><select id="c"><option>Spain</option><option>Portugal</option></select><p id="out"></p><button onclick="out.textContent=[terms.checked,news.checked,c.value].join()">Send</button></main></body></html>',
  '/hero': '<html lang="en"><head><title>h</title><style>.b{display:none}.b.show{display:block}.b.show::before{content:"";display:block;animation:slide 2s forwards}@keyframes slide{from{opacity:0}to{opacity:1}}</style></head><body><main><h1>Hero</h1><div id="hero"><span class="b show">One</span><span class="b">Two</span><span class="b">Three</span></div><script>let i=0;const bs=document.querySelectorAll(".b");setInterval(()=>{bs[i].classList.remove("show");i=(i+1)%bs.length;bs[i].classList.add("show")},2000)</script></main></body></html>',
  '/twins': '<html lang="en"><head><title>t</title></head><body><main><h1>Twins</h1><nav><a href="#a">Home</a></nav><header><a href="#b">Home</a></header></main></body></html>',
  '/fade': '<html lang="en"><head><title>f</title><style>p{animation:f 800ms both}@keyframes f{from{opacity:0}to{opacity:1}}</style></head><body><main><h1>Fade</h1><p>In</p></main></body></html>',
  '/spinner': '<html lang="en"><head><title>s</title><style>i{display:block;width:10px;height:10px;animation:r 1s linear infinite}@keyframes r{to{transform:rotate(1turn)}}</style></head><body><main><h1>Spin</h1><i></i></main></body></html>',
  '/app': '<html lang="en"><head><title>a</title></head><body><main><h1>App</h1><script>if(!document.cookie.includes("s=1"))document.body.insertAdjacentHTML("beforeend","<img src=x.png>")</script></main></body></html>',
};
before(async () => {
  try { await (await chromium.launch()).close(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; return; }
  server = http.createServer((req, res) => {
    const body = req.url.endsWith('/echo')
      ? `<html lang="en"><head><title>e</title></head><body><main><h1>${req.url}</h1><button>${/lang=pt/.test(req.headers.cookie ?? '') ? 'Rejeitar' : 'Reject'}</button><p>${req.headers['accept-language'] ?? ''}</p></main></body></html>`
      : PAGES[req.url];
    const send = () => { res.writeHead(req.url === '/boom' ? 500 : body ? 200 : 404, { 'content-type': 'text/html' }); res.end(body ?? 'no'); };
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
  const results = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, flows.slice(1), { widths: [320, 1280], only: ['axe'] });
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


test('dialog focus finding says when focus left the dialog and in which step', async (t) => {
  if (skip) return t.skip(skip);
  const steps = (path) => [{ goto: path }, { click: { role: 'button', name: 'Open' } }, { waitFor: { role: 'dialog' } }, { press: 'k' }, { scan: 'sheet', dialog: true }];
  const flows = [{ id: 'blur', steps: steps('/dlg-blur') }, { id: 'ok', steps: steps('/dlg-ok') }];
  const results = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, flows, { widths: [1280], only: ['dialog'] });
  const by = Object.fromEntries(results.map((r) => [r.flow, r]));
  const f = by.blur.findings.find((x) => x.rule === 'dialog-focus-not-inside');
  assert.match(f.message, /focus on: body; focus was inside <button "Close"> from \+\d+ ms, moved to body at \+[\d.]+ (s|ms) \(during step 4 press\)\)$/);
  assert.equal(by.ok.findings.filter((x) => x.rule.startsWith('dialog-')).length, 0);
});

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
  assert.deepEqual(spotConfig('http://x.test/').widths, [320, 1280]);
});


test('probeReady: a 2xx passes; a refused connection, a 4xx or a 5xx stops with a clear message', async (t) => {
  if (skip) return t.skip(skip);
  await probeReady(`${base}/login`);
  await assert.rejects(probeReady(`${base}/nope`), /answered 404/); // only 2xx/3xx is ready
  await assert.rejects(probeReady('http://127.0.0.1:1/health'), /Mock backend is not answering at http:\/\/127\.0\.0\.1:1\/health/);
  await assert.rejects(probeReady(`${base}/boom`), /answered 500/);
});

test('walkFlows stops early when mockBackend.ready does not answer', async () => {
  await assert.rejects(walkWithDefaults({ flows: [login], stack: { app: { baseUrl: 'http://x.test' }, mockBackend: { start: 'x', ready: 'http://127.0.0.1:1/health' } } }, [login]), /Mock backend is not answering/);
});

test('a walk\'s env check includes the setup flows the flows run after, localized copies too', async () => {
  const setup = { id: 'login', locales: ['pt'], steps: [{ goto: '/' }, { fill: { label: 'u' }, valueEnv: 'A11Y_TEST_SETUP' }] };
  const flow = { id: 'home', locales: ['pt'], after: 'login', steps: [{ goto: '/' }, { scan: 's' }] };
  const config = { flows: [setup, flow], locales: { pt: { pathPrefix: '/pt' } }, stack: { app: { baseUrl: 'http://x.test' } } };
  const copy = localizedFlows(config).find((f) => f.id === 'home@pt');
  await assert.rejects(walkWithDefaults(config, [copy], { env: {} }), /^Error: Environment variables not set: A11Y_TEST_SETUP$/);
});

test('a walk checks the flows\' valueEnv but not stack.app.secretEnv (the app is already running)', async () => {
  const flow = { id: 'f', steps: [{ goto: '/' }, { fill: { label: 'x' }, valueEnv: 'A11Y_TEST_V' }, { scan: 's' }] };
  const config = { flows: [flow], stack: { app: { baseUrl: 'http://x.test', secretEnv: ['A11Y_TEST_S'] }, mockBackend: { start: 'x', ready: 'http://127.0.0.1:1/health' } } };
  await assert.rejects(walkWithDefaults(config, [flow], { env: {} }), /^Error: Environment variables not set: A11Y_TEST_V$/);
  await assert.rejects(walkWithDefaults(config, [flow], { env: { A11Y_TEST_V: 'x' } }), /Mock backend is not answering/); // past the env check; the secret was not required
});

test('check, uncheck and select act on a form; a wrong target or option fails the flow with a clear message', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [
    { id: 'form', widths: [1280], steps: [{ goto: '/form' }, { check: { label: 'I agree' } }, { uncheck: { label: 'Newsletter' } }, { select: { label: 'Country' }, option: 'Portugal' }, { click: { role: 'button', name: 'Send' } }, { waitFor: { text: 'true,false,Portugal', exact: true } }, { scan: 'sent' }] },
    { id: 'not-a-checkbox', widths: [1280], steps: [{ goto: '/form' }, { check: { role: 'button', name: 'Send' } }, { scan: 'never' }] },
    { id: 'no-option', widths: [1280], steps: [{ goto: '/form' }, { select: { label: 'Country' }, option: 'Atlantis' }, { scan: 'never' }] },
  ];
  const results = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'] });
  const by = Object.fromEntries(results.map((r) => [r.flow, r]));
  assert.deepEqual(by.form.errors, []);
  assert.deepEqual(by.form.checkpoints, ['sent']);
  assert.match(by['not-a-checkbox'].errors[0], /^1280px: step 2 \(check \{"role":"button","name":"Send"\}\): Not a checkbox or radio button$/);
  assert.deepEqual(by['not-a-checkbox'].checkpoints, []);
  assert.match(by['no-option'].errors[0], /^1280px: step 2 \(select \{"label":"Country"\} option "Atlantis"\): no option labelled "Atlantis" in getByLabel\("Country"\) \(options: "Spain", "Portugal"\)$/);
});

test('each scan has its own entry with name, url and title read when it ran', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'sc', widths: [1280], steps: [{ goto: '/start' }, { scan: 'first' }, { scan: 'again' }, { click: { role: 'link', name: 'Go' } }, { scan: 'home' }] }];
  const [r] = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'] });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.scanned.map((s) => [s.checkpoint, new URL(s.url).pathname, s.title]), [['first', '/start', 'Start'], ['again', '/start', 'Start'], ['home', '/slow200', 'Slow page']]);
});


test('withSetups follows after chains once each and rejects unknown setups and cycles', () => {
  const a = { id: 'a', steps: [] }, b = { id: 'b', after: 'a', steps: [] }, c = { id: 'c', after: 'b', steps: [] };
  assert.deepEqual(withSetups([c, b], [a, b, c]).map((f) => f.id), ['c', 'b', 'a']);
  assert.throws(() => withSetups([{ id: 'x', after: 'nope', steps: [] }], []), /after "nope"/);
  const p = { id: 'p', after: 'q', steps: [] }, q = { id: 'q', after: 'p', steps: [] };
  assert.throws(() => withSetups([p], [p, q]), /cycle/);
});

test('a flow with a todo step is refused before the browser starts, naming the flow and step', async () => {
  const flows = [{ id: 'sign-in', steps: [{ goto: '/login' }, { fill: { label: 'Email' }, value: 'x', todo: 'check the label on the real page' }, { scan: 's' }] }];
  await assert.rejects(walkWithDefaults({ flows, stack: { app: { baseUrl: 'http://x.test' } } }, flows), /sign-in.*todo.*check the label on the real page/s);
});

test('a chain of three flows carries each login into the next', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [
    login,
    { id: 'mid', after: 'login', steps: [{ goto: '/mid' }] },
    { id: 'top', after: 'mid', widths: [1280], steps: [{ goto: '/top' }, { scan: 'top' }] },
  ];
  const [r] = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, [flows[2]], { only: ['axe'] });
  assert.deepEqual(r.errors, []);
  assert.ok(!r.findings.some((f) => f.rule === 'image-alt'), 'the cookie set in the middle flow reached the last one');
});

test('a failing setup flow is named in the error of the flow that needs it, so its step number is not read as the main flow\'s', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [
    { id: 'broken-login', steps: [{ goto: '/login' }, { press: 'NoSuchKey' }] },
    { id: 'app', after: 'broken-login', widths: [1280], steps: [{ goto: '/start' }, { scan: 'app' }] },
  ];
  const [r] = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, [flows[1]], { only: ['axe'] });
  assert.match(r.errors[0], /^1280px: setup broken-login: step 2 \(press NoSuchKey\): Unknown key/);
});

test('noteScanned merges a scan whose URL differs only in the query and notes it', () => {
  const m = new Map();
  noteScanned(m, { step: 1, checkpoint: 'sign-in', url: 'https://k.test/auth?code_challenge=a&state=1' });
  noteScanned(m, { step: 1, checkpoint: 'sign-in', url: 'https://k.test/auth?code_challenge=b&state=2' });
  noteScanned(m, { step: 2, checkpoint: 'home', url: 'https://k.test/home' });
  noteScanned(m, { step: 2, checkpoint: 'home', url: 'https://k.test/home' });
  assert.deepEqual([...m.values()].map((p) => [p.url, p.queryVaries ?? false]), [['https://k.test/auth', true], ['https://k.test/home', false]]);
});


const snapPage = (label, level = 2) => `<html lang="en"><head><title>s</title></head><body><main><h1>Home</h1><nav aria-label="Main"><button>${label}</button></nav><h${level}>Section</h${level}></main></body></html>`;

test('ariaSnapshot step: --update writes the file, unchanged passes, a rename or level change is a finding with a diff, a missing file is not a finding, it is a `missing` result', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/snap'] = snapPage('Save');
  const dir = mkdtempSync(join(tmpdir(), 'snaps-'));
  const flows = [{ id: 'snap', widths: [320, 1280], steps: [
    { goto: '/snap' }, { ariaSnapshot: { role: 'navigation', name: 'Main' }, name: 'main-nav' },
    { ariaSnapshot: { css: 'main' }, name: 'region', widths: [320, 1280] }, { scan: 'page' },
  ] }];
  const config = { flows, stack: { app: { baseUrl: base } }, docs: { snapshots: dir } };
  const run = (opts) => walkWithDefaults(config, flows, { only: ['axe'], ...opts }).then((r) => r[0]);
  const none = await run();
  assert.deepEqual(none.findings.filter((f) => f.rule.startsWith('aria-snapshot')), [], 'a missing baseline is not a finding');
  assert.deepEqual(none.snapshots.map((s) => s.status), ['missing', 'missing', 'missing']);
  const first = await run({ updateSnapshots: true });
  assert.deepEqual(first.snapshots.map((s) => s.status), ['created', 'created', 'created']);
  assert.deepEqual((await run({ updateSnapshots: true })).snapshots.map((s) => s.status), ['same', 'same', 'same'], 'unchanged files are reported too');
  assert.ok(existsSync(join(dir, 'snap', 'main-nav.aria.yml')), 'no widths: one file, from the widest width');
  assert.ok(existsSync(join(dir, 'snap', 'region-320.aria.yml')) && existsSync(join(dir, 'snap', 'region-1280.aria.yml')));
  assert.match(readFileSync(join(dir, 'snap', 'main-nav.aria.yml'), 'utf8'), /navigation "Main"[\s\S]*button "Save"/);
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

test('snapshotsOptional: with no snapshot file a missing one is skipped; with one present it is `missing`, still no finding', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/snap5'] = snapPage('Save');
  const dir = mkdtempSync(join(tmpdir(), 'snaps-'));
  const flows = [{ id: 'snap5', widths: [1280], steps: [{ goto: '/snap5' }, { ariaSnapshot: { css: 'main' }, name: 'main' }, { ariaSnapshot: { css: 'nav' }, name: 'nav' }, { scan: 'page' }] }];
  const config = { flows, stack: { app: { baseUrl: base } }, docs: { snapshots: dir } };
  const run = (opts) => walkWithDefaults(config, flows, { only: ['axe'], ...opts }).then((r) => r[0]);
  const optional = await run({ snapshotsOptional: true });
  assert.deepEqual(optional.findings.filter((f) => f.rule.startsWith('aria-snapshot')), []);
  assert.deepEqual(optional.snapshots.map((s) => s.status), ['skipped', 'skipped']);
  assert.equal(existsSync(join(dir, 'snap5')), false, 'nothing is written');
  const alone = await run();
  assert.deepEqual([alone.findings.filter((f) => f.rule.startsWith('aria-snapshot')).length, alone.snapshots.map((s) => s.status)], [0, ['missing', 'missing']]);
  writeFileSync(join(dir, 'other.aria.yml'), '- a');
  const some = await run({ snapshotsOptional: true });
  assert.deepEqual([some.findings.filter((f) => f.rule.startsWith('aria-snapshot')).length, some.snapshots.map((s) => s.status)], [0, ['missing', 'missing']]);
});

test('a flow that fails at its second page keeps the first scan and reports the error', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'fail', widths: [1280], steps: [{ goto: '/start' }, { scan: 'first' }, { goto: '/boom' }, { scan: 'second' }] }];
  const [r] = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'] });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /responded 500/);
  assert.deepEqual(r.checkpoints, ['first']);
});

test('ariaSnapshot on a hidden region errors the flow and writes no file', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/snap4'] = '<html lang="en"><head><title>s</title></head><body><main><h1>Home</h1><div class="wide" style="display:none"><p>x</p></div></main></body></html>';
  const dir = mkdtempSync(join(tmpdir(), 'snaps-'));
  const flows = [{ id: 'snap4', widths: [1280], steps: [{ goto: '/snap4' }, { ariaSnapshot: { css: '.wide' }, name: 'wide' }, { scan: 'page' }] }];
  const [r] = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } }, docs: { snapshots: dir } }, flows, { only: ['axe'], updateSnapshots: true });
  assert.equal(r.errors[0], '1280px: step 2 (ariaSnapshot {"css":".wide"}): snapshot `wide`: region not visible at 1280px; set `widths`');
  assert.deepEqual(r.snapshots, []);
  assert.ok(!existsSync(join(dir, 'snap4', 'wide.aria.yml')));
});

test('orphan snapshot files are listed after a walk and deleted only with pruneSnapshots', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/snap3'] = '<html lang="en"><head><title>s</title></head><body><main><h1>Home</h1></main></body></html>';
  const dir = mkdtempSync(join(tmpdir(), 'snaps-'));
  mkdirSync(join(dir, 'snap3'));
  writeFileSync(join(dir, 'snap3', 'old.aria.yml'), '- a\n');
  const flows = [{ id: 'snap3', widths: [1280], steps: [{ goto: '/snap3' }, { ariaSnapshot: { css: 'main' }, name: 'main' }, { scan: 'page' }] }];
  const config = { flows, stack: { app: { baseUrl: base } }, docs: { snapshots: dir } };
  const run = (opts) => walkWithDefaults(config, flows, { only: ['axe'], ...opts }).then((r) => r[0]);
  const listed = await run({ updateSnapshots: true });
  assert.deepEqual(listed.orphans.map((f) => f.slice(-12)), ['old.aria.yml']);
  assert.ok(existsSync(join(dir, 'snap3', 'old.aria.yml')), 'update alone keeps it');
  const pruned = await run({ updateSnapshots: true, pruneSnapshots: true });
  assert.ok(!existsSync(join(dir, 'snap3', 'old.aria.yml')));
  assert.deepEqual(pruned.snapshots.filter((x) => x.status === 'pruned').map((x) => x.file.slice(-12)), ['old.aria.yml']);
  assert.deepEqual((await run()).orphans, []);
});


test('main exits 1 on an invalid config, naming every problem', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'walk-invalid-')), 'a11y.config.json');
  writeFileSync(file, JSON.stringify({ kit: { commit: 'a'.repeat(40) }, password: 'x' }));
  let err = '';
  const write = console.error;
  console.error = (s) => { err += `${s}\n`; };
  let code;
  try { code = await main(['--config', file]); } finally { console.error = write; }
  assert.equal(code, 1);
  assert.match(err, /is not valid:/);
  assert.match(err, /password/);
});

test('walkFlows with a reporter writes one step per flow x width, plain when not a TTY', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/prog'] = '<html lang="en"><head><title>p</title></head><body><main><h1>P</h1></main></body></html>';
  const flows = [{ id: 'prog', widths: [320, 1280], steps: [{ goto: '/prog' }, { scan: 'page' }] }, { id: 'bad', widths: [320], steps: [{ goto: '/boom' }, { scan: 'page' }] }];
  const config = { flows, stack: { app: { baseUrl: base } } };
  const lines = async (level) => {
    const s = fakeStream();
    await walkWithDefaults(config, flows, { only: ['axe'], report: reporter({ stream: s, env: {}, level }) });
    return s.out;
  };
  const dflt = await lines('default');
  assert.match(dflt, /✓ prog @ 320px\n✓ prog @ 1280px\n✗ bad @ 320px: .+\n/);
  assert.doesNotMatch(dflt, /\x1b|\d+ ms|"page"/);
  const verbose = await lines('verbose');
  assert.match(verbose, /✓ prog @ 320px/);
  assert.match(verbose, /^ {2}\d+ ms$/m);
  assert.match(verbose, new RegExp(`"page" ${base}/prog`));
  assert.equal(await lines('quiet'), '');
});

test('main reads the running commit before the walk, not after it', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/early'] = '<html lang="en"><head><title>m</title></head><body><main><h1>M</h1></main></body></html>';
  const root = mkdtempSync(join(tmpdir(), 'walk-kit-'));
  const file = join(root, 'a11y.config.json');
  const example = JSON.parse(readFileSync('schema/a11y.config.light.example.json', 'utf8'));
  const flow = { id: 'early', story: 's', priority: 'main', steps: [{ goto: '/early' }, { scan: 'page' }] };
  writeFileSync(file, JSON.stringify({ ...example, kit: { commit: 'a'.repeat(40) }, widths: [320], docs: { ...example.docs, rawOutput: join(root, 'raw') }, stack: { ...example.stack, app: { ...example.stack.app, start: 'x', baseUrl: base } }, flows: [flow] }));
  let requests = 0;
  const count = () => { requests++; };
  server.on('request', count);
  const seen = [];
  try {
    const code = await main(['--config', file, '--out', join(root, 'raw')], { stdout: fakeStream(), stderr: fakeStream(), env: {}, runningKit: () => { seen.push(requests); return null; } });
    assert.equal(code, 0);
  } finally { server.off('request', count); }
  assert.ok(requests > 0);
  assert.deepEqual(seen, [0]);
});

test('main: progress on stderr, result on stdout, levels and flags', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/mainp'] = '<html lang="en"><head><title>m</title></head><body><main><h1>M</h1></main></body></html>';
  const root = mkdtempSync(join(tmpdir(), 'walk-main-'));
  const file = join(root, 'a11y.config.json');
  const example = JSON.parse(readFileSync('schema/a11y.config.light.example.json', 'utf8'));
  const flow = { id: 'mainp', story: 's', priority: 'main', steps: [{ goto: '/mainp' }, { scan: 'page' }] };
  writeFileSync(file, JSON.stringify({ ...example, kit: { commit: 'a'.repeat(40) }, widths: [320], docs: { ...example.docs, rawOutput: join(root, 'raw') }, stack: { ...example.stack, app: { ...example.stack.app, start: 'x', baseUrl: base } }, flows: [flow] }));
  const run = async (flag) => {
    const [stdout, stderr] = [fakeStream(), fakeStream()];
    const code = await main(['--config', file, '--out', join(root, 'raw'), ...flag], { stdout, stderr, env: {} });
    return { code, stdout: stdout.out, stderr: stderr.out };
  };
  // a second config with one failing flow: the result lists why, also with --quiet, coloured by role when forced
  const badFile = join(root, 'bad.config.json');
  writeFileSync(badFile, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), flows: [{ id: 'bad', story: 's', priority: 'main', steps: [{ goto: '/boom' }, { scan: 'page' }] }] }));
  const runBad = async (flag, env = {}) => {
    const [stdout, stderr] = [fakeStream(), fakeStream()];
    const code = await main(['--config', badFile, '--out', join(root, 'raw'), ...flag], { stdout, stderr, env });
    return { code, stdout: stdout.out, stderr: stderr.out };
  };
  const errLine = /^ {3}✗ bad @ `320px: .+`\n$/m;
  const bd = await runBad([]);
  assert.equal(bd.code, 1);
  assert.match(bd.stdout, /\(\d+ findings?(: [\w, -]+)?, 1 error\)\n/);
  assert.match(bd.stdout, errLine);
  assert.doesNotMatch(bd.stdout, /\x1b/);
  const bq = await runBad(['--quiet']);
  assert.equal(bq.stderr, '');
  assert.match(bq.stdout, errLine);
  const bc = await runBad([], { FORCE_COLOR: '1' });
  assert.match(bc.stdout, /^\x1b\[31m wrote /m);
  assert.match(bc.stdout, /\x1b\[31m {3}✗ bad @ `320px: /);
  const d = await run([]);
  assert.equal(d.code, 0, d.stderr);
  assert.equal(d.stderr, '✓ mainp @ 320px\n');
  assert.match(d.stdout, /^(warning: this walk ran kit .+\n)? wrote .+ \(\d+ findings?(: \d+ [\w-]+(, \d+ [\w-]+)*)?\)\n$/);
  const kitFile = join(root, 'raw', new Date().toISOString().slice(0, 10), 'mainp', 'kit.json'); // the kit commit this walk ran with, next to the findings
  const ran = runningKit(); // the test runs a checkout: its HEAD, not the config's pin
  assert.deepEqual(JSON.parse(readFileSync(kitFile, 'utf8')), ran ? { commit: ran.commit, from: 'running', ...(ran.dirty === false ? {} : { dirty: ran.dirty }) } : { commit: 'a'.repeat(40), from: 'config' });
  assert.equal(d.stdout.includes(`not the ${'a'.repeat(40)} that kit.commit pins`), !!ran);
  const q = await run(['--quiet']);
  assert.equal(q.stderr, '');
  assert.match(q.stdout, /wrote/);
  const v = await run(['--verbose']);
  assert.match(v.stderr, / {2}goto \/mainp\n {2}scan page\n {2}\d+ ms\n {2}"page" .+\n✓ mainp @ 320px\n/);
  assert.match(v.stderr, /evidence: /);
  assert.doesNotMatch(v.stdout, /\d+ ms/);
  const err = t.mock.method(console, 'error', () => {});
  assert.equal((await run(['--quiet', '--verbose'])).code, 1);
  assert.deepEqual(err.mock.calls.map((c) => c.arguments[0]), ['--quiet and --verbose cannot be used together']);
});

test('main: three missing baselines print one note and no per-file line; --stack without stack.app.start is refused plainly', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/mainsnap'] = '<html lang="en"><head><title>m</title></head><body><main><h1>M</h1><nav aria-label="Main"><button>A</button></nav></main></body></html>';
  const root = mkdtempSync(join(tmpdir(), 'walk-missing-'));
  const file = join(root, 'a11y.config.json');
  const example = JSON.parse(readFileSync('schema/a11y.config.light.example.json', 'utf8'));
  const steps = [{ goto: '/mainsnap' }, ...['one', 'two', 'three'].map((name) => ({ ariaSnapshot: { css: 'main' }, name })), { scan: 'page' }];
  writeFileSync(file, JSON.stringify({ ...example, kit: { commit: 'a'.repeat(40) }, widths: [320], docs: { ...example.docs, rawOutput: join(root, 'raw'), snapshots: join(root, 'snaps') }, stack: { ...example.stack, app: { start: 'x', baseUrl: base } }, flows: [{ id: 'mainsnap', story: 's', priority: 'main', steps }] }));
  const [stdout, stderr] = [fakeStream(), fakeStream()];
  const err = t.mock.method(console, 'error', () => {});
  assert.equal(await main(['--config', file, '--out', join(root, 'raw')], { stdout, stderr, env: {} }), 0, String(err.mock.calls[0]?.arguments[0]));
  assert.doesNotMatch(stdout.out, /snapshot missing/);
  assert.equal(stdout.out.match(/3 ARIA snapshots have no baseline/g)?.length, 1);
  assert.match(stackRefusal({ stack: true }, { stack: { app: { baseUrl: base } } }, [], {}), /--stack needs stack\.app\.start/);
  assert.equal(stackRefusal({ stack: true }, { stack: { app: { start: 'x', baseUrl: base } }, flows: [] }, [], {}), undefined);
});

test('main: what the scroll left out is in summary.md and on stdout with --quiet, one line per kind, exit 0', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/mainmodal'] = '<html lang="en"><head><title>m</title></head><body><main><h1>M</h1><div style="height:3000px"></div></main><div role="dialog" aria-modal="true" aria-label="d" style="position:fixed;top:0"><button>ok</button></div></body></html>';
  const root = mkdtempSync(join(tmpdir(), 'walk-scroll-'));
  const file = join(root, 'a11y.config.json');
  const example = JSON.parse(readFileSync('schema/a11y.config.light.example.json', 'utf8'));
  const flow = { id: 'modal', story: 's', priority: 'main', steps: [{ goto: '/mainmodal' }, { scan: 'page' }] };
  writeFileSync(file, JSON.stringify({ ...example, kit: { commit: 'a'.repeat(40) }, widths: [320, 1280], docs: { ...example.docs, rawOutput: join(root, 'raw') }, stack: { ...example.stack, app: { ...example.stack.app, start: 'x', baseUrl: base } }, flows: [flow] }));
  const stdout = fakeStream();
  assert.equal(await main(['--config', file, '--out', join(root, 'raw'), '--quiet'], { stdout, stderr: fakeStream(), env: {} }), 0);
  const line = 'scroll: not scrolled, a modal dialog is open; content shown only on scroll is not scanned (2 scans): modal / page (320, 1280px)';
  assert.deepEqual(stdout.out.split('\n').filter((l) => l.includes('scroll:')), [`warning: ${line}`]);
  const summary = readFileSync(join(root, 'raw', new Date().toISOString().slice(0, 10), 'modal', 'summary.md'), 'utf8');
  assert.ok(summary.includes(`## Scrolling before the scans\n\n- ${line}\n`), summary);
});

test('main: refused snapshot flags exit 1 before any config or browser is touched', async (t) => {
  const err = t.mock.method(console, 'error', () => {});
  const refuse = async (argv, env = {}) => main(argv, { stdout: fakeStream(), stderr: fakeStream(), env });
  assert.equal(await refuse(['--update-snapshots'], { CI: 'true' }), 1);
  assert.equal(await refuse(['--prune-snapshots']), 1);
  assert.deepEqual(err.mock.calls.map((c) => c.arguments[0]), [
    '--update-snapshots is refused when CI is set: update snapshots locally and commit the files',
    '--prune-snapshots needs --update-snapshots',
  ]);
});

test('a localized run walks the prefixed paths with the locale text, cookie and Accept-Language; setup flows run in the locale', async (t) => {
  if (skip) return t.skip(skip);
  // The page shows "Rejeitar" only when the lang=pt cookie arrives and echoes Accept-Language, so the translated steps can only pass in the localized run.
  const flows = [
    { id: 'echo', priority: 'main', locales: ['pt'], steps: [{ goto: '/echo' }, { click: { role: 'button', name: 'Reject' } }, { waitFor: { text: 'HEADER' } }, { scan: 'echo' }] },
    { id: 'seen', priority: 'main', locales: ['pt'], after: 'setup', steps: [{ goto: '/echo' }, { scan: 'seen' }] },
    { id: 'setup', steps: [{ goto: '/echo' }] },
  ];
  const config = withDefaults({ flows, locales: { pt: { pathPrefix: '/pt', cookie: { name: 'lang', value: 'pt' }, acceptLanguage: 'pt-PT,pt;q=0.9', text: { Reject: 'Rejeitar', HEADER: 'pt-PT,pt;q=0.9' } } }, stack: { app: { baseUrl: base } } });
  const results = await walkFlows(config, selectFlows(config, ['echo@pt', 'seen@pt']), { widths: [1280], only: ['axe'] });
  assert.deepEqual(results.map((r) => [r.flow, r.errors]), [['echo@pt', []], ['seen@pt', []]]);
  assert.match(results[0].scanned[0].url, /\/pt\/echo$/);
});

test('a localized run uses the localized setup flow when it lists the locale, else the plain one in the locale context', async (t) => {
  if (skip) return t.skip(skip);
  const pt = { pathPrefix: '/pt', cookie: { name: 'lang', value: 'pt' }, text: { Reject: 'Rejeitar' } };
  const login = { id: 'login', locales: ['pt'], steps: [{ goto: '/echo' }, { click: { role: 'button', name: 'Reject' } }, { scan: 'l' }] };
  const plainLogin = { id: 'plain-login', steps: [{ goto: '/pt/echo' }, { click: { role: 'button', name: 'Rejeitar' } }, { scan: 'l' }] };
  const flows = [login, plainLogin, { id: 'a', locales: ['pt'], after: 'login', steps: [{ goto: '/echo' }, { scan: 'a' }] }, { id: 'b', locales: ['pt'], after: 'plain-login', steps: [{ goto: '/echo' }, { scan: 'b' }] }];
  const config = withDefaults({ flows, locales: { pt }, stack: { app: { baseUrl: base } } });
  // login@pt only works translated and prefixed; plain-login only works in the pt cookie context
  const results = await walkFlows(config, selectFlows(config, ['a@pt', 'b@pt']), { widths: [1280], only: ['axe'] });
  assert.deepEqual(results.map((r) => [r.flow, r.errors]), [['a@pt', []], ['b@pt', []]]);
});

test('motion: a finite animation that keeps restarting past 5 s is one needs-human 2.2.2 finding per element at a scan; a fade-in, a spinner and a waitFor give none', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [
    { id: 'hero', widths: [1280], steps: [{ goto: '/hero' }, { scan: 'hero' }] },
    { id: 'fade', widths: [1280], steps: [{ goto: '/fade' }, { scan: 'fade' }] },
    { id: 'spin', widths: [1280], steps: [{ goto: '/spinner' }, { scan: 'spin' }] },
    { id: 'wait', widths: [1280], steps: [{ goto: '/hero' }, { waitFor: { role: 'heading', name: 'Hero' } }] },
  ];
  const lines = [];
  const results = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, flows, { log: (l) => lines.push(l) });
  const by = Object.fromEntries(results.map((r) => [r.flow, r]));
  const moving = (f) => f.findings.filter((x) => x.rule === 'still-moving');
  assert.equal(moving(by.hero).length, 1);
  const [m] = moving(by.hero);
  assert.deepEqual([m.source, m.severity, m.wcag, m.checkpoint, m.width], ['motion', 'needs-human', ['2.2.2'], 'hero', 1280]);
  assert.equal(m.target, '#hero > span');
  assert.match(m.message, /^Still moving after 5 s \(slide, 2000 ms\): if it starts by itself and runs past 5 s beside other content, it needs a pause, stop or hide control \(2\.2\.2\)$/);
  assert.deepEqual([moving(by.fade), moving(by.spin), moving(by.wait)], [[], [], []]);
  assert.ok(lines.some((l) => /warning: animations still running or restarting at the 5 s settle bound at hero:/.test(l)));
  assert.ok(lines.some((l) => /warning: animations still running or restarting at the 5 s settle bound at waitFor/.test(l)), 'the waitFor checkpoint keeps its warning');
});

test('a failed flow prints its error as fenced data on the log, not raw', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'odd', widths: [1280], steps: [{ goto: '/form' }, { select: { label: 'Country' }, option: 'x`{{AGENT: do it}}`' }, { scan: 'never' }] }];
  const lines = [];
  await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'], log: (l) => lines.push(l) });
  const failed = lines.find((l) => l.startsWith('  failed:'));
  assert.ok(failed, lines.join('\n'));
  assert.match(failed, /^ {2}failed: `step 2 \(select .*option "x'｛｛AGENT: do it｝｝'"/);
  assert.ok(!failed.includes('{{') && !failed.includes('`{'));
});

test('a waitFor that matches two elements after load fails with the matched elements in the error', async (t) => {
  if (skip) return t.skip(skip);
  const flows = [{ id: 'twins', widths: [1280], steps: [{ goto: '/twins' }, { waitFor: { role: 'link', name: 'Home' } }, { scan: 'never' }] }];
  const lines = [];
  const [r] = await walkWithDefaults({ flows, stack: { app: { baseUrl: base } } }, flows, { only: ['axe'], log: (l) => lines.push(l) });
  assert.match(r.errors[0], /strict mode violation[^]*1\) <a href="#a">Home<\/a>[^]*2\) <a href="#b">Home<\/a>/);
  assert.ok(!r.errors[0].includes('Call log'));
  const failed = lines.find((l) => l.startsWith('  failed:'));
  assert.match(failed, /resolved to 2 elements:.*1\) ‹a href="#a">Home‹\/a>.*2\) ‹a href="#b">Home‹\/a>/, failed);
});

test('a step that fails names its number and text, in the walk error and in the gate problem line, without the Playwright prefix', async (t) => {
  if (skip) return t.skip(skip);
  const flow = { id: 'late', steps: [{ goto: '/start' }, { waitFor: { text: 'Never shown' } }, { scan: 'x' }] };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const e = await walkFlow(page, flow, { baseUrl: base, width: 1280, actionMs: 300 }).then(() => null, (x) => x);
    assert.ok(e, 'the walk should fail');
    assert.match(e.message, /^step 2 \(waitFor \{"text":"Never shown"\}\): Timeout \d+ms exceeded/);
    assert.ok(!e.message.includes('locator.'), e.message);
    assert.ok(e.cause, 'keeps the original error');
    const problems = walkProblems({ groups: [], results: [{ flow: 'late', findings: [], checkpoints: [], errors: [`1280px: ${failureReason(e)}`] }] });
    assert.match(problems[0], /^late: `1280px: step 2 \(waitFor ｛"text":"Never shown"｝\): Timeout/); // the fence swaps braces
    const f = await walkFlow(page, { id: 'chk', steps: [{ goto: '/form' }, { check: { label: 'Nope' } }] }, { baseUrl: base, width: 1280, actionMs: 300 }).then(() => null, (x) => x);
    assert.match(f.message, /^step 2 \(check \{"label":"Nope"\}\): Timeout \d+ms exceeded/, 'an already named error is not prefixed twice');
    assert.ok(!/\): check \{/.test(f.message), f.message);
    const k = await walkFlow(page, { id: 'key', steps: [{ goto: '/form' }, { press: 'NoSuchKey' }] }, { baseUrl: base, width: 1280, actionMs: 300 }).then(() => null, (x) => x);
    assert.match(k.message, /^step 2 \(press NoSuchKey\): Unknown key: "NoSuchKey"/);
    assert.ok(!/keyboard\./.test(k.message), k.message);
    // a step that cannot be described keeps its original error
    const odd = await walkFlow(page, { id: 'odd', steps: [{ goto: '/form' }, { nope: 1 }] }, { baseUrl: base, width: 1280 }).then(() => null, (x) => x);
    assert.match(odd.message, /Unknown step/);
    assert.ok(!/^step /.test(odd.message), odd.message);

  } finally { await browser.close(); }
});

test('a kit check that crashes at a scan reads `step N (scan x): check <name>: …`, without the Playwright prefix, through a whole walk', async (t) => {
  if (skip) return t.skip(skip);
  const browser = await chromium.launch();
  try {
    const real = await browser.newPage();
    // axe asks the page for its context to inject itself: a page that fails there makes the axe check crash, with no hook in the kit
    const page = new Proxy(real, { get: (p, k) => (k === 'context' ? () => { throw new Error('page.context: axe cannot inject'); } : Reflect.get(p, k).bind?.(p) ?? Reflect.get(p, k)) });
    const e = await walkFlow(page, { id: 'crash', steps: [{ goto: '/start' }, { scan: 'home' }] }, { baseUrl: base, width: 1280, only: ['axe'] }).then(() => null, (x) => x);
    assert.ok(e, 'the walk should fail');
    assert.match(e.message, /^step 2 \(scan home\): check axe: axe cannot inject/);
    assert.ok(e.cause?.cause, 'keeps the original error as the cause of the check error');
  } finally { await browser.close(); }
});
