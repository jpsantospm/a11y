import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from '@playwright/test';
import { stepperFor, describeStep, failureReason, failureText, stepFailure, PW_PREFIX } from './steps.mjs';

let server, base, browser, skip = false;
const html = (title, body) => `<html lang="en"><head><title>${title}</title></head><body><main>${body}</main></body></html>`;
const PAGES = {
  '/login': html('l', '<h1>Login</h1>'),
  '/err': html('e', '<h1>Oops</h1><p>Problem connecting to server. Try again.</p>'),
  '/dev504': html('d', '<h1>Gateway timeout</h1>'),
  '/boom': html('b', '<h1>Server error</h1>'),
  '/hid': html('h', '<h1>Fine</h1><p style="display:none">Problem connecting to server. Try again.</p><p>Problem connecting to server. Try again. Please wait, we are loading your data.</p>'),
  '/start': html('Start', '<h1>Start</h1><a href="/slow200">Go</a><a href="/slow500">Break</a>'),
  '/slow200': html('Slow page', '<h1>Hello, Ana</h1>'),
  '/slow500': html('x', '<h1>Oops</h1>'),
  '/spa': html('s', '<h1>Spa</h1><button onclick="history.pushState({},\'\',\'/spa2\')">Go</button>'),
  '/late': html('l', '<label for="c">Country</label><select id="c"><option>Spain</option></select><script>setTimeout(() => c.add(new Option("Portugal")), 600)</script>'),
  '/never': html('n', '<label for="c">Country</label><select id="c"><option>Spain</option><option>Portugal</option></select>'),
  '/slowsel': html('s', '<h1>Sel</h1><label for="c">Next</label><select id="c" disabled onchange="location = this.value"><option value="">Pick</option><option value="/slow500">Broken</option></select><script>setTimeout(() => c.disabled = false, 800)</script>'),
  '/chk': html('c', '<h1>Chk</h1><label><input type="checkbox" id="t"> Agree</label>'),
  '/srin': html('s', '<style>.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.box{display:inline-block;width:16px;height:16px;border:2px solid #000}</style><h1>Sr</h1><label><input class="sr" type="radio" name="r" id="a"> Small</label><label><input class="sr" type="checkbox" id="c"> Agree</label>'),
  '/srbox': html('s', '<style>.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.box{display:inline-block;width:16px;height:16px;border:2px solid #000}</style><h1>Sr</h1><label><input class="sr" type="radio" name="r" id="a"><span class="box"></span> Small</label><label><input class="sr" type="checkbox" id="c"><span class="box"></span> Agree</label>'),
  '/srlink': html('s', '<style>label{display:block;padding:4px}.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}</style><h1>Sr</h1><label style="display:inline-block"><input class="sr" type="checkbox" id="c"> <a href="/slow200">I accept the terms</a></label>'),
  '/srstuck': html('s', '<style>label{display:block;padding:4px}.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}</style><h1>Sr</h1><label onclick="event.preventDefault()"><input class="sr" type="checkbox" id="c"> Agree</label>'),
  '/overlay': html('s', '<h1>Ov</h1><label><input type="checkbox" id="c"> Agree</label><div style="position:fixed;inset:0;background:#ccc">Cookie banner</div>'),
  '/srfade': html('s', '<style>label{display:block;padding:4px}.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}#sheet{position:fixed;inset:0;background:#ccc;transition:opacity 400ms}</style><h1>Sr</h1><label><input class="sr" type="radio" name="r" id="a"> Option A</label><div id="sheet">Side sheet</div><script>setTimeout(() => { sheet.style.opacity = 0; setTimeout(() => sheet.remove(), 400); }, 200)</script>'),
  '/srcover': html('s', '<style>label{display:block;padding:4px}.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}</style><h1>Sr</h1><label><input class="sr" type="radio" name="r" id="a"> Option A</label><div style="position:fixed;inset:0;background:#ccc">Side sheet</div>'),
  '/srcheckedcover': html('s', '<style>label{display:block;padding:4px}.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}</style><h1>Sr</h1><label><input class="sr" type="radio" name="r" id="a" checked> Option A</label><div style="position:fixed;inset:0;background:#ccc">Side sheet</div>'),
  '/srstate': html('s', '<style>label{display:block;padding:4px}.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}</style><h1>Sr</h1><label><input class="sr" type="checkbox" id="on" checked> On</label><label><input class="sr" type="checkbox" id="off"> Off</label><label><input class="sr" type="radio" name="r" id="r" checked> Pick</label><label><input class="sr" type="checkbox" id="dis" disabled> Locked</label>'),
  '/selnav': html('s', '<h1>Sel</h1><label for="c">Next</label><select id="c" onchange="location = this.value"><option value="">Pick</option><option value="/slow200">Fine</option><option value="/slow500">Broken</option></select>'),
  '/fade': html('f', '<style>p{color:#767676;animation:f 900ms linear both}@keyframes f{from{opacity:0}to{opacity:1}}</style><h1>Fade</h1><p>Grey text that fades in</p>'),
  '/css-hidden-twin': html('t', '<link rel="stylesheet" href="/late.css" media="print" onload="this.media=\'all\'"><nav><a href="#a">Home</a></nav><header><a href="#b">Home</a></header>'),
  '/hop': html('h', '<h1>Provider</h1><button onclick="setTimeout(() => { location = \'/slowbounce\'; }, 50)">Continue</button>'),
  '/real-twice': html('t', '<nav><a href="#a">Home</a></nav><header><a href="#b">Home</a></header>'),
  '/hydrate': html('h', '<style>@keyframes slow{from{opacity:.5}to{opacity:1}}p{animation:slow 6s}</style><h1>Hydrate</h1><p>Slow fade</p><button id="b">Swap</button><script>setTimeout(() => fetch("/slowdata").then(() => { b.onclick = () => { const d = document.createElement("div"); d.setAttribute("role", "dialog"); d.textContent = "Swapped"; document.body.append(d); }; }), 300)</script>'),
  '/snap': html('s', '<h1>Home</h1><div class="wide" style="display:none"><p>x</p></div><nav aria-label="Main"><button>A</button><button>B</button></nav>'),
};
before(async () => {
  try { browser = await chromium.launch(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; return; }
  server = http.createServer((req, res) => {
    const body = PAGES[req.url];
    const send = () => { res.writeHead(req.url === '/dev504' ? 504 : req.url === '/boom' || req.url === '/slow500' ? 500 : body ? 200 : 404, { 'content-type': 'text/html' }); res.end(body ?? 'no'); };
    if (req.url === '/slowbounce') setTimeout(() => { res.writeHead(302, { location: '/css-hidden-twin' }); res.end(); }, 200); // a form post answered by a redirect back to the app
    else if (req.url === '/late.css') setTimeout(() => { res.writeHead(200, { 'content-type': 'text/css' }); res.end('header{display:none}'); }, 500);
    else if (req.url.startsWith('/slow')) setTimeout(send, 400); else send();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await browser?.close(); server?.close(); });

/** A stepper on a fresh 1280px page against the local server. */
async function withStepper(opts, fn) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try { return await fn(stepperFor(page, { baseUrl: base, waitForServer: async () => {}, ...opts }), page); } finally { await page.close(); }
}
test('describeStep: check, uncheck and select', () => {
  assert.deepEqual(describeStep({ check: { label: 'I agree' } }), { action: 'check', text: 'check {"label":"I agree"}' });
  assert.deepEqual(describeStep({ uncheck: { label: 'I agree' } }), { action: 'uncheck', text: 'uncheck {"label":"I agree"}' });
  assert.deepEqual(describeStep({ select: { label: 'Country' }, option: 'Portugal' }), { action: 'select', text: 'select {"label":"Country"} option "Portugal"' });
});

test('select without an option is a config error', async () => {
  await assert.rejects(stepperFor(fakePage({ getByLabel: () => ({}) })).run({ select: { label: 'Country' } }), /select needs a non-empty `option`/);
  await assert.rejects(stepperFor(fakePage({ getByLabel: () => ({}) })).run({ select: { label: 'Country' }, option: '' }), /select needs a non-empty `option`/);
});

const h1 = { waitFor: { role: 'heading', level: 1 } };

// Fake pages: the stepper registers a response listener and acts; navigation outcomes are scripted.
const fakePage = (extra) => ({ on() {}, url: () => 'http://fake/', ...extra });

test('fill with a missing env var names the variable, not a value', async () => {
  const page = fakePage({ getByLabel: () => ({ fill: async () => { throw new Error('should not fill'); } }) });
  await assert.rejects(stepperFor(page, { env: {} }).run({ fill: { label: 'P' }, valueEnv: 'A11Y_MISSING' }), /A11Y_MISSING is not set/);
  await assert.rejects(stepperFor(page, { env: { A11Y_EMPTY: '' } }).run({ fill: { label: 'P' }, valueEnv: 'A11Y_EMPTY' }), /A11Y_EMPTY is not set/);
  let filled;
  const page2 = fakePage({ getByLabel: () => ({ fill: async (v) => { filled = v; } }) });
  assert.deepEqual(await stepperFor(page2, { env: { S: 'secret' } }).run({ fill: { label: 'P' }, valueEnv: 'S' }), { kind: 'none' });
  assert.equal(filled, 'secret');
});

test('click applies nth only when the step has one', async () => {
  const calls = [];
  const loc = { click: async () => calls.push('click'), nth: (n) => ({ click: async () => calls.push(`nth${n}`) }) };
  const stepper = stepperFor(fakePage({ getByText: () => loc }));
  await stepper.run({ click: { text: 'x' } });
  await stepper.run({ click: { text: 'x', nth: 2 } });
  assert.deepEqual(calls, ['click', 'nth2']);
});

// A cold dev server can refuse connections or answer 504 for a moment while it re-optimizes dependencies.
const refused = () => new Error('page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3002/');
const fakeGoto = (outcomes) => {
  const calls = [];
  let listener;
  const main = {};
  return {
    calls, url: () => 'http://fake/', mainFrame: () => main, on: (_, fn) => { listener = fn; }, waitForLoadState: async () => {}, evaluate: async () => [],
    goto: async (url) => {
      calls.push(url);
      const o = outcomes[Math.min(calls.length - 1, outcomes.length - 1)];
      if (o instanceof Error) throw o;
      listener({ request: () => ({ isNavigationRequest: () => true }), frame: () => main, status: () => o, url: () => url }); // what the browser reports for a main-document answer
      return { status: () => o };
    },
  };
};
const noWait = async () => assert.fail('waited');

test('goto retries a refused connection after waiting for the checked baseUrl, and logs a warning', async () => {
  const page = fakeGoto([refused(), 200]);
  const waited = [], logs = [];
  await stepperFor(page, { baseUrl: 'http://localhost:3002/app', log: (m) => logs.push(m), waitForServer: async (u, o) => waited.push([u, o?.anyStatus]) }).run({ goto: '/a' });
  assert.equal(page.calls.length, 2);
  assert.deepEqual(waited, [['http://localhost:3002/app', undefined]]);
  assert.equal(logs.filter((m) => /warning/.test(m)).length, 1);
  assert.match(logs.find((m) => /warning/.test(m)), /warning.*ERR_CONNECTION_REFUSED.*retry 1 of 3/i);
});

test('goto without a baseUrl waits for the URL origin to give any HTTP answer', async () => {
  const page = fakeGoto([refused(), 200]);
  const waited = [];
  await stepperFor(page, { waitForServer: async (u, o) => waited.push([u, o?.anyStatus]) }).run({ goto: 'http://localhost:3002/a/b' });
  assert.deepEqual(waited, [['http://localhost:3002', true]]);
});

test('goto retries a 504 from the dev server', async () => {
  const page = fakeGoto([504, 200]);
  await stepperFor(page, { waitForServer: async () => {} }).run({ goto: 'http://localhost:3002/a' });
  assert.equal(page.calls.length, 2);
});

test('goto fails with the original error after the retries run out', async () => {
  const page = fakeGoto([refused()]);
  await assert.rejects(stepperFor(page, { baseUrl: 'http://localhost:3002', waitForServer: async () => {} }).run({ goto: '/a' }), /ERR_CONNECTION_REFUSED/);
  assert.equal(page.calls.length, 4);
});

test('goto returns the last 504 response when every attempt gets one', async () => {
  const page = fakeGoto([504]);
  await assert.rejects(stepperFor(page, { waitForServer: async () => {} }).run({ goto: 'http://localhost:3002/a' }), /responded 504/);
  assert.equal(page.calls.length, 4);
});

test('goto does not retry a 4xx/5xx from the app, an expected 504, or an error that is not a connection loss', async () => {
  for (const status of [404, 500]) {
    const page = fakeGoto([status]);
    await assert.rejects(stepperFor(page, { waitForServer: noWait }).run({ goto: 'http://localhost:3002/a' }), new RegExp(`responded ${status}`));
    assert.equal(page.calls.length, 1);
  }
  const expected = fakeGoto([504]);
  await stepperFor(expected, { waitForServer: noWait }).run({ goto: 'http://localhost:3002/a', expectStatus: 504 });
  assert.equal(expected.calls.length, 1);
  for (const msg of ['page.goto: Timeout 30000ms exceeded', 'page.goto: net::ERR_ABORTED at http://localhost:3002/a']) {
    const page = fakeGoto([new Error(msg)]);
    await assert.rejects(stepperFor(page, { waitForServer: noWait }).run({ goto: 'http://localhost:3002/a' }), new RegExp(msg.slice(10, 20)));
    assert.equal(page.calls.length, 1);
  }
});

test('when the server does not come back, the error names the original failure and the poller message', async () => {
  const page = fakeGoto([refused()]);
  await assert.rejects(
    stepperFor(page, { baseUrl: 'http://localhost:3002', waitForServer: async () => { throw new Error('no answer at http://localhost:3002 after 30 s'); } }).run({ goto: '/a' }),
    /ERR_CONNECTION_REFUSED at http:\/\/localhost:3002\/; server did not come back: no answer at/,
  );
  assert.equal(page.calls.length, 1);
});

test('a navigation answered with 4xx/5xx is an error, not a scan', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper) => {
    await assert.rejects(stepper.run({ goto: '/boom' }), /responded 500/);
    await assert.rejects(stepper.run(h1), /responded 500/);
  });
});

