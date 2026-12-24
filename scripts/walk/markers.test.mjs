// The kit leaves nothing of its own on the page: a later scan would report it in a finding's target or lint it in the rendered HTML.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { runChecks, tabWalk, textSpacing } from './checks.mjs';

let browser, skip = false;
before(async () => { try { browser = await chromium.launch(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; } });
after(async () => { await browser?.close(); });

async function withPage(html, fn) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try { const page = await context.newPage(); await page.setContent(html); return await fn(page); } finally { await context.close(); }
}
// two look-alike links that axe can only tell apart by an attribute or a position, a stop outside the kit's focusable list, and a body with its own tabindex
const PAGE = '<!DOCTYPE html><html lang="en"><head><title>t</title></head><body tabindex="-1"><main><h1>x</h1><div><a href="/a" style="color:#bbb">more</a></div><div><a href="/a" style="color:#bbb">more</a></div><div contenteditable="true" aria-label="note">n</div></main></body></html>';
const documentHtml = (p) => p.evaluate(() => document.documentElement.outerHTML);

test('two scans of one page give the same axe targets and HTML, with no kit marker in a finding or in the HTML', async (t) => {
  if (skip) return t.skip(skip);
  await withPage(PAGE, async (p) => {
    const original = await documentHtml(p);
    const scans = [];
    for (let i = 0; i < 2; i++) scans.push(await runChecks(p, { flow: 'f', checkpoint: 'c', width: 1280 }, {}));
    const axe = (r) => r.findings.filter((f) => f.source === 'axe').map((f) => [f.id, f.rule, f.target]);
    assert.ok(axe(scans[0]).length >= 2);
    assert.deepEqual(axe(scans[1]), axe(scans[0]));
    assert.equal(scans[1].html, scans[0].html);
    assert.doesNotMatch(JSON.stringify(scans.map((r) => [r.findings, r.html])), /a11y-i|__a11y/);
    assert.equal(await documentHtml(p), original);
  });
});

test('the tab walk leaves no marker when it fails half way', async (t) => {
  if (skip) return t.skip(skip);
  await withPage(PAGE, async (p) => {
    const original = await documentHtml(p);
    const press = p.keyboard.press.bind(p.keyboard);
    let n = 0;
    p.keyboard.press = async (key) => { if (++n > 2) throw new Error('boom'); return press(key); };
    await assert.rejects(tabWalk(p), /boom/);
    assert.equal(await documentHtml(p), original);
  });
});

test('the text spacing style is removed when the check fails', async (t) => {
  if (skip) return t.skip(skip);
  await withPage(PAGE, async (p) => {
    const original = await documentHtml(p);
    p.waitForTimeout = async () => { throw new Error('boom'); };
    await assert.rejects(textSpacing(p), /boom/);
    assert.equal(await documentHtml(p), original);
  });
});

test('an element out of the page during the tab walk and put back later is not named by the marker', async (t) => {
  if (skip) return t.skip(skip);
  // focusing the first link takes the second off the page, as a menu does with what it closes
  const html = PAGE.replace('</main>', '</main><script>document.querySelector("a").addEventListener("focus", () => { const a = document.querySelectorAll("a")[1]; if (a) { window.away = [a, a.parentElement]; a.remove(); } });</script>');
  await withPage(html, async (p) => {
    await tabWalk(p);
    await p.evaluate(() => { const [a, parent] = window.away; parent.append(a); });
    const r = await runChecks(p, { flow: 'f', checkpoint: 'c', width: 1280 }, { only: ['axe', 'rendered-html'] });
    assert.ok(r.findings.length);
    assert.doesNotMatch(JSON.stringify([r.findings, r.html]), /a11y-i/);
  });
});
