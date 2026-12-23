import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from '@playwright/test';
import { runChecks, GATE_CHECKS } from './checks.mjs';
import { revealByScrolling } from './reveal.mjs';
import { scrollLines } from './scroll-notes.mjs';

let browser, skip = false;
before(async () => { try { browser = await chromium.launch(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; } });
after(async () => { await browser?.close(); });

async function withPage(html, fn, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: width <= 390 ? 800 : 900 } });
  try { const page = await context.newPage(); await page.setContent(html); return await fn(page); } finally { await context.close(); }
}
const scan = (page, options, width = 1280) => runChecks(page, { flow: 'f', checkpoint: 'c', width }, options);
const rules = (r) => r.findings.map((f) => f.rule);
const kinds = (r) => r.notes.map((n) => n.kind);

const doc = (body, style = '') => `<html lang="en"><head><title>t</title><style>.reveal{opacity:0;transition:opacity .3s}.reveal.in{opacity:1}.tall{height:2500px}${style}</style></head><body>${body}
<script>const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } })); document.querySelectorAll('.reveal').forEach((e) => io.observe(e));</script></body></html>`;
const BELOW = '<section class="reveal"><a href="/a" aria-label="Something else">Read the report</a><p style="color:#aaa">faint</p></section>';
const PAGE = doc(`<main><h1>x</h1><div class="tall"></div>${BELOW}</main>`);
const REVEALED = ['label-content-name-mismatch', 'color-contrast'];
const assertRevealed = (r) => { for (const rule of REVEALED) assert.ok(rules(r).includes(rule), `${rule} missing: ${rules(r)}`); };

for (const width of [390, 1280]) {
  for (const [label, only] of [['gate', GATE_CHECKS], ['full walk', undefined]]) {
    test(`content revealed on scroll is in the first scan (${label}, ${width}px)`, async (t) => {
      if (skip) return t.skip(skip);
      assertRevealed(await withPage(PAGE, (p) => scan(p, { only }, width), width));
    });
  }
}

test('axe runs after the reveal fade has finished', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc('<main><h1>x</h1><div class="tall"></div><section class="reveal"><p style="color:#666">fine once shown</p><p style="color:#aaa">faint</p></section></main>', '.reveal{transition:opacity 1500ms}');
  const r = await withPage(html, (p) => scan(p, { only: ['axe'] }));
  assert.deepEqual(r.findings.filter((f) => f.rule === 'color-contrast').map((f) => f.measured.fg), ['#aaaaaa']);
});

test('window scroll and focus are back where the flow left them, also with smooth scrolling', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc(`<main><h1>x</h1><input id="i" aria-label="i" style="position:fixed;top:0"><div class="tall"></div>${BELOW}<div class="tall"></div></main>`, 'html{scroll-behavior:smooth}');
  await withPage(html, async (p) => {
    await p.evaluate(() => { window.scrollTo({ top: 300, behavior: 'instant' }); document.getElementById('i').focus(); window.addEventListener('scroll', () => { if (window.scrollY > 1000) document.getElementById('i').blur(); }); });
    assertRevealed(await scan(p, { only: ['axe'] }));
    assert.deepEqual(await p.evaluate(() => [window.scrollY, document.activeElement.id]), [300, 'i']);
  });
});

test('the main scroll container is scrolled too, and put back', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc(`<main style="height:100vh;overflow:auto;scroll-behavior:smooth"><h1>x</h1><div class="tall"></div>${BELOW}</main>`, 'body{margin:0}');
  await withPage(html, async (p) => {
    await p.evaluate(() => document.querySelector('main').scrollTo({ top: 120, behavior: 'instant' }));
    assertRevealed(await scan(p, { only: ['axe'] }));
    assert.equal(await p.evaluate(() => document.querySelector('main').scrollTop), 120);
  }, 390);
});

test('in an app shell with a locked body, what the main container mounts on scroll is scanned', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc(`<main style="height:100vh;overflow:auto"><h1>x</h1><div class="tall"></div><div id="end">end</div></main><script>new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); end.append(document.createElement('img')); } }).observe(document.getElementById('end'));</script>`, 'body{margin:0;overflow:hidden}');
  assert.ok(rules(await withPage(html, (p) => scan(p, { only: ['axe'] }))).includes('image-alt'));
});

// A feed: each time the end comes into view it asks the server for one more item, which answers after `delay` ms.
const FEED = `<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><div class="tall" style="height:2500px"></div><div id="end">end</div></main>
<script>let busy; new IntersectionObserver(async (es) => { if (!es[0].isIntersecting || busy) return; busy = true; await (await fetch('/item')).text(); const d = document.createElement('div'); d.style.height = '1500px'; d.append(document.createElement('img')); end.before(d); busy = false; }).observe(end);</script></body></html>`;