test('a 504 on every attempt is retried, then still fails the step', async (t) => {
  if (skip) return t.skip(skip);
  const logs = [];
  await withStepper({ log: (m) => logs.push(m) }, async (stepper) => {
    await assert.rejects(stepper.run({ goto: '/dev504' }), /responded 504/);
  });
  assert.equal(logs.filter((m) => /warning:/.test(m)).length, 3);
});

test('app.errorText: visible after waitFor or at a scan → "landed on the app\'s error page"', async (t) => {
  if (skip) return t.skip(skip);
  const errorText = ['Problem connecting to server. Try again.'];
  await withStepper({ errorText }, async (stepper) => {
    await stepper.run({ goto: '/err' });
    await assert.rejects(stepper.run(h1), /landed on the app's error page/);
  });
  await withStepper({ errorText }, async (stepper) => {
    await stepper.run({ goto: '/err' });
    await assert.rejects(stepper.run({ scan: 'x' }), /landed on the app's error page/);
  });
  await withStepper({ errorText }, async (stepper) => {
    await stepper.run({ goto: '/login' });
    await stepper.run({ waitFor: { role: 'heading', name: 'Login' } });
    assert.equal((await stepper.run({ scan: 'x' })).kind, 'scan');
  });
});

test('errorText is the whole text of a visible element: a hidden copy or a longer sentence is not an error', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({ errorText: ['Problem connecting to server. Try again.', 'Please wait'] }, async (stepper) => {
    await stepper.run({ goto: '/hid' });
    await stepper.run({ waitFor: { role: 'heading', name: 'Fine' } });
    assert.equal((await stepper.run({ scan: 'x' })).kind, 'scan');
  });
});

test('expectStatus: scan a 404 page on purpose; another status is an error', async (t) => {
  if (skip) return t.skip(skip);
  const run = (expectStatus) => withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/nope', ...(expectStatus ? { expectStatus } : {}) });
    return stepper.run({ scan: 'not found' });
  });
  assert.equal((await run(404)).kind, 'scan');
  await assert.rejects(run(), /responded 404/);
  await assert.rejects(run(410), /responded 404, but this step expects 410/);
});

