// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { RENDERED_CONFIG, AXE_COVERED } from './rendered-html.mjs';
import { checkRenderedHtml } from './rendered-html.mjs';
import { AXE_TAGS } from './checks.mjs';

const require = createRequire(import.meta.url);

test('every overlap entry names a rule html-validate enables and an axe rule the walk runs', async () => {
  const { HtmlValidate } = await import('html-validate');
  const config = await new HtmlValidate({ ...RENDERED_CONFIG, rules: { 'heading-level': 'warn' } }).getConfigFor('x.html');
  const enabled = new Set([...config.getRules()].filter(([, v]) => v[0]).map(([k]) => k));
  const axeRules = new Set(require('axe-core').getRules().filter((/** @type {any} */ r) => r.tags.some((/** @type {string} */ t) => AXE_TAGS.includes(t))).map((/** @type {any} */ r) => r.ruleId));
  assert.ok(Object.keys(AXE_COVERED).length > 0);
  for (const [rule, { axe, reason }] of Object.entries(AXE_COVERED)) {
    assert.ok(enabled.has(rule), `${rule} is not enabled by the preset`);
    assert.ok(axeRules.has(axe), `${axe} does not run with ${AXE_TAGS}`);
    assert.ok(reason.length > 0);
  }
  assert.ok(Object.isFrozen(AXE_COVERED));
});

test('rules axe covers are off in the rendered-html check', () => {
  for (const rule of Object.keys(AXE_COVERED)) assert.equal(/** @type {Record<string, string>} */ (RENDERED_CONFIG.rules)[rule], 'off');
});