/** The page at `/`, any other path answered after `delay(path)` ms (never, when it gives null). */
async function served(html, delay, fn) {
  const server = http.createServer((req, res) => {
    if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(html);
    const ms = delay(req.url);
    if (ms !== null) setTimeout(() => res.writeHead(200).end('ok'), ms);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    return await fn(page);
  } finally { await context.close(); server.closeAllConnections(); server.close(); }
}

test('a feed loads the same items however fast the server answers, and says it did not reach the end', async (t) => {
  if (skip) return t.skip(skip);
  const scans = [];
  for (const ms of [0, 150, 900]) scans.push(await served(FEED, () => ms, (p) => scan(p, { only: ['axe'] })));
  const ids = (r) => r.findings.filter((f) => f.rule === 'image-alt').map((f) => f.id).sort();
  assert.equal(ids(scans[0]).length, 3); // the load at the end of the page as it was, and the two growth rounds
  for (const r of scans.slice(1)) assert.deepEqual(ids(r), ids(scans[0]));
  for (const r of scans) assert.deepEqual(kinds(r), ['end']);
});

test('a request the scroll started that never answers is waited for about 2 s, then said', async (t) => {
  if (skip) return t.skip(skip);
  const r = await served(FEED, () => null, (p) => scan(p, { only: ['axe'] }));
  assert.deepEqual(kinds(r), ['loading']);
});

test('a page that polls is scanned with no note', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><div style="height:2500px"></div></main><script>setInterval(() => fetch('/poll'), 100);</script></body></html>`;
  await served(html, () => 20, async (p) => {
    const waited = [], wait = p.waitForLoadState.bind(p);
    p.waitForLoadState = (state, options) => { waited.push(state); return wait(state, options); };
    assert.deepEqual(kinds(await revealByScrolling(p)), []);
    assert.deepEqual(waited, ['load']); // never network idle, which a polling page does not reach
  });
});

test('the scroll stops at 60 positions: what is past 30 screens is left, with a note', async (t) => {
  if (skip) return t.skip(skip);
  await withPage(doc('<main><h1>x</h1></main><div style="height:36000px"></div>'), async (p) => {
    await p.evaluate(() => { window.__deepest = 0; document.addEventListener('scroll', () => { window.__deepest = Math.max(window.__deepest, window.scrollY); }); });
    const r = await revealByScrolling(p, { maxMs: 600_000 }); // no time limit, so a slow machine does not stop it first
    assert.equal(await p.evaluate(() => window.__deepest), 59 * 450);
    assert.deepEqual(kinds(r), ['end']);
    assert.equal(await p.evaluate(() => window.__a11yScroll), undefined);
  });
});

test('content that hides again out of view is counted, menus, sr-only and positioned or aria-hidden text are not', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<html lang="en"><head><title>t</title><style>.r{opacity:0}.r.in{opacity:1}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}.hid{opacity:0}</style></head><body><main><h1>x</h1><div style="height:2500px"></div>
<section class="r"><h2>again</h2><p>each time</p></section><span class="sr">for readers</span><ul style="position:absolute;visibility:hidden"><li>closed menu</li></ul><div aria-hidden="true" class="hid">decoration</div><div style="display:none">gone</div></main>
<script>const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('in', e.isIntersecting))); io.observe(document.querySelector('.r'));</script></body></html>`;
  const r = await withPage(html, (p) => scan(p, { only: ['axe'] }));
  assert.deepEqual(r.notes, [{ kind: 'hidden', count: 2, checkpoint: 'c', width: 1280 }]);
});

test('a wrapper that clips around the scroll container is said: axe skips contrast below the fold there', async (t) => {
  if (skip) return t.skip(skip);
  for (const style of ['body{margin:0;overflow:hidden}', 'body{margin:0}.w{height:100vh;overflow:hidden}']) {
    const html = doc(`<div class="w"><main style="height:100vh;overflow:auto"><h1>x</h1><div class="tall"></div>${BELOW}</main></div>`, style);
    const r = await withPage(html, (p) => scan(p, { only: ['axe'] }));
    assert.deepEqual(kinds(r), ['clipped'], style);
  }
});

test('a column-reverse container is scrolled towards its start and put back', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc(`<main style="height:100vh;overflow:auto;display:flex;flex-direction:column-reverse"><div><h1>x</h1>${BELOW}<div class="tall"></div></div></main>`, 'body{margin:0}');
  await withPage(html, async (p) => {
    await p.evaluate(() => { document.querySelector('main').scrollTop = -100; });
    await scan(p, { only: ['axe'] });
    // not asserted through axe: it skips text rules for what a container has scrolled out of view
    assert.deepEqual(await p.evaluate(() => [document.querySelector('section').classList.contains('in'), document.querySelector('main').scrollTop]), [true, -100]);
  });
});