test('a click whose document answers 500 after the step returned is still caught before the scan', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/start' });
    // The document answer can land while the click waits for its navigation (the click rejects) or just after it
    // returns (the scan rejects): either way the 500 stops the flow before the scan's checks.
    const clicked = await stepper.run({ click: { role: 'link', name: 'Break' } }).then((ev) => ev, (e) => e);
    if (clicked instanceof Error) assert.match(clicked.message, /responded 500/);
    else {
      assert.deepEqual(clicked, { kind: 'none' });
      await assert.rejects(stepper.run({ scan: 'never' }), /responded 500/);
    }
  });
});

test('expectStatus on a step that makes no document request is an error', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/spa' });
    await assert.rejects(stepper.run({ click: { role: 'button', name: 'Go' }, expectStatus: 404 }), /expectStatus set but the step made no document request/);
  });
});

test('a scan event has the checkpoint, the dialog flag, the settled URL and title, the URL asked for and the last click', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper) => {
    assert.deepEqual(await stepper.run({ goto: '/start' }), { kind: 'none' });
    const first = await stepper.run({ scan: 'first', dialog: true });
    assert.deepEqual([first.kind, first.checkpoint, first.dialog, first.url, first.title, first.requested, first.opener], ['scan', 'first', true, `${base}/start`, 'Start', `${base}/start`, undefined]);
    const again = await stepper.run({ scan: 'again' });
    assert.deepEqual([again.dialog, again.requested], [false, undefined], 'the requested URL is reported once');
    await stepper.run({ click: { role: 'link', name: 'Go' } });
    const home = await stepper.run({ scan: 'home' });
    assert.deepEqual([home.url, home.title, home.requested], [`${base}/slow200`, 'Slow page', undefined]);
    assert.ok(home.opener, 'the last clicked locator');
  });
});

