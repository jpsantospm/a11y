// A finding id must not move with the ids a framework makes up on each load (React useId, React Aria, Radix…).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { checkAxe, checkKeyboard, checkLabels, checkContrastNonText, stableAxeTarget } from './checks.mjs';
import { checkRenderedHtml } from './rendered-html.mjs';
import { dedupe } from './run.mjs';
import { makeFinding, fingerprint, withoutGenerated, UNSTABLE_ID } from '../findings.mjs';

let browser, skip = false;
const ctx = { flow: 'f', checkpoint: 'c', width: 1280 };
before(async () => { try { browser = await chromium.launch(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; } });
after(async () => { await browser?.close(); });

const id = (target) => makeFinding(ctx, { source: 'axe', rule: 'r', severity: 'required', target, message: 'm' }).id;

// Two loads of one page: only the generated parts differ. Each pair is [one load, the next].
const PAIRS = [
  ['#_r_h_', '#_r_d_'],
  ['#_R_1H2_', '#_R_9_'],
  ['#«r1»', '#«r2v»'],
  ['#\\:r1\\:', '#\\:rb\\:'],
  ['[id=":R2mcq:"] > a', '[id=":R9:"] > a'],
  ['#_r_4_-lunch', '#_r_9_-lunch'],
  ['label[for=_r_1_]', 'label[for=_r_2_]'],
  ['a[href="#_r_1_"]', 'a[href="#_r_2_"]'],
  ['ul[aria-controls="_r_1_"][aria-describedby="x _r_2_"]', 'ul[aria-controls="_r_3_"][aria-describedby="x _r_4_"]'],
  ['div[role="img"][aria-labelledby="react-aria9851445782-_r_5_"]:nth-child(1)', 'div[role="img"][aria-labelledby="react-aria5522355166-_r_5_"]:nth-child(1)'],
  ['button#react-aria9851445782-_r_d_ "Cancel evaluation"', 'button#react-aria5522355166-_r_b_ "Cancel evaluation"'],
  ['#react-aria-12', '#react-aria-40'],
  ['#radix-12', '#radix-7'],
  ['#headlessui-menu-button-3', '#headlessui-menu-button-9'],
  ['#ember412', '#ember977'],
  ['#mui-36512', '#mui-4'],
  ['#radix-\\:r1\\:', '#radix-\\:r7\\:'],
  ['[id="headlessui-menu-button-:r1:"]', '[id="headlessui-menu-button-:rv:"]'],
  ['#\\:r1\\:-label', '#\\:ra0\\:-label'],
  ['[aria-labelledby="x :R1ab:"]', '[aria-labelledby="x :R2cd:"]'],
];

test('a generated id takes no part in the finding id, wherever it sits', () => {
  for (const [a, b] of PAIRS) assert.equal(id(a), id(b), `${a} vs ${b}`);
  assert.notEqual(id('#_r_4_-lunch'), id('#_r_4_-dinner'), 'a stable suffix still tells two apart');
});

test('a hand-written id keeps its finding id: the hash of the target as it is', () => {
  const written = ['#_related', '#r_1', '#tbl_r_1_', '#react-section', '#react-aria', '#item-100', '#radix-menu', '#member12', '#december2024',
    'html:root:nth-child(1) > a', 'input:required', 'a:right', ':root .x', '#section-:results:', 'button "Save"', 'h1', 'title "A"', '[aria-labelledby="name-label"]',
    // Tailwind variants and names with colons
    '.md\\:rtl\\:pl-4', '.rtl\\:pl-4', '.hover\\:ring\\:x', '.data-\\[x\\]\\:rtl\\:pl-4', '.\\[\\&\\]\\:rs\\:p-1', 'form:right:name', 'form:role:x', 'form:radio:x', 'form:region:name', 'button ":ring: me"', '#:role:', 'block__r_top_x', '.block__r_top_x'];
  const onMain = /^(?::r|radix-|headlessui-|react-|ember|\d)|[0-9a-f]{8,}|\d{3,}/i; // UNSTABLE_ID before generated ids were told apart
  for (const t of written) {
    assert.equal(UNSTABLE_ID.test(t), onMain.test(t), `anchoring: ${t}`);
    assert.equal(withoutGenerated(t), t);
    assert.equal(id(t), fingerprint({ flow: 'f', checkpoint: 'c', rule: 'r', target: t }), t);
  }
});

test('React 19 ids are not anchored on; what was unstable before stays so, hand-written ids stay usable', () => {
  for (const x of ['_r_h_', '_R_1H2_', '«r1»', ':r1:', 'react-section', 'x-_r_1_']) assert.ok(UNSTABLE_ID.test(x), x);
  for (const x of ['_related', 'r_1', 'tbl_r_1_', 'name', 'main-nav']) assert.ok(!UNSTABLE_ID.test(x), x);
});

test('stableAxeTarget passes over a generated name attribute', () => {
  const t = stableAxeTarget({ html: '<input type="radio" name="react-aria123456-_r_1_" value="a">', target: ['input[value="a"]'] });
  assert.equal(t, 'input[value="a"]');
});

const pageOf = (n) => `<html lang="en"><head><title>t</title><style>.low{color:#aaa;background:#fff} button:focus{outline:none} .rev{display:flex;flex-direction:row-reverse}</style></head><body><main><h1>x</h1>
<p class="low" id="_r_${n}h_">Lunch</p><p class="low" id="_r_${n}i_">Lunch</p>
<div role="img" aria-labelledby="react-aria9851445${n}-_r_5_"></div><div role="img" aria-labelledby="react-aria9851445${n}-_r_6_"></div>
<button id="react-aria9851445${n}-_r_d_">Cancel</button> <button id="react-aria9851445${n}-_r_e_">Cancel</button>
<div class="rev" id="_r_${n}a_"><button>a</button></div><div class="rev" id="_r_${n}b_"><button>b</button></div>
<input id="_r_${n}j_"><input id="_r_${n}k_">
<input type="radio" id="_r_${n}m_" name="_r_${n}n_" aria-label="One" style="appearance:none;width:30px;height:30px;border:0">
<input type="radio" id="_r_${n}o_" name="_r_${n}n_" aria-label="One" style="appearance:none;width:30px;height:30px;border:0">
<a href="#a" id="_r_${n}r_"></a><a href="#b" id="_r_${n}s_"></a>
<label for="_r_${n}p_">gone</label><label for="_r_${n}q_">gone</label>
</main></body></html>`;

const CHECKS = {
  axe: (p) => checkAxe(p, ctx),
  keyboard: (p) => checkKeyboard(p, ctx),
  labels: (p) => checkLabels(p, ctx),
  contrast: (p) => checkContrastNonText(p, ctx),
  'rendered-html': async (p) => checkRenderedHtml(await p.content(), ctx),
};

async function load(n) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    await page.setContent(pageOf(n));
    const out = {};
    for (const [name, check] of Object.entries(CHECKS)) out[name] = await check(page);
    return out;
  } finally { await context.close(); }
}