test('a dialog the scroll opens is said, left open, and keeps the focus', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc(`<main><h1>x</h1><input id="i" aria-label="i"><div class="tall"></div><div id="end">end</div></main><dialog id="d" aria-label="d"><button id="b">ok</button></dialog><script>new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); d.showModal(); } }).observe(end);</script>`);
  await withPage(html, async (p) => {
    await p.focus('#i');
    const r = await scan(p, { only: ['axe'] });
    assert.ok(kinds(r).includes('opened'), kinds(r).join());
    assert.deepEqual(await p.evaluate(() => [document.getElementById('d').open, document.activeElement.id]), [true, 'b']);
  });
});

test('a page that navigates while it is scrolled fails the scan, it is not scanned under the old address', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><div style="height:2500px"></div><div id="end">end</div></main><script>new IntersectionObserver((es) => { if (es[0].isIntersecting) location.href = '/next'; }).observe(end);</script></body></html>`;
  await served(html, () => 0, async (p) => {
    await assert.rejects(scan(p, { only: ['axe'] }), /scroll before the scan: the page navigated while it was being scrolled/);
  });
});

test('the page keeps nothing of the scroll when the settle fails', async (t) => {
  if (skip) return t.skip(skip);
  await withPage(PAGE, async (p) => {
    p.waitForLoadState = async () => { throw new Error('boom'); };
    await assert.rejects(revealByScrolling(p), /boom/);
    assert.equal(await p.evaluate(() => window.__a11yScroll), undefined);
  });
});

test('a modal whose wrapper has no box of its own counts as open', async (t) => {
  if (skip) return t.skip(skip);
  const r = await withPage(doc('<main><h1>x</h1><div class="tall"></div></main><div aria-modal="true" role="dialog" aria-label="d"><div style="position:fixed;inset:0"><button>ok</button></div></div>'), (p) => scan(p, { only: ['axe'] }));
  assert.deepEqual(kinds(r), ['modal']);
});

test('a tall narrow sidebar is scrolled past; a drawer as tall and wide, or with a hidden trigger, is judged as such', async (t) => {
  if (skip) return t.skip(skip);
  const panel = (width, trigger = '') => doc(`<main><h1>x</h1><button aria-expanded="true" aria-controls="n" style="${trigger}">Menu</button><div class="tall"></div>${BELOW}</main><nav id="n" style="position:fixed;top:0;bottom:0;right:0;width:${width}"><a href="/a">a</a></nav>`);
  assertRevealed(await withPage(panel('250px'), (p) => scan(p, { only: ['axe'] })));
  assert.deepEqual(kinds(await withPage(panel('70%'), (p) => scan(p, { only: ['axe'] }))), ['popup']);
  assertRevealed(await withPage(panel('70%', 'display:none'), (p) => scan(p, { only: ['axe'] })));
});

test('a modal that locks the body is still said, on a page longer than the screen', async (t) => {
  if (skip) return t.skip(skip);
  const modal = '<div role="dialog" aria-modal="true" aria-label="d" style="position:fixed;inset:0"><button>ok</button></div>';
  const locked = (height) => doc(`<main><h1>x</h1><div style="height:${height}px"></div></main>${modal}`, 'body{overflow:hidden}');
  assert.deepEqual(kinds(await withPage(locked(2500), (p) => scan(p, { only: ['axe'] }))), ['modal']);
  assert.deepEqual(kinds(await withPage(locked(100), (p) => scan(p, { only: ['axe'] }))), []);
});

const AGAIN = '<section class="r"><h2>again</h2><p>each time</p></section>';
const repeating = (body) => `<html lang="en"><head><title>t</title><style>.r{opacity:0}.r.in{opacity:1}</style></head><body>${body}
<script>const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('in', e.isIntersecting))); io.observe(document.querySelector('.r'));</script></body></html>`;

test('hidden text is counted inside a fixed or absolute app root', async (t) => {
  if (skip) return t.skip(skip);
  for (const root of ['<main style="position:fixed;inset:0;overflow:auto">', '<main style="position:absolute;inset:0;overflow:auto">']) {
    const r = await withPage(repeating(`${root}<h1>x</h1><div style="height:2500px"></div>${AGAIN}</main>`), (p) => scan(p, { only: ['axe'] }));
    assert.deepEqual(r.notes.map((n) => [n.kind, n.count]), [['hidden', 2]], root);
  }
});

test('text in a closed accordion of no height is not counted', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc('<main><h1>x</h1><div style="height:0;overflow:hidden;visibility:hidden"><div><p>closed panel</p></div></div><div class="tall"></div></main>');
  assert.deepEqual(kinds(await withPage(html, (p) => scan(p, { only: ['axe'] }))), []);
});

test('a dialog with no aria-modal that the scroll shows is said and keeps the focus', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc(`<main><h1>x</h1><input id="i" aria-label="i"><div class="tall"></div><div id="end">end</div></main><div id="d" role="dialog" aria-label="News" style="display:none;position:fixed;bottom:0"><button id="b">ok</button></div><script>new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { o.disconnect(); d.style.display = 'block'; b.focus(); } }).observe(end);</script>`);
  await withPage(html, async (p) => {
    await p.focus('#i');
    const r = await scan(p, { only: ['axe'] });
    assert.deepEqual(kinds(r), ['opened']);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'b');
  });
});

test('the notes of a run make one line per kind, with the count and the checkpoints', () => {
  const note = (kind, checkpoint, width, count) => ({ kind, checkpoint, width, ...(count ? { count } : {}) });
  const lines = scrollLines([{ flow: 'a', notes: [note('modal', 'home', 390), note('modal', 'home', 1280), note('hidden', 'home', 390, 3)] }, { flow: 'b', notes: [note('modal', 'cart', 390), note('hidden', 'cart', 390, 12)] }, { flow: 'c' }]);
  assert.deepEqual(lines, [
    'scroll: not scrolled, a modal dialog is open; content shown only on scroll is not scanned (3 scans): a / home (390, 1280px), b / cart (390px)',
    'scroll: elements with text were hidden again, or never shown (opacity 0 or visibility), after being scrolled past; they are not fully scanned (2 scans, up to 12 elements): a / home (390px), b / cart (390px)',
  ]);
});

const countScrolls = (p) => p.evaluate(() => { window.__scrolls = 0; document.addEventListener('scroll', () => window.__scrolls++, true); });
const scrolls = (p) => p.evaluate(() => window.__scrolls);

test('a page that fits the viewport is not scrolled and says nothing', async (t) => {
  if (skip) return t.skip(skip);
  await withPage(doc('<main><h1>x</h1></main>'), async (p) => {
    await countScrolls(p);
    const r = await scan(p, { only: ['axe'] });
    assert.deepEqual([await scrolls(p), r.notes], [0, []]);
  });
});

test('nothing is scrolled while a modal dialog is open', async (t) => {
  if (skip) return t.skip(skip);
  for (const [dialog, open, warned] of [
    [true, '<div role="dialog" aria-label="d" style="position:fixed;top:0"><button>ok</button></div>', false],
    [false, '<div role="dialog" aria-modal="true" aria-label="d" style="position:fixed;top:0"><button>ok</button></div>', true],
    [false, '<dialog id="d" aria-label="d"><button>ok</button></dialog><script>d.showModal()</script>', true],
  ]) {
    await withPage(doc(`<main><h1>x</h1><div class="tall"></div></main>${open}`), async (p) => {
      await countScrolls(p);
      const r = await scan(p, { only: ['axe'], dialog });
      assert.equal(await scrolls(p), 0, open);
      assert.deepEqual(kinds(r), warned ? ['modal'] : []);
    });
  }
});

test('an open menu or popover stays open: the page is not scrolled, with a warning', async (t) => {
  if (skip) return t.skip(skip);
  const closing = (markup) => doc(`<main><h1>x</h1>${markup}<div class="tall"></div></main><script>addEventListener('scroll', () => { const m = document.getElementById('m'); if (m.matches(':popover-open')) m.hidePopover(); m.hidden = true; });</script>`);
  for (const markup of [
    '<button aria-haspopup="menu" aria-expanded="true">Menu</button><ul id="m" role="menu"><li role="menuitem">a</li></ul>',
    '<button aria-expanded="true" aria-controls="m">Menu</button><ul id="m" style="position:absolute"><li><a href="/a">a</a></li></ul>',
    '<div id="m" popover="manual">pop</div><script>document.getElementById("m").showPopover()</script>',
  ]) {
    await withPage(closing(markup), async (p) => {
      const r = await scan(p, { only: ['axe'] });
      assert.equal(await p.evaluate(() => document.getElementById('m').hidden), false, markup);
      assert.deepEqual(kinds(r), ['popup'], markup);
    });
  }
});

test('an expanded accordion or a non-modal banner does not stop the scroll', async (t) => {
  if (skip) return t.skip(skip);
  const html = doc(`<main><h1>x</h1><button aria-expanded="true" aria-controls="a">More</button><div id="a">text</div><div class="tall"></div>${BELOW}</main><div role="dialog" aria-label="Cookies" style="position:fixed;bottom:0">cookies</div>`);
  const r = await withPage(html, (p) => scan(p, { only: ['axe'] }));
  assertRevealed(r);
  assert.deepEqual(kinds(r), []); // the banner was there before: the scroll opened nothing
});