test('a scan waits for fade-ins to finish: the page is measured at rest, not mid-animation', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper, page) => {
    await stepper.run({ goto: '/fade' });
    await stepper.run({ scan: 'fade' });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('p')).opacity), '1');
  });
});

test('a scan that cannot settle because a finite animation keeps restarting warns once, naming the checkpoint', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/restart'] = html('r', '<h1>R</h1><div id="d">x</div><script>const go = () => document.getElementById("d").animate([{opacity:0.9},{opacity:1}], 400).finished.then(go, go); go();</script>');
  const logged = [];
  await withStepper({ log: (l) => logged.push(l) }, async (stepper) => {
    await stepper.run({ goto: '/restart' });
    await stepper.run({ scan: 'restarting' });
  });
  const warnings = logged.filter((l) => /warning: .*animations still running or restarting/.test(l));
  assert.deepEqual(warnings, ['  warning: animations still running or restarting at the 5 s settle bound at restarting: div#d (script, 400 ms); the scan may measure mid-animation']);
});

test('the settle warning names up to 3 running animations (CSS animation, transition, script) and counts the rest', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/many'] = html('m', `<style>@keyframes spin2{from{opacity:.9}to{opacity:1}} .a{animation:spin2 400ms 100000}.t{transition:opacity 300ms}</style><h1>M</h1><p class="a">a</p><div class="t" id="t">t</div><span id="s">s</span><i id="s2">s</i>
    <script>
      const loop = (el) => { const go = () => el.animate([{opacity:0.9},{opacity:1}], { duration: 400, id: 'pulse' }).finished.then(go, go); go(); };
      const tr = document.getElementById('t'); const flip = () => { tr.style.opacity = tr.style.opacity === '0.5' ? '0.6' : '0.5'; setTimeout(flip, 250); }; flip();
      loop(document.getElementById('s')); loop(document.getElementById('s2'));
    </script>`);
  const logged = [];
  await withStepper({ log: (l) => logged.push(l) }, async (stepper) => {
    await stepper.run({ goto: '/many' });
    await stepper.run({ scan: 'many' });
  });
  const [w] = logged.filter((l) => /warning: .*animations still running or restarting/.test(l));
  // Which three come first is the browser's order (transitions before animations); the format and the count are what matters.
  const named = w.match(/at many: (.*), \+1 more; the scan/)?.[1].split(/, (?=[a-z.#0-9]+ \()/);
  assert.equal(named?.length, 3, w);
  assert.ok(named.every((n) => /^[a-z0-9]+[.#][\w-]+ \((spin2|transition opacity|pulse), \d+ ms( × \d+)?\)$/.test(n)), w);
  assert.ok(named.some((n) => n.startsWith('div#t (transition opacity,')) && named.some((n) => n.startsWith('p.a (spin2, 400 ms × 100000)')), w);
});

test('a goto settles before the next step: a click right after it reaches a handler that a late script attaches', async (t) => {
  if (skip) return t.skip(skip);
  const logged = [];
  await withStepper({ actionMs: 1500, log: (l) => logged.push(l) }, async (stepper) => {
    await stepper.run({ goto: '/hydrate' }); // a 6 s fade is still running at the goto's 5 s bound
    await stepper.run({ click: { role: 'button', name: 'Swap' } });
    assert.ok(!logged.some((l) => /warning/.test(l)), 'a goto settle logs no animation warning');
    await stepper.run({ waitFor: { role: 'dialog' } });
  });
});

test('a scan waits for the page to stop changing: a title removed and re-added by a re-render is back', async (t) => {
  if (skip) return t.skip(skip);
  // A checkpoint before the click reaches network idle first so the click's own settle does not wait for network idle and the test exercises the quiet wait.
  PAGES['/rerender'] = html('Form', '<h1>Form</h1><button onclick="const t = document.title; document.title = \'\'; document.head.querySelector(\'title\').remove(); document.getElementById(\'o\').textContent = \'Sent\'; setTimeout(() => { const e = document.createElement(\'title\'); e.textContent = t; document.head.append(e); }, 150)">Send</button><p id="o"></p>');
  await withStepper({}, async (stepper, page) => {
    await stepper.run({ goto: '/rerender' });
    await stepper.run({ scan: 'before' });
    await stepper.run({ click: { role: 'button', name: 'Send' } });
    await stepper.run({ waitFor: { text: 'Sent' } });
    assert.equal(await page.title(), 'Form');
    const ev = await stepper.run({ scan: 'after' });
    assert.equal(ev.title, 'Form');
  });
});

test('a page that mutates forever does not hold the scan beyond the bound, and gives no warning', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/ticker'] = html('t', '<h1>Ticker</h1><p id="n">0</p><script>setInterval(() => { n.textContent = Number(n.textContent) + 1; }, 50)</script>');
  const logged = [];
  await withStepper({ log: (l) => logged.push(l) }, async (stepper) => {
    await stepper.run({ goto: '/ticker' });
    const t0 = Date.now();
    await stepper.run({ scan: 'ticker' });
    assert.ok(Date.now() - t0 < 5000, `took ${Date.now() - t0} ms`);
  });
  assert.deepEqual(logged.filter((l) => /warning/.test(l)), []);
});

test('ariaSnapshot: returns the snapshot text; a hidden region, 0 or 2 matches are errors, checked before waiting', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/snap' });
    const ev = await stepper.run({ ariaSnapshot: { role: 'navigation', name: 'Main' }, name: 'nav' });
    assert.deepEqual([ev.kind, ev.name, ev.url], ['snapshot', 'nav', `${base}/snap`]);
    assert.match(ev.target, /getByRole\("navigation"/);
    assert.match(ev.actual, /navigation "Main"[\s\S]*button "A"/);
    await assert.rejects(stepper.run({ ariaSnapshot: { css: '.wide' }, name: 'wide' }), /snapshot `wide`: region not visible at 1280px; set `widths`/);
    const t0 = Date.now();
    await assert.rejects(stepper.run({ ariaSnapshot: { css: '.nope' }, name: 'nope' }), /snapshot `nope`: 0 elements match/);
    assert.ok(Date.now() - t0 < 10000, 'no 30 s wait');
    await assert.rejects(stepper.run({ ariaSnapshot: { role: 'button' }, name: 'btns' }), /snapshot `btns`: 2 elements match/);
  });
});

test('select waits for an option that loads late, then fails with the options seen last', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper, page) => {
    await stepper.run({ goto: '/late' });
    await stepper.run({ select: { label: 'Country' }, option: 'Portugal' });
    assert.equal(await page.getByLabel('Country').inputValue(), 'Portugal');
  });
});

test('select matches the label exactly: a trailing space fails fast', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/never' });
    const started = Date.now();
    await assert.rejects(stepper.run({ select: { label: 'Country' }, option: 'Portugal ' }), (e) => {
      assert.equal(e.message, 'no option labelled "Portugal " in getByLabel("Country") (options: "Spain", "Portugal")');
      return true;
    });
    assert.ok(Date.now() - started < 15_000, 'no 30 s timeout');
  });
});

test('select errors carry no Playwright prefix: not a select, and no matching element', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/chk' });
    await assert.rejects(stepper.run({ select: { css: '#t' }, option: 'x' }), { message: 'locator("#t") is not a <select>' });
  });
  await withStepper({}, async (stepper, page) => {
    await stepper.run({ goto: '/chk' });
    page.setDefaultTimeout(300);
    await assert.rejects(stepper.run({ select: { css: '#nope' }, option: 'x' }), (e) => /^Timeout 300ms exceeded/.test(e.message) && e.cause instanceof Error);
  });
});

test('check works on a visually hidden (sr-only) radio and checkbox inside their label, with or without a styled sibling', async (t) => {
  if (skip) return t.skip(skip);
  for (const url of ['/srin', '/srbox']) {
    await withStepper({}, async (stepper, page) => {
      await stepper.run({ goto: url });
      await stepper.run({ check: { role: 'radio', name: 'Small' } });
      await stepper.run({ check: { role: 'checkbox', name: 'Agree' } });
      assert.equal(await page.locator('#a').isChecked(), true, url);
      assert.equal(await page.locator('#c').isChecked(), true, url);
      await stepper.run({ uncheck: { role: 'checkbox', name: 'Agree' } });
      assert.equal(await page.locator('#c').isChecked(), false, url);
    });
  }
});

test('check on a hidden input: a label link is not followed, a label that cannot set the state and an overlay over a visible checkbox fail clearly', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper, page) => {
    await stepper.run({ goto: '/srlink' });
    await stepper.run({ check: { role: 'checkbox', name: 'I accept the terms' } });
    assert.equal(await page.locator('#c').isChecked(), true);
    assert.equal(new URL(page.url()).pathname, '/srlink');
  });
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/srstuck' });
    await assert.rejects(stepper.run({ check: { role: 'checkbox', name: 'Agree' } }), /^Error: .*through its label.*not checked/);
  });
  await withStepper({ actionMs: 300 }, async (stepper, page) => {
    await stepper.run({ goto: '/overlay' });
    page.setDefaultTimeout(300); // the page timeout and actionMs change together: a step has one budget
    const t0 = Date.now();
    await assert.rejects(stepper.run({ check: { label: 'Agree' } }), /Cookie banner.*intercepts pointer events|intercepts pointer events/s);
    assert.ok(Date.now() - t0 < 1500, 'keeps the normal timeout, no probe');
  });
});

test('check on a hidden input waits for a fading overlay to go away, then clicks the label; an overlay that stays fails with what intercepts, within the timeout', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({ actionMs: 3000 }, async (stepper, page) => {
    await stepper.run({ goto: '/srfade' });
    page.setDefaultTimeout(1500);
    await stepper.run({ check: { role: 'radio', name: 'Option A', exact: true } });
    assert.equal(await page.locator('#a').isChecked(), true);
  });
  await withStepper({ actionMs: 3000 }, async (stepper, page) => {
    await stepper.run({ goto: '/srcover' });
    page.setDefaultTimeout(3000);
    const t0 = Date.now();
    await assert.rejects(stepper.run({ check: { role: 'radio', name: 'Option A', exact: true } }), /intercepts pointer events/);
    assert.ok(Date.now() - t0 < 5000, `took ${Date.now() - t0} ms`);
  });
});

test('check on an input already in the wanted state returns at once, even under an overlay that stays', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({ actionMs: 3000 }, async (stepper, page) => {
    await stepper.run({ goto: '/srcheckedcover' });
    page.setDefaultTimeout(3000);
    const t0 = Date.now();
    await stepper.run({ check: { role: 'radio', name: 'Option A', exact: true } });
    assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0} ms`);
  });
});