test('an invalid autocomplete value gives no html-validate finding (axe reports it)', async () => {
  const html = '<!doctype html><html lang="en"><head><title>t</title></head><body><label>Name <input autocomplete="nope"></label></body></html>';
  const out = await checkRenderedHtml(html, { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' });
  assert.deepEqual(out.filter((f) => f.rule === 'valid-autocomplete'), []);
});

test('findings inside <noscript> are one needs-human item, not required; the same problem outside stays required', async () => {
  const html = '<!doctype html><html lang="en"><head><title>t</title></head><body><a href="/y"></a><noscript><nav><a href="/x"></a></nav></noscript><div class="noscript-note"><a href="/z"></a></div></body></html>';
  const ctx = { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' };
  const out = await checkRenderedHtml(html, ctx);
  assert.deepEqual(out.filter((f) => f.target.includes('noscript') && f.rule !== 'noscript-content').map((f) => f.target), []);
  const human = out.filter((f) => f.severity === 'needs-human');
  assert.equal(human.length, 1);
  assert.match(human[0]?.message ?? '', /JavaScript/);
  assert.match(human[0]?.message ?? '', /wcag\/h30/);
  const required = out.filter((f) => f.severity === 'required');
  assert.ok(required.some((f) => f.rule === 'wcag/h30' && !f.target.includes('noscript:')));
  assert.ok(required.some((f) => f.target === 'html > body > div > a'), 'a class name containing noscript is not <noscript>');
  assert.equal(required.filter((f) => /noscript:/.test(f.target)).length, 0);
  assert.equal((await checkRenderedHtml(html, ctx)).find((f) => f.severity === 'needs-human')?.id, human[0]?.id);
});

test('an id on the <noscript>, or on an element inside it, still puts the finding in the needs-human item', async () => {
  const ctx = { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' };
  const page = (/** @type {string} */ inner) => `<!doctype html><html lang="en"><head><title>t</title></head><body>${inner}<a href="/y"></a></body></html>`;
  for (const inner of ['<noscript id="nojs"><a href="/x"></a></noscript>', '<NOSCRIPT><nav id="m"><a href="/x"></a></nav></NOSCRIPT>']) {
    const out = await checkRenderedHtml(page(inner), ctx);
    assert.deepEqual(out.filter((f) => f.severity === 'required').map((f) => f.target), ['html > body > a'], inner);
    assert.equal(out.filter((f) => f.rule === 'noscript-content').length, 1, inner);
  }
});

test('"<noscript>" text that is not an element opens no range: the findings stay required; an unclosed <noscript> hides nothing', async () => {
  const ctx = { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' };
  const head = '<!doctype html><html lang="en"><head><title>t</title></head><body>';
  const cases = {
    'a script string': '<script>var s = "<noscript>";</script><a href="/y"></a>',
    'a comment': '<!-- <noscript> --><a href="/y"></a>',
    'an attribute value': '<div title="<noscript>"></div><a href="/y"></a>',
    'a script string closed by a later real one': '<script>var s = "<noscript>";</script><a href="/y"></a><noscript><p>x</p></noscript>',
    'an unclosed noscript': '<noscript><a href="/y"></a>',
  };
  for (const [name, body] of Object.entries(cases)) {
    const out = await checkRenderedHtml(head + body + '</body></html>', ctx);
    assert.ok(out.some((f) => f.severity === 'required' && f.rule === 'wcag/h30'), name);
    assert.equal(out.filter((f) => f.rule === 'noscript-content').length, 0, name);
  }
});

const formPage = (/** @type {string} */ form) => `<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>x</h1>${form}</main></body></html>`;
const h32Of = async (/** @type {string} */ form) => (await checkRenderedHtml(formPage(form), { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' })).filter((f) => f.rule === 'wcag/h32');

test('wcag/h32: a form with only a hidden input has no user-operable field, so no finding', async () => {
  assert.deepEqual(await h32Of('<form><input type="hidden" name="intent" value="next"></form>'), []);
});

test('wcag/h32: a form with a field and no submit is needs-human (H32 is sufficient, not required), and says why', async () => {
  const out = await h32Of('<form><label>Name <input type="text"></label></form>');
  assert.equal(out.length, 1);
  assert.equal(out[0]?.severity, 'needs-human');
  assert.match(out[0]?.message ?? '', /does not change the context/);
  assert.match(out[0]?.message ?? '', /form="<id>"/);
  assert.match(out[0]?.message ?? '', /in this markup/);
  assert.match(out[0]?.message ?? '', /ignore this/);
});

test('wcag/h32: a form with a submit button gives nothing', async () => {
  assert.deepEqual(await h32Of('<form><label>Name <input type="text"></label><button type="submit">Send</button></form>'), []);
});

test('wcag/h32: a field elsewhere that points to the form with form= makes it a form with a field', async () => {
  const out = await h32Of('<form id="f"><input type="hidden" name="intent"></form><input form="f" type="text" aria-label="Name">');
  assert.deepEqual(out.map((f) => f.severity), ['needs-human']);
  assert.deepEqual(await h32Of('<form id="f"><input type="hidden" name="intent"></form><input form="other" type="text" aria-label="Name">'), []);
});

// formPage: html 0, head 1, title 2, body 3, main 4, h1 5, form 6, then the form's children from 7
test('wcag/h32: only a custom element the page reported as a shadow host may hold a field; a plain one is not a field', async () => {
  const withHost = (/** @type {string} */ form, /** @type {number} */ elements, hosts = /** @type {{ index: number, tag: string }[]} */ ([])) =>
    checkRenderedHtml(formPage(form), { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' }, { elements, hosts }).then((out) => out.filter((f) => f.rule === 'wcag/h32'));
  assert.deepEqual(await withHost('<form><my-card></my-card></form>', 8), []);
  assert.deepEqual((await withHost('<form><my-card></my-card></form>', 8, [{ index: 7, tag: 'my-card' }])).map((f) => f.severity), ['needs-human']);
});

test('shadow host indexes that do not line up with the HTML never fail the check: every custom element counts as a possible field, and one warning says so', async () => {
  const page = formPage('<form><my-card></my-card></form>');
  const run = async (/** @type {number} */ elements, /** @type {{ index: number, tag: string }[]} */ hosts) => {
    const warnings = /** @type {string[]} */ ([]);
    const out = await checkRenderedHtml(page, { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' }, { elements, hosts }, warnings);
    return { h32: out.filter((f) => f.rule === 'wcag/h32').map((f) => f.severity), warnings };
  };
  for (const bad of [await run(9, []), await run(8, [{ index: 7, tag: 'other-el' }])]) {
    assert.deepEqual(bad.h32, ['needs-human']);
    assert.equal(bad.warnings.length, 1);
    assert.match(bad.warnings[0], /^warning: .*c.*custom element/);
  }
  assert.deepEqual((await run(8, [])).warnings, []); // aligned: no warning, and a plain <my-card> is no field
});

test('elements inside <noscript> are not counted when lining up shadow host indexes (the page holds them as text)', async () => {
  const html = '<!doctype html><html lang="en"><head><title>t</title></head><body><noscript><p>a</p><p>b</p></noscript><form><my-card></my-card></form></body></html>';
  // html 0, head 1, title 2, body 3, noscript 4, form 5, my-card 6
  const out = await checkRenderedHtml(html, { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' }, { elements: 7, hosts: [{ index: 6, tag: 'my-card' }] });
  assert.deepEqual(out.filter((f) => f.rule === 'wcag/h32').map((f) => f.severity), ['needs-human']);
});

test('wcag/h32: a bare contenteditable attribute (no value) is a field; contenteditable=false is not', async () => {
  assert.deepEqual((await h32Of('<form><div contenteditable></div></form>')).map((f) => f.severity), ['needs-human']);
  assert.deepEqual(await h32Of('<form><div contenteditable="false"></div></form>'), []);
});

test('wcag/h32: a field role always counts; contenteditable=false only rules out elements with no field role', async () => {
  assert.deepEqual((await h32Of('<form><div role="checkbox" contenteditable="false" aria-checked="false" tabindex="0" aria-label="x"></div></form>')).map((f) => f.severity), ['needs-human']);
  assert.deepEqual(await h32Of('<form><div contenteditable="false">fixed</div></form>'), []);
  assert.deepEqual((await h32Of('<form><div contenteditable="true" role="textbox" aria-label="x"></div></form>')).map((f) => f.severity), ['needs-human']);
});

test('wcag/h32: of two forms on one page only the one with a field is reported', async () => {
  const out = await h32Of('<form id="a"><input type="hidden" name="i"></form><form id="b"><label>Name <input type="text"></label></form>');
  assert.equal(out.length, 1);
  assert.match(out[0]?.target ?? '', /#b/);
});
