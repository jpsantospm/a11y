import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { liveAnnouncerPlacement, announcerNote, GONE_NOTE } from './live-announcers.mjs';

let browser, skip = false;
before(async () => { try { browser = await chromium.launch(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; } });
after(async () => { await browser?.close(); });

async function withPage(html, fn) {
  const context = await browser.newContext();
  try { const page = await context.newPage(); await page.setContent(html); return await fn(page); } finally { await context.close(); }
}
/** `nodes` are `{ ancestry, target }` as axe gives them; a plain array is a list of ancestries whose target is the last step's own selector. */
const where = (html, nodes, before = () => {}) => withPage(html, async (p) => { await before(p); return liveAnnouncerPlacement(p, nodes.map((n) => (Array.isArray(n) ? { ancestry: n, target: [n[0] instanceof Array ? n[0].map((x) => x.split(' > ').pop()) : n[0].split(' > ').pop()] } : n))); });
const SHELL = '<main><h1>x</h1><p id="p"><i id="o">o</i></p></main><div data-live-announcer><div><span id="n"></span></div></div>';

test('a node inside the announcer is placed there; one outside is null', async (t) => {
  if (skip) return t.skip(skip);
  assert.deepEqual(await where(SHELL, [['#n'], ['#o'], ['[data-live-announcer] > div > span']]), [{ library: 'react-aria' }, null, { library: 'react-aria' }]);
});

test('a node removed after axe is placed through its nearest ancestor that still exists', async (t) => {
  if (skip) return t.skip(skip);
  const gone = (p) => p.evaluate(() => document.querySelector('[data-live-announcer]').replaceChildren());
  assert.deepEqual(await where(SHELL, [['html > body > div:nth-child(2) > div > span']], gone), [{ library: 'react-aria' }]);
});

test('a removed node whose ancestors are all outside the announcer, or that matches nothing, is gone (not silently outside)', async (t) => {
  if (skip) return t.skip(skip);
  assert.deepEqual(await where(SHELL, [['html > body > main > p > b'], ['#nowhere > b'], ['html > body > main > p#p > b > u']]), ['gone', 'gone', 'gone']);
});

test('shadow targets: closest is tested at the host and inside the shadow root', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<div data-live-announcer><div id="h1"></div></div><div id="h2"></div><div id="h3"></div><script>'
    + 'document.querySelector("#h1").attachShadow({mode:"open"}).innerHTML = "<span id=x></span>";'
    + 'document.querySelector("#h2").attachShadow({mode:"open"}).innerHTML = "<div data-live-announcer><span id=y></span></div>";'
    + 'document.querySelector("#h3").attachShadow({mode:"open"}).innerHTML = "<span id=z></span>";</script>';
  assert.deepEqual(await where(html, [[['#h1', '#x']], [['#h2', '#y']], [['#h3', '#z']], [['#h3', '#gone']]]), [{ library: 'react-aria' }, { library: 'react-aria' }, null, 'gone']);
});

test('a target through an iframe is not resolved', async (t) => {
  if (skip) return t.skip(skip);
  assert.deepEqual(await where(SHELL, [['iframe', '#n']]), [null]);
});

test('a sibling inserted before the announcer, after axe, never downgrades a real failure outside it', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<h1>x</h1><div id="app"><span id="bad"></span></div><div data-live-announcer><span id="n"></span></div>';
  const move = (p) => p.evaluate(() => document.querySelector('h1').remove()); // #app is now child 1 and the announcer child 2: the ancestry for #app now names the announcer
  const node = { ancestry: [['html > body > div:nth-child(2) > span']], target: [['#bad']] };
  assert.deepEqual(await where(html, [node], move), [null]); // the full path now names the announcer, but #bad still exists and is found by its target
  assert.deepEqual(await where(html, [node]), [null]);
  const inside = { ancestry: [['html > body > div:nth-child(3) > span']], target: [['#n']] };
  assert.deepEqual(await where(html, [inside]), [{ library: 'react-aria' }]);
  assert.deepEqual(await where(html, [inside], move), [{ library: 'react-aria' }]);
});

test('a node that moved is found by its target: one match is used, several are gone, none falls back to the ancestors', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<h1>x</h1><div id="app"><p><i id="bad"></i></p></div><div data-live-announcer><span id="n"></span></div>';
  const move = (p) => p.evaluate(() => document.querySelector('h1').remove()); // body > div:nth-child(2) is now the announcer and has no p > i
  const app = { ancestry: [['html > body > div:nth-child(2) > p > i']], target: [['#bad']] };
  assert.deepEqual(await where(html, [app], move), [null]);
  const twice = (p) => p.evaluate(() => { document.querySelector('h1').remove(); document.querySelector('p').append(document.createElement('i')); });
  assert.deepEqual(await where(html, [{ ancestry: app.ancestry, target: [['p > i']] }], twice), ['gone']);
  assert.deepEqual(await where(html, [{ ancestry: [['html > body > div:nth-child(2) > span']], target: [['#n']] }], move), [{ library: 'react-aria' }]);
  const none = (p) => p.evaluate(() => { document.querySelector('h1').remove(); document.querySelector('#n').remove(); });
  assert.deepEqual(await where(html, [{ ancestry: [['html > body > div:nth-child(2) > span']], target: [['#n']] }], none), [{ library: 'react-aria' }]); // gone: ancestor fallback
});

test('a node with no ancestry or target, or a multi-frame one, is null and never throws', async (t) => {
  if (skip) return t.skip(skip);
  assert.deepEqual(await where(SHELL, [{ target: [['#n']] }, { ancestry: [['html > body > div:nth-child(2) > div > span']] }, {}, { ancestry: 'html', target: '#n' }, { ancestry: [['a'], ['b']], target: [['a'], ['b']] }]), [null, null, null, null, null]);
});

test('the notes name the library and say what to do', () => {
  assert.match(announcerNote('react-aria'), /live announcer \(react-aria\), not the app's markup.*report upstream/);
  assert.match(GONE_NOTE, /gone before the kit could check/);
});