test('check and uncheck on a hidden input already in the wanted state are no-ops; a radio cannot be unchecked and a disabled input is not enabled, as for a visible one', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper, page) => {
    await stepper.run({ goto: '/srstate' });
    await stepper.run({ check: { role: 'checkbox', name: 'On' } });
    assert.equal(await page.locator('#on').isChecked(), true);
    await stepper.run({ uncheck: { role: 'checkbox', name: 'Off' } });
    assert.equal(await page.locator('#off').isChecked(), false);
    page.setDefaultTimeout(500);
    await assert.rejects(stepper.run({ uncheck: { role: 'radio', name: 'Pick' } }), /^Error: .*Cannot uncheck radio button/s);
    await assert.rejects(stepper.run({ check: { role: 'checkbox', name: 'Locked' } }), /^Error: .*(not enabled|Timeout 500ms)/s);
  });
});

test('a select that navigates: a 5xx answer is an error as for click; a good one moves the scan to the new URL', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/selnav' });
    await assert.rejects(stepper.run({ select: { label: 'Next' }, option: 'Broken' }), /slow500 responded 500/);
  });
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/slowsel' }); // enabled only after 800 ms: selectOption itself outlasts the 500 ms window
    await assert.rejects(stepper.run({ select: { label: 'Next' }, option: 'Broken' }), /slow500 responded 500/);
  });
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/selnav' });
    await stepper.run({ select: { label: 'Next' }, option: 'Fine' });
    const scan = await stepper.run({ scan: 'after' });
    assert.equal(new URL(scan.url).pathname, '/slow200');
    assert.equal(scan.requested, undefined);
  });
});