test('two loads with other generated ids give the same ids, and siblings stay apart', async (t) => {
  if (skip) return t.skip(skip);
  const [a, b] = [await load(1), await load(2)];
  for (const name of Object.keys(CHECKS)) {
    assert.deepEqual(a[name].map((f) => f.id), b[name].map((f) => f.id), name);
  }
  // as the walk keeps them: one per id (the Tab walk reports its first stop again when it comes round)
  const count = (fs, rule) => dedupe(fs.filter((f) => f.rule === rule)).length;
  assert.equal(count(a.axe, 'color-contrast'), 2);
  assert.equal(count(a.axe, 'role-img-alt'), 2);
  assert.equal(count(a.labels, 'input-no-name'), 2);
  assert.equal(count(a.labels, 'orphan-label'), 2);
  assert.equal(count(a.keyboard, 'css-reorders-focusables'), 2);
  assert.equal(count(a.keyboard, 'no-focus-indicator'), 4, 'two "Cancel", "a" and "b"');
  assert.equal(count(a.contrast, 'non-text-contrast-unknown'), 2);
  assert.equal(count(a['rendered-html'], 'wcag/h30'), 2, 'two links with no text');
  const cancel = dedupe(a.keyboard.filter((f) => f.rule === 'no-focus-indicator' && f.target.includes('"Cancel"')));
  assert.equal(cancel.length, 2);
  assert.deepEqual(cancel.map((f) => f.target), ['button "Cancel"', 'button "Cancel"'], 'the target names the element without the id that will not be there next time');
});

// One generated-id element axe fails and one it cannot decide read the same once the ids are gone.
const BOTH = `<html lang="en"><head><title>t</title></head><body style="background:#fff"><main><h1>x</h1>
<p id="_r_2_" style="color:#aaa;background-image:linear-gradient(#fff,#eee)">undecided</p>
<p id="_r_1_" style="color:#aaa">fails</p></main></body></html>`;

test('a violation and an undecided item that read the same keep two ids, whatever the walk merges', async (t) => {
  if (skip) return t.skip(skip);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(BOTH);
    const fs = (await checkAxe(page, ctx)).filter((f) => f.rule === 'color-contrast');
    assert.deepEqual(fs.map((f) => f.severity).sort(), ['needs-human', 'required']);
    assert.deepEqual(dedupe(fs).map((f) => f.severity).sort(), ['needs-human', 'required']);
  } finally { await context.close(); }
});