test('a scan event lists the finite animations still running at the 5 s bound; an endless one is not listed', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/endless'] = html('e', '<style>i{display:block;animation:r 1s linear infinite}@keyframes r{to{opacity:.5}}</style><h1>E</h1><i>x</i>');
  PAGES['/restart2'] = html('r', '<h1>R</h1><div id="d">x</div><script>const go = () => document.getElementById("d").animate([{opacity:0.9},{opacity:1}], 400).finished.then(go, go); go();</script>');
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/endless' });
    assert.deepEqual((await stepper.run({ scan: 'endless' })).running, []);
    await stepper.run({ goto: '/restart2' });
    assert.deepEqual((await stepper.run({ scan: 'r' })).running, [{ target: 'div#d', path: '#d', name: 'script', duration: 400, iterations: 1 }]);
  });
});

test('a transition that restarts every ~1.5 s (past the 1 s restart threshold) is reported at the scan, marked as restarting, though nothing runs at the bound', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/carousel'] = html('c', '<style>#s{transition:opacity 300ms}</style><h1>C</h1><div id="s">x</div><script>const s = document.getElementById("s"); let on = false; setTimeout(function flip() { on = !on; s.style.opacity = on ? "0.5" : "0.9"; setTimeout(flip, 1500); }, 500);</script>');
  const logged = [];
  await withStepper({ log: (l) => logged.push(l) }, async (stepper) => {
    await stepper.run({ goto: '/carousel' });
    const { running } = await stepper.run({ scan: 'c' });
    assert.deepEqual(running.map((r) => [r.path, r.name, r.restarted]), [['#s', 'transition opacity', true]]);
  });
  assert.deepEqual(logged.filter((l) => /warning: /.test(l)), ['  warning: animations still running or restarting at the 5 s settle bound at c: div#s (transition opacity, 300 ms, restarts); the scan may measure mid-animation']);
});

// A 2 s fade on load, so the watch is on before the later timers fire even when load + networkidle take over 1 s under load. Settle starts at least 0.5 s after load and watches 5 s from there, so everything below ends before 5.5 s.
const fade = '<style>@keyframes f{from{opacity:.5}to{opacity:1}} h1{animation:f 2s}</style>';

test('a transition interrupted by a new one is not a restart', async (t) => {
  if (skip) return t.skip(skip);
  // The first run (2.5 s to 4 s) is cut at 3.7 s, more than RESTART_MIN_MS after it started, so only counting an interrupted run (`idle`) as finished can make the second a restart; it ends at 5.2 s.
  PAGES['/interrupt'] = html('i', fade + '<style>#s{transition:opacity 1500ms}</style><h1>I</h1><div id="s">x</div><script>const s = document.getElementById("s"); setTimeout(() => { s.style.opacity = "0.5"; }, 2500); setTimeout(() => { s.style.opacity = "0.9"; }, 3700);</script>');
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/interrupt' });
    assert.deepEqual((await stepper.run({ scan: 'i' })).running, []);
  });
});

test('a staggered reveal of siblings 400 ms apart (each after the previous ended) is not a restart', async (t) => {
  if (skip) return t.skip(skip);
  // Each li plays 300 ms and the next starts 400 ms after it (after it ended), all on the same path: under the old logic that is a restart.
  PAGES['/stagger'] = html('g', fade + '<style>li.in{animation:f 300ms}</style><h1>G</h1><ul id="u"></ul><script>const u = document.getElementById("u"); for (let i = 0; i < 5; i++) setTimeout(() => { const li = document.createElement("li"); li.className = "in"; li.textContent = "x"; u.append(li); }, 1600 + i * 400);</script>');
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/stagger' });
    assert.deepEqual((await stepper.run({ scan: 'g' })).running, []);
  });
});

test('a one-off fade that never restarts is not reported', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/oneoff'] = html('o', '<style>@keyframes f{from{opacity:.5}to{opacity:1}} p{animation:f 300ms}</style><h1>O</h1><p>x</p>');
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/oneoff' });
    assert.deepEqual((await stepper.run({ scan: 'o' })).running, []);
  });
});

test('a page with no finite animation settles at once (no 5 s watch)', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/still'] = html('s', '<h1>S</h1><p>x</p>');
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/still' });
    const started = Date.now();
    assert.deepEqual((await stepper.run({ scan: 's' })).running, []);
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
  });
});

test('settle ignores finite animations inside a dev overlay (shadow root too): they neither hold the wait nor are listed', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/overlay'] = html('o', '<h1>O</h1><vite-error-overlay><i id=lit>dev</i></vite-error-overlay><div id="nuxt-devtools-container"><b id=nx>dev</b></div><nextjs-portal></nextjs-portal><script>for (const id of ["lit", "nx"]) { const el = document.getElementById(id); const run = () => el.animate([{opacity:0.9},{opacity:1}], 400).finished.then(run, run); run(); } const root = document.querySelector("nextjs-portal").attachShadow({ mode: "open" }); root.innerHTML = "<div id=ind>dev</div>"; const go = () => root.getElementById("ind").animate([{opacity:0.9},{opacity:1}], 400).finished.then(go, go); go();</script>');
  const logged = [];
  await withStepper({ log: (l) => logged.push(l) }, async (stepper) => {
    await stepper.run({ goto: '/overlay' });
    const started = Date.now();
    assert.deepEqual((await stepper.run({ scan: 'o' })).running, []);
    assert.ok(Date.now() - started < 4500, 'an overlay animation does not hold the settle to its 5 s bound');
  });
  assert.deepEqual(logged.filter((l) => /warning/.test(l)), []);
});

test('each animating element is listed with its selector path (the last step without :nth-of-type, so identical siblings share it and are one entry); the warning keeps the short form', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/siblings'] = html('s', '<h1>S</h1><div id="hero"><span class="b">1</span><span class="b">2</span><span class="b">3</span></div><script>document.querySelectorAll(".b").forEach((el) => { const go = () => el.animate([{opacity:0.9},{opacity:1}], 400).finished.then(go, go); go(); });</script>');
  const logged = [];
  await withStepper({ log: (l) => logged.push(l) }, async (stepper) => {
    await stepper.run({ goto: '/siblings' });
    const { running } = await stepper.run({ scan: 's' });
    assert.deepEqual(running.map((r) => r.path), ['#hero > span']); // deduped by path + name
    assert.ok(running.every((r) => r.target === 'span.b'));
  });
  assert.match(logged.find((l) => /warning/.test(l)), /: span\.b \(script, 400 ms\); the scan/);
});

for (const active of [1, 2, 3]) {
  test(`a rotation where only badge ${active} of 3 is animating at the bound gives the same path, whichever badge it is`, async (t) => {
    if (skip) return t.skip(skip);
    PAGES[`/rot${active}`] = html('r', `<h1>R</h1><div id="hero"><span class="b">1</span><span class="b">2</span><span class="b">3</span></div><script>const el = document.querySelectorAll(".b")[${active - 1}]; const go = () => el.animate([{opacity:0.9},{opacity:1}], 400).finished.then(go, go); go();</script>`);
    await withStepper({}, async (stepper) => {
      await stepper.run({ goto: `/rot${active}` });
      assert.deepEqual((await stepper.run({ scan: 'r' })).running.map((r) => r.path), ['#hero > span']);
    });
  });
}

test('the path of an element in a shadow root goes through its host, joined with " >>> ", so it cannot collide with the same id in the light DOM; SVG tag names keep their case', async (t) => {
  if (skip) return t.skip(skip);
  const loop = (expr) => `{ const el = ${expr}; const go = () => el.animate([{opacity:0.9},{opacity:1}], 400).finished.then(go, go); go(); }`;
  PAGES['/paths'] = html('p', `<h1>P</h1><div id="x">light</div><my-widget id="w"></my-widget><svg id="s" width="20" height="20"><foreignObject width="10" height="10"></foreignObject></svg>
    <script>
      const root = document.getElementById("w").attachShadow({ mode: "open" }); root.innerHTML = "<div id=x>shadow</div>";
      ${loop('document.getElementById("x")')}
      ${loop('root.getElementById("x")')}
      ${loop('document.querySelector("foreignObject")')}
    </script>`);
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/paths' });
    assert.deepEqual((await stepper.run({ scan: 'p' })).running.map((r) => r.path).sort(), ['#s > foreignObject', '#w >>> #x', '#x']);
  });
});

test('a shadow-root animation that document.getAnimations() also returns (as another browser may) is listed once', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/twice'] = html('t', '<h1>T</h1><my-widget id="w"></my-widget><script>const root = document.getElementById("w").attachShadow({ mode: "open" }); root.innerHTML = "<div id=x>x</div>"; const el = root.getElementById("x"); const go = () => el.animate([{opacity:0.9},{opacity:1}], 400).finished.then(go, go); go(); const own = document.getAnimations.bind(document); document.getAnimations = () => [...own(), ...root.getAnimations()];</script>');
  await withStepper({}, async (stepper) => {
    await stepper.run({ goto: '/twice' });
    assert.deepEqual((await stepper.run({ scan: 't' })).running.map((r) => r.path), ['#w >>> #x']);
  });
});

test('waitFor waits for the page to load first: a link that a slow stylesheet hides in one of two places is one match by then', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper, page) => {
    await page.goto(`${base}/css-hidden-twin`, { waitUntil: 'commit' }); // like the page right after an identity-provider redirect: still loading, no stylesheet yet
    assert.deepEqual(await stepper.run({ waitFor: { role: 'link', name: 'Home' } }), { kind: 'none' });
  });
});

test('waitFor after a click that navigates through a redirect: the old page is still the main frame, so the wait for load must be retried', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper, page) => {
    await page.goto(`${base}/hop`);
    await stepper.run({ click: { role: 'button', name: 'Continue' } }); // returns before the navigation has started: the main frame is still the loaded page
    assert.deepEqual(await stepper.run({ waitFor: { role: 'link', name: 'Home' } }), { kind: 'none' });
  });
});

test('waitFor on a real duplicate fails at once and keeps the list of matched elements', async (t) => {
  if (skip) return t.skip(skip);
  await withStepper({}, async (stepper, page) => {
    await page.goto(`${base}/real-twice`);
    const started = Date.now();
    await assert.rejects(stepper.run({ waitFor: { role: 'link', name: 'Home' } }), (e) => {
      assert.match(e.message, /strict mode violation/);
      assert.match(e.message, /\n.*1\) <a href="#a">Home<\/a>/);
      assert.match(e.message, /\n.*2\) <a href="#b">Home<\/a>/);
      return true;
    });
    assert.ok(Date.now() - started < 5000, 'no 30 s wait');
  });
});

test('failureReason keeps the matched-elements list of a strict-mode violation and the first line of any other error', () => {
  const strict = new Error(['locator.waitFor: Error: strict mode violation: getByRole(\'link\') resolved to 7 elements:', ...[1, 2, 3, 4, 5, 6, 7].map((n) => `    ${n}) <a>x</a> aka y`), 'Call log:', '  - waiting'].join('\n'));
  const lines = failureReason(strict).split('\n');
  assert.equal(lines.length, 6);
  assert.match(lines[0], /resolved to 7 elements:$/);
  assert.match(lines[5], /5\) /);
  assert.equal(failureReason(new Error('boom\nCall log:\n  - x')), 'boom');
});

test('failureReason clips each element preview to 100 characters and keeps the whole aka locator', () => {
  const long = `<a class="${'x'.repeat(400)}" href="#a">Home</a>`;
  const e = new Error(`locator.waitFor: Error: strict mode violation: getByRole('link') resolved to 2 elements:\n    1) ${long} aka getByRole('navigation').getByRole('link')\n    2) <a href="#b">Home</a> aka locator('header').getByRole('link')`);
  const [, one, two] = failureReason(e).split('\n');
  assert.ok(one.startsWith('    1) <a class="xxx') && one.endsWith(` aka getByRole('navigation').getByRole('link')`));
  assert.ok(one.length < 200, one.length);
  assert.equal(two, `    2) <a href="#b">Home</a> aka locator('header').getByRole('link')`);
});

test('failureText fences a reason: 700 characters for a matched-elements list, 300 for anything else; markup is data', () => {
  assert.ok(failureText('a'.repeat(400)).length <= 302);
  assert.ok(failureText(`x\n${'b'.repeat(500)}`).length > 302);
  assert.ok(!failureText('<a href="#">x</a>').includes('<'));
});

test('what a goto saw moving is kept through a click or key press until the next scan', async (t) => {
  if (skip) return t.skip(skip);
  // A transition flipped at 0.7, 2.2 and 3.7 s after load, with a 2 s fade on load so the goto's watch is on when the first one starts: the goto's 5 s watch sees it finish and start again; the scan's own watch, later, sees nothing moving.
  PAGES['/early-carousel'] = html('c', '<style>#d{transition:opacity 300ms}@keyframes f{from{opacity:.5}to{opacity:1}} h1{animation:f 2s}</style><h1>C</h1><div id="d">x</div><button>Harmless</button><script>let n = 0; const flip = () => { d.style.opacity = n++ % 2 ? "1" : "0.5"; if (n < 3) setTimeout(flip, 1500); }; setTimeout(flip, 700);</script>');
  const logged = [];
  await withStepper({ log: (l) => logged.push(l) }, async (stepper) => {
    await stepper.run({ goto: '/early-carousel' });
    await stepper.run({ click: { role: 'button', name: 'Harmless' } });
    await stepper.run({ press: 'Shift' });
    const scan = await stepper.run({ scan: 'later' });
    assert.deepEqual(scan.running.map((r) => [r.target, r.name, r.restarted]), [['div#d', 'transition opacity', true]]);
    // used once: the next checkpoint does not repeat it
    assert.deepEqual((await stepper.run({ scan: 'again' })).running, []);
  });
  assert.equal(logged.filter((l) => /warning: .*animations still running or restarting at the 5 s settle bound at later: div#d \(transition opacity, 300 ms, restarts\)/.test(l)).length, 1, logged.join('\n'));
});

test('what a goto saw moving is not carried to another page: a click that navigates, or a client-side route change (late too), leaves it behind', async (t) => {
  if (skip) return t.skip(skip);
  PAGES['/carousel-nav'] = html('c', '<style>#d{transition:opacity 300ms}@keyframes f{from{opacity:.5}to{opacity:1}} h1{animation:f 2s}</style><h1>C</h1><div id="d">x</div><a href="/slow200">Next</a><button onclick="history.pushState({},\'\',\'/routed\')">Route</button><button onclick="fetch(\'/slowdata\').then(() => history.pushState({},\'\',\'/routed-late\'))">Late</button><script>let n = 0; const flip = () => { d.style.opacity = n++ % 2 ? "1" : "0.5"; if (n < 3) setTimeout(flip, 1500); }; setTimeout(flip, 700);</script>');
  for (const click of [{ role: 'link', name: 'Next' }, { role: 'button', name: 'Route' }, { role: 'button', name: 'Late' }]) {
    await withStepper({}, async (stepper) => {
      await stepper.run({ goto: '/carousel-nav' });
      await stepper.run({ click });
      assert.deepEqual((await stepper.run({ scan: 'other' })).running, [], JSON.stringify(click));
    });
  }
});

test('PW_PREFIX strips Playwright\'s own names only: a kit or page message such as `summary.md: x` stays whole', () => {
  for (const m of ['summary.md: x', 'config.json: y', 'a.b: z']) assert.equal(m.replace(PW_PREFIX, ''), m);
  assert.equal('locator.click: Timeout 30000ms exceeded.'.replace(PW_PREFIX, ''), 'Timeout 30000ms exceeded.');
  assert.equal('page.goto: Error: net::ERR_FAILED'.replace(PW_PREFIX, ''), 'net::ERR_FAILED');
  assert.equal('keyboard.press: Unknown key: "X"'.replace(PW_PREFIX, ''), 'Unknown key: "X"');
  assert.equal('elementHandle.click: Timeout 1ms exceeded.'.replace(PW_PREFIX, ''), 'Timeout 1ms exceeded.');
  assert.match(stepFailure(0, { scan: 'x' }, new Error('summary.md: x')).message, /^step 1 \(scan x\): summary\.md: x$/);
});

test('stepFailure: a non-Error from a describable step is named; one from a step that cannot be described is wrapped in a new Error', () => {
  assert.equal(stepFailure(1, { press: 'K' }, 'boom').message, 'step 2 (press K): boom');
  const odd = stepFailure(0, { nope: 1 }, 'boom');
  assert.ok(odd instanceof Error);
  assert.equal(odd.message, 'boom');
  assert.equal(odd.cause, 'boom');
  const err = new Error('as is');
  assert.equal(stepFailure(0, { nope: 1 }, err), err);
});
