import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { checkAxe, checkZoom, checkLabels, checkKeyboard, checkReflow, checkDialog, checkContrastNonText, checkSpacing, checkStructure, checkMotion, runChecks, tabWalk, reflow, zoom200, textSpacing, GATE_CHECKS } from './checks.mjs';
import { RENDERED_CONFIG } from './rendered-html.mjs';
import { contentWithoutOverlays, pageForHtmlCheck } from './dev-overlays.mjs';
import { makeFinding, measuredText, SUMMARY_MESSAGE_MAX } from '../findings.mjs';
import { startFocusLog, markFocusLog, focusHistory, evaluateWithDescribe, DIALOG_SEL } from './focus-log.mjs';

let browser, skip = false;
const ctx = { flow: 'f', checkpoint: 'c', width: 1280 };
before(async () => { try { browser = await chromium.launch(); } catch (e) { skip = `headless Chromium not available: ${e.message.split('\n')[0]}`; } });
after(async () => { await browser?.close(); });

async function withPage(html, fn, viewport = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ viewport });
  try { const page = await context.newPage(); await page.setContent(html); return await fn(page); } finally { await context.close(); }
}
const has = (fs, rule) => fs.find((f) => f.rule === rule);

test('skip links are found by where they point, in any language', async (t) => {
  if (skip) return t.skip(skip);
  const run = (html) => withPage(html, (p) => checkStructure(p, ctx));
  assert.equal(has(await run('<a href="#c">Aller au contenu</a><nav>n</nav><main id="c"><h1>x</h1></main>'), 'no-skip-link'), undefined);
  assert.ok(has(await run('<a href="#top">Top</a><nav>n</nav><div id="top"></div><main><h1>x</h1></main>'), 'no-skip-link'));
});

test('axe findings use the findings shape and cite WCAG', async (t) => {
  if (skip) return t.skip(skip);
  const fs = await withPage('<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><img src="a.png"></main></body></html>', (p) => checkAxe(p, ctx));
  const f = has(fs, 'image-alt');
  assert.ok(f);
  assert.equal(f.severity, 'required');
  assert.deepEqual(f.wcag, ['1.1.1']);
  assert.match(f.id, /^[0-9a-f]{40}$/);
  assert.equal(f.evidence, 'browser');
});

const NODE = '<div role="img" aria-labelledby="gone"></div>';
const withAnnouncer = (inner, outside = '') => `<html lang="en"><head><title>t</title></head><body><main><h1>x</h1>${outside}</main><div data-live-announcer>${inner}</div></body></html>`;
const axeOf = (html, rule, fn = (p) => p) => withPage(html, async (p) => (await checkAxe(fn(p), ctx)).filter((f) => f.rule === rule));

test('axe hits inside the UI library live announcer are needs-human with a note and a reason; the same node elsewhere stays required', async (t) => {
  if (skip) return t.skip(skip);
  const inside = await axeOf(withAnnouncer(NODE), 'role-img-alt');
  assert.ok(inside.length);
  for (const f of inside) {
    assert.equal(f.severity, 'needs-human');
    assert.match(f.message, /\(this node is in the UI library's live announcer \(react-aria\), not the app's markup: .*report upstream if broken\)$/);
    assert.equal(f.measured.reason, 'live-announcer');
  }
  const outside = await axeOf(withAnnouncer('', NODE), 'role-img-alt');
  assert.ok(outside.length);
  assert.ok(outside.every((f) => f.severity === 'required' && !/announcer/.test(f.message) && !f.measured));
});

test('an axe incomplete hit inside the announcer (aria-valid-attr-value) says axe could not decide, then the note', async (t) => {
  if (skip) return t.skip(skip);
  const [f] = await axeOf(withAnnouncer(NODE), 'aria-valid-attr-value');
  assert.equal(f.severity, 'needs-human');
  assert.match(f.message, /^axe could not decide: .+ \(this node is in the UI library's live announcer \(react-aria\)/);
  assert.equal(f.measured.reason, 'live-announcer');
  const [o] = await axeOf(withAnnouncer('', NODE), 'aria-valid-attr-value');
  assert.match(o.message, /^axe could not decide: [^(]+$/);
});

test('an announcement removed between axe and the placement check is still placed through its announcer ancestor', async (t) => {
  if (skip) return t.skip(skip);
  // react-aria removes announcements on a timer: drop the node as soon as the placement read starts
  const dropAfterAxe = (p) => new Proxy(p, { get: (target, key) => (key === 'evaluate'
    ? async (fn, arg) => { if (Array.isArray(arg) && Array.isArray(arg[0])) await target.evaluate(() => document.querySelector('[data-live-announcer]').replaceChildren()); return target.evaluate(fn, arg); }
    : typeof target[key] === 'function' ? target[key].bind(target) : target[key]) });
  const inside = await axeOf(withAnnouncer(NODE), 'role-img-alt', dropAfterAxe);
  assert.ok(inside.length);
  assert.ok(inside.every((f) => f.severity === 'needs-human' && f.measured.reason === 'live-announcer'));
});

test('a node gone before the check, with no announcer ancestor left, keeps axe\'s severity and says it was gone', async (t) => {
  if (skip) return t.skip(skip);
  const dropAfterAxe = (p) => new Proxy(p, { get: (target, key) => (key === 'evaluate'
    ? async (fn, arg) => { if (Array.isArray(arg) && Array.isArray(arg[0])) await target.evaluate(() => document.querySelector('#flash').remove()); return target.evaluate(fn, arg); }
    : typeof target[key] === 'function' ? target[key].bind(target) : target[key]) });
  const [f] = await axeOf(withAnnouncer('', `<section><div id="flash">${NODE}</div></section>`), 'role-img-alt', dropAfterAxe);
  assert.equal(f.severity, 'required');
  assert.match(f.message, /\(this node was gone before the kit could check where it sat\)$/);
  assert.equal(f.measured, undefined);
});

test('inputs with no accessible name are required; placeholder-only is recommended', async (t) => {
  if (skip) return t.skip(skip);
  const fs = await withPage('<body><input id="a"><input id="b" placeholder="Name"><label for="c">ok</label><input id="c"><label for="ghost">x</label></body>', (p) => checkLabels(p, ctx));
  assert.equal(has(fs, 'input-no-name')?.target, 'input#a');
  assert.equal(has(fs, 'input-no-name')?.severity, 'required');
  assert.equal(has(fs, 'placeholder-only-label')?.severity, 'recommended');
  assert.ok(has(fs, 'orphan-label'));
  assert.equal(fs.filter((f) => f.target === 'input#c').length, 0);
});

test('keyboard: missing focus indicator found, tidy page clean', async (t) => {
  if (skip) return t.skip(skip);
  const bad = await withPage('<body><style>button:focus{outline:none}</style><button>One</button></body>', (p) => checkKeyboard(p, ctx));
  assert.ok(has(bad, 'no-focus-indicator'));
  assert.equal(has(bad, 'no-focus-indicator').severity, 'needs-human'); // a heuristic: a person confirms
  const good = await withPage('<body><button>One</button><a href="#x">Two</a></body>', (p) => checkKeyboard(p, ctx));
  assert.deepEqual(good, []);
});

test('keyboard trap: focus that cycles between two controls is reported', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><button id="a">A</button><button id="b">B</button><button id="c">C</button><script>
    a.addEventListener('keydown',e=>{if(e.key==='Tab'&&e.shiftKey){e.preventDefault();b.focus()}});
    b.addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();a.focus()}});
  </script></body>`;
  const fs = await withPage(html, (p) => checkKeyboard(p, ctx));
  assert.ok(has(fs, 'keyboard-trap'));
  assert.equal(has(fs, 'keyboard-trap').severity, 'required');
});

test('keyboard trap: two look-alike scroll-focusable blocks are two stops, not a loop', async (t) => {
  if (skip) return t.skip(skip);
  const pre = '<pre style="width:200px;overflow-x:auto;white-space:pre">const sample = "a long line of code that scrolls sideways past the box edge";</pre>';
  const links = Array.from({ length: 6 }, (_, i) => `<a href="#l${i}">Link ${i}</a>`).join(' ');
  const fs = await withPage(`<body><a href="#a">A</a> <a href="#b">B</a> <a href="#c">C</a> <a href="#d">D</a>${pre}${pre}${links}</body>`, (p) => checkKeyboard(p, ctx));
  assert.equal(has(fs, 'keyboard-trap'), undefined);
  const stops = await withPage(`<body><a href="#a">A</a> <a href="#b">B</a> <a href="#c">C</a> <a href="#d">D</a>${pre}${pre}${links}</body>`, (p) => tabWalk(p));
  const pres = stops.filter((s) => s.el === 'pre');
  assert.equal(pres.length, 2);
  assert.notEqual(pres[0].id, pres[1].id);
});

test('keyboard trap: a link added after load is not counted twice, so a full cycle is not a trap', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><a id="a" href="#a">A</a> <a href="#b">B</a> <a href="#c">C</a> <a href="#d">D</a> <a href="#e">E</a><script>
    a.addEventListener('focus',()=>{const l=document.createElement('a');l.href='#late';l.textContent='Late';document.body.append(l)},{once:true});
  </script></body>`;
  const fs = await withPage(html, (p) => checkKeyboard(p, ctx));
  assert.equal(has(fs, 'keyboard-trap'), undefined);
});

test('keyboard trap: a re-walked page still counts its scroll-focusable stops, so a small real trap is found', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><a href="#a">A</a> <a href="#b">B</a> <a href="#c">C</a> <a href="#d">D</a><pre id="p" style="width:100px;overflow-x:auto;white-space:pre">a long line of code that scrolls sideways past the box edge</pre><a href="#e">E</a><script>
    p.addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();document.querySelector('a').focus()}});
  </script></body>`;
  await withPage(html, async (p) => {
    assert.ok(has(await checkKeyboard(p, ctx), 'keyboard-trap'));
    assert.ok(has(await checkKeyboard(p, ctx), 'keyboard-trap'));
  });
});

test('keyboard trap: a native radio group is one Tab stop, so a full walk is not a trap', async (t) => {
  if (skip) return t.skip(skip);
  const radios = (checked) => `<form><label><input type="radio" name="slot" value="1"${checked === 1 ? ' checked' : ''}> One</label><label><input type="radio" name="slot" value="2"> Two</label><label><input type="radio" name="slot" value="3"> Three</label></form>`;
  const links = '<a href="#a">A</a> <a href="#b">B</a> <a href="#c">C</a> <a href="#d">D</a> <a href="#e">E</a>';
  for (const checked of [0, 1]) {
    const fs = await withPage(`<body>${links}${radios(checked)}<a href="#z">Z</a></body>`, (p) => checkKeyboard(p, ctx));
    assert.equal(has(fs, 'keyboard-trap'), undefined, `checked=${checked}`);
    assert.equal(has(fs, 'tab-unreachable'), undefined, `checked=${checked}`);
  }
});

test('keyboard trap: a stop Tab cannot reach, while focus leaves for the browser, is needs-human tab-unreachable, not a trap', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<body><a href="#a">A</a> <a href="#b">B</a> <a href="#c">C</a> <a href="#d">D</a> <a href="#e">E</a><div inert><button>Never</button></div></body>';
  const fs = await withPage(html, (p) => checkKeyboard(p, ctx));
  assert.equal(has(fs, 'keyboard-trap'), undefined);
  const f = has(fs, 'tab-unreachable');
  assert.ok(f);
  assert.equal(f.severity, 'needs-human');
  assert.deepEqual(f.wcag, ['2.1.1']);
  assert.match(f.message, /wraps through the browser, but 1 focusable element was never reached/);
});

test('keyboard trap: radio groups with the same name in different forms, or joined by form=, are separate stops', async (t) => {
  if (skip) return t.skip(skip);
  const r = (attrs) => `<input type="radio" name="slot" ${attrs} aria-label="r">`;
  const links = '<a href="#a">A</a> <a href="#b">B</a> <a href="#c">C</a> <a href="#d">D</a> <a href="#e">E</a>';
  const html = `<body>${links}<form>${r('')}${r('')}</form><form id="f2">${r('')}${r('')}</form>${r('form="f2"')}${r('form="f2"')}</body>`;
  // the form="f2" radios belong to the second form, so they join its group: two stops, not three
  const stops = await withPage(html, (p) => tabWalk(p));
  const end = stops.find((s) => s.wrap || s.loop);
  assert.equal(end.reachable, 5 + 2);
  const html2 = `<body>${links}<form>${r('')}${r('')}</form><form>${r('')}${r('')}</form></body>`;
  const end2 = (await withPage(html2, (p) => tabWalk(p))).find((s) => s.wrap || s.loop);
  assert.equal(end2.reachable, 5 + 2);
});

test('keyboard trap: a short page that ends through the browser with an unreachable element is tab-unreachable', async (t) => {
  if (skip) return t.skip(skip);
  const fs = await withPage('<body><a href="#a">A</a> <a href="#b">B</a><div inert><button>Never</button></div></body>', (p) => checkKeyboard(p, ctx));
  assert.equal(has(fs, 'keyboard-trap'), undefined);
  assert.ok(has(fs, 'tab-unreachable'));
});

test('keyboard trap: focus landing on the body once early does not hide a real trap later', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><button id="gone">Gone</button><a href="#x">X</a><button id="a">A</button><button id="b">B</button><button id="c">C</button><script>
    gone.addEventListener('focus',()=>{gone.remove()},{once:true});
    a.addEventListener('keydown',e=>{if(e.key==='Tab'&&e.shiftKey){e.preventDefault();b.focus()}});
    b.addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();a.focus()}});
  </script></body>`;
  const stops = await withPage(html, (p) => tabWalk(p));
  assert.ok(stops.some((s) => s.el === 'body/browser-chrome'), 'the walk must have landed on the body');
  const fs = await withPage(html, (p) => checkKeyboard(p, ctx));
  assert.ok(has(fs, 'keyboard-trap'));
  assert.equal(has(fs, 'keyboard-trap').severity, 'required');
  assert.equal(has(fs, 'tab-unreachable'), undefined);
});

test('DOM order vs visual order: CSS reorder of focusables goes to needs-human', async (t) => {
  if (skip) return t.skip(skip);
  const fs = await withPage('<body><div style="display:flex;flex-direction:row-reverse"><button>One</button><button>Two</button></div></body>', (p) => checkKeyboard(p, ctx));
  assert.equal(has(fs, 'css-reorders-focusables')?.severity, 'needs-human');
});

test('reflow at 320 and non-text contrast', async (t) => {
  if (skip) return t.skip(skip);
  const wide = await withPage('<body><div style="width:900px;height:20px;background:#ccc">w</div></body>', (p) => checkReflow(p, ctx));
  assert.equal(wide[0]?.rule, 'horizontal-scroll-320');
  const c = await withPage('<body><input aria-label="a" style="border:1px solid #ddd;background:#fff"><input aria-label="b" style="border:1px solid #444"></body>', (p) => checkContrastNonText(p, ctx));
  assert.equal(c.filter((f) => f.rule === 'non-text-contrast').length, 1);
  assert.equal(c.find((f) => f.rule === 'non-text-contrast').severity, 'needs-human');
});

test('text spacing: clipped text is rated needs-human (heuristic)', async (t) => {
  if (skip) return t.skip(skip);
  const f = await withPage('<body><div style="height:36px;overflow:hidden;width:200px;font:14px/1.2 sans-serif">Two lines of text here, no more</div></body>', (p) => checkSpacing(p, ctx));
  assert.equal(f[0]?.rule, 'text-spacing-clipped');
  assert.equal(f[0].severity, 'needs-human');
});

const VISUALLY_HIDDEN_CSS = `.vh{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
  .vh2{position:absolute;clip-path:inset(50%);overflow:hidden;width:100px;height:20px}
  .vh3{position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap}`;

test('clip checks skip text hidden on purpose for screen readers, but not genuinely clipped text', async (t) => {
  if (skip) return t.skip(skip);
  const hidden = `<style>${VISUALLY_HIDDEN_CSS}</style><body><a href="#"><span class="vh">Skip to the main content</span></a><span class="vh2">Another long hidden label</span><span class="vh3">Third long hidden label</span></body>`;
  assert.deepEqual(await withPage(hidden, (p) => checkZoom(p, ctx)), []);
  assert.deepEqual(await withPage(hidden, (p) => checkSpacing(p, ctx)), []);
  const real = `<style>${VISUALLY_HIDDEN_CSS}</style><body><span class="vh">hidden label</span><div id="real" style="width:60px;overflow:hidden;white-space:nowrap">A genuinely clipped sentence</div></body>`;
  const partial = `<style>.p{position:absolute;clip-path:inset(50% 0 0 0);overflow:hidden;width:60px;height:20px;white-space:nowrap}</style><body><span class="p">Partially inset clipped text</span></body>`;
  assert.ok((await withPage(partial, (p) => checkZoom(p, ctx))).length > 0, 'a partial inset is not the screen-reader-only pattern');
  const z = await withPage(real, (p) => checkZoom(p, ctx));
  assert.equal(z.length, 1);
  assert.equal(z[0].rule, 'clipped-text-zoom200');
  assert.match(z[0].target, /genuinely/);
});

test('focus-offscreen: smooth scrolling does not fake an off-screen focus on links below the fold', async (t) => {
  if (skip) return t.skip(skip);
  const links = Array.from({ length: 30 }, (_, i) => `<p style="margin:0;height:300px"><a href="#l${i}">Link ${i}</a></p>`).join('');
  const page = `<style>html{scroll-behavior:smooth}</style><body>${links}</body>`;
  const fs = await withPage(page, async (p) => {
    const out = await checkKeyboard(p, ctx);
    const smooth = await p.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
    assert.equal(smooth, 'smooth'); // restored after the walk
    return out;
  }, { width: 390, height: 800 });
  assert.equal(fs.filter((f) => f.rule === 'focus-offscreen').length, 0);
});

const dialogPage = (closeOnEsc, focusIn) => `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
  const close=()=>{d.hidden=true;o.focus()};
  o.onclick=()=>{d.hidden=false;${focusIn ? 'x.focus()' : ''}};
  ${closeOnEsc ? "document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});" : ''}
</script></body>`;

test('dialog check: good dialog passes; bad ones are named', async (t) => {
  if (skip) return t.skip(skip);
  const run = (html) => withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); return checkDialog(p, ctx, { opener: o }); });
  assert.equal((await run(dialogPage(true, true))).length, 0);
  assert.ok(has(await run(dialogPage(true, false)), 'dialog-focus-not-inside'));
  assert.ok(has(await run(dialogPage(false, true)), 'dialog-esc-does-not-close'));
  const none = await withPage('<body><p>no dialog</p></body>', (p) => checkDialog(p, ctx, {}));
  assert.equal(none[0].severity, 'needs-human');
});

const lateDialog = (focusAfter, pullAfter) => `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
  o.onclick=()=>{d.hidden=false;${focusAfter == null ? '' : `setTimeout(()=>x.focus(),${focusAfter});`}${pullAfter == null ? '' : `setTimeout(()=>o.focus(),${pullAfter});`}};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true;o.focus()}});
</script></body>`;

test('dialog check: reads the steady focus state, not one early reading', async (t) => {
  if (skip) return t.skip(skip);
  const run = (html) => withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); return checkDialog(p, ctx, { opener: o }); });
  assert.ok(!has(await run(lateDialog(400)), 'dialog-focus-not-inside')); // focus arrives late, inside the 500 ms steady window
  assert.ok(has(await run(lateDialog(null)), 'dialog-focus-not-inside')); // never takes focus
  assert.ok(has(await run(lateDialog(0, 300)), 'dialog-focus-not-inside')); // lands, then pulled out
});

test('dialog check: the focus finding names the dialog checked, where focus is and the other visible dialogs', async (t) => {
  if (skip) return t.skip(skip);
  const two = `<body><div role="dialog" aria-label="Cookie notice"><p>We use cookies</p></div><button id="o">Open</button><section id="d" role="dialog" aria-label="Details" hidden><button id="x">Close</button></section><script>
    o.onclick=()=>{d.hidden=false;o.focus()};
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true;o.focus()}});
  </script></body>`;
  const run = (html) => withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); return checkDialog(p, ctx, { opener: o }); });
  const f = has(await run(two), 'dialog-focus-not-inside');
  assert.match(f.message, /\(checked: <div role=dialog "Cookie notice">; focus on: <button #o "Open">; 2 visible dialogs; others: <section "Details">\)/);
  const g = has(await run(two.replace('o.focus()};', 'o.blur()};')), 'dialog-focus-not-inside');
  assert.match(g.message, /focus on: body/);
  assert.doesNotMatch(g.id, /body|Cookie/); // the id does not carry the description
});

const longDialogs = (n) => {
  const long = 'tailwind-very-long-utility-class-name-that-goes-on-and-on';
  const dlg = (i) => `<my-very-long-custom-element-name-for-a-dialog-${i} class="${long}${i}" role="dialog" aria-label="Dialog number ${i} with a quite long accessible name">x</my-very-long-custom-element-name-for-a-dialog-${i}>`;
  return `<body>${Array.from({ length: n }, (_, i) => dlg(i + 1)).join('')}<button id="o">Open</button><script>o.onclick=()=>o.focus()</script></body>`;
};
const runOpen = (html) => withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); return checkDialog(p, ctx, { opener: o }); });
// what summary.md keeps of a message: the focus description must be inside the first 300 characters
const focusKept = (m) => { const x = /focus on: (body|<[^;)]*>)/.exec(m); return !!x && x.index + x[0].length <= 300; };

test('dialog check: the checked dialog and where focus is come first; the others are added only while the message fits 300 characters, then "+N more"', async (t) => {
  if (skip) return t.skip(skip);
  const f = has(await runOpen(longDialogs(4)), 'dialog-focus-not-inside');
  const head = f.message.slice(0, f.message.indexOf('; focus was inside') > 0 ? f.message.indexOf('; focus was inside') : undefined);
  assert.match(f.message, /\(checked: <my-very-long[^;]*; focus on: [^;]*; 4 visible dialogs/);
  assert.ok(focusKept(f.message), f.message);
  assert.ok(!f.message.slice(f.message.indexOf('others:')).includes('number 1'), 'the checked dialog is not in the others list');
  assert.ok(head.length <= 300, `message without history is ${head.length}`);
  assert.ok(!/class-name-that-goes-on-and-on1/.test(f.message), 'tokens are capped at 30 characters');
  assert.ok(!f.message.slice(f.message.indexOf('others:')).includes('.tailwind'), 'a named other has no class');
  assert.ok(!/\[(shadow host|iframe)\]/.test(f.message.slice(f.message.indexOf('others:'))), 'the short form has no kind suffix');
});

test('dialog check: more dialogs than are listed end in "+N more"', async (t) => {
  if (skip) return t.skip(skip);
  const small = '<body>' + [1, 2, 3, 4, 5, 6].map((i) => `<div role="dialog" aria-label="D${i}">x</div>`).join('') + '<button id="o">Open</button><script>o.onclick=()=>o.focus()</script></body>';
  const f = has(await runOpen(small), 'dialog-focus-not-inside');
  assert.match(f.message, /others: <div "D2">, <div "D3">, <div "D4">, \+2 more/);
});

test('dialog check: the unsettled finding keeps "focus on:" inside 300 characters with several long dialogs', async (t) => {
  if (skip) return t.skip(skip);
  const html = longDialogs(4).replace('o.onclick=()=>o.focus()', "o.onclick=()=>{let i=0;const d=document.querySelector('[role=dialog]');d.tabIndex=-1;setInterval(()=>(i++%2?o:d).focus(),200)}");
  const f = has(await runOpen(html), 'dialog-focus-unsettled');
  assert.ok(f, 'unsettled');
  assert.ok(focusKept(f.message), f.message);
  const nohist = f.message.split('; focus was inside')[0].split('; no focus move')[0];
  assert.ok(nohist.length <= 300, `message without history is ${nohist.length}`);
  const one = has(await runOpen(`<body><div role="dialog" aria-label="D">x<button id="i">in</button></div><button id="o">Open</button><script>o.onclick=()=>{let n=0;setInterval(()=>(n++%2?o:document.getElementById('i')).focus(),200)}</script></body>`), 'dialog-focus-unsettled');
  assert.match(one.message, /confirm by hand where focus is \(checked: <div role=dialog "D[^;]*; focus on: <button/);
});

test('dialog check: a name that changes while focus stays outside is "not inside", not "unsettled" (descriptors are not state)', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="n0" hidden>Panel</div><script>
    let n=0;o.onclick=()=>{d.hidden=false;setInterval(()=>d.setAttribute('aria-label','n'+(++n)),100)};
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true;o.focus()}});
  </script></body>`;
  const r = await withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); return checkDialog(p, ctx, { opener: o }); });
  assert.ok(has(r, 'dialog-focus-not-inside'));
  assert.ok(!has(r, 'dialog-focus-unsettled'));
});

test('dialog check: the name comes from aria-labelledby before aria-label, whitespace collapsed', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><h2 id="h">Edit
     profile</h2><div role="dialog" aria-label="Wrong" aria-labelledby="h">x</div><button id="o">Open</button></body>`;
  const f = has(await withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); return checkDialog(p, ctx, { opener: o }); }), 'dialog-focus-not-inside');
  assert.match(f.message, /checked: <div role=dialog "Edit profile">/);
});

// `before` runs in the page between the steady read and the describing read: focus moves exactly in the gap, with no timer to race.
const runMoved = (html, before) => withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); return checkDialog(p, ctx, { opener: o, beforeDescribe: () => p.evaluate(before) }); });

test('dialog check: not-returned names where focus went, with a space before the parenthesis', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
    o.onclick=()=>{d.hidden=false;x.focus()};
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true}});
  </script></body>`;
  const f = has(await withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); return checkDialog(p, ctx, { opener: o }); }), 'dialog-focus-not-returned');
  assert.equal(f.message, 'After Esc, focus did not return to the control that opened the dialog (focus on: body)');
});

test('dialog check: focus that moves after the steady read is said so, never described as the verdict', async (t) => {
  if (skip) return t.skip(skip);
  const outside = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
    o.onclick=()=>{d.hidden=false;o.focus()};
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true;o.focus()}});
  </script></body>`;
  const f = has(await runMoved(outside, () => document.getElementById('x').focus()), 'dialog-focus-not-inside');
  assert.equal(f.message, 'Dialog is open but keyboard focus is outside it (focus moved after the check)');
  const notReturned = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
    o.onclick=()=>{d.hidden=false;x.focus()};
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true}});
  </script></body>`;
  const g = has(await runMoved(notReturned, () => document.getElementById('o').focus()), 'dialog-focus-not-returned');
  assert.equal(g.message, 'After Esc, focus did not return to the control that opened the dialog (focus moved after the check)');
});

// A dialog driven by a script: `open` runs on click, `esc` on Escape (default: close and focus the opener).
const scriptedDialog = (open, esc = "d.hidden=true;o.focus()") => `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
  const T=(ms,fn)=>setTimeout(fn,ms);
  o.onclick=()=>{${open}};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){${esc}}});
</script></body>`;
const runDialog = (html, after) => withPage(html, async (p) => { const o = p.getByRole('button', { name: 'Open' }); await o.click(); const t0 = Date.now(); const r = await checkDialog(p, ctx, { opener: o }); return { r, ms: Date.now() - t0, extra: after ? await after(p) : null }; });

test('dialog check: focus in, out, back in is read at the end, not after a fixed wait', async (t) => {
  if (skip) return t.skip(skip);
  const { r } = await runDialog(scriptedDialog('d.hidden=false;x.focus();T(300,()=>o.focus());T(700,()=>x.focus())'));
  assert.deepEqual(r.map((f) => f.rule), []);
});

test('dialog check: focus that never settles is reported as unsettled, within the time cap', async (t) => {
  if (skip) return t.skip(skip);
  const { r, ms } = await runDialog(scriptedDialog('d.hidden=false;let i=0;setInterval(()=>(i++%2?o:x).focus(),200)'));
  assert.deepEqual(r.map((f) => f.rule), ['dialog-focus-unsettled']);
  assert.equal(r[0].severity, 'needs-human');
  assert.ok(ms < 5500, `took ${ms} ms`); // the 2 s budget, then Esc and the re-open (which flips again) each get theirs
});

test('dialog check: a dialog that closes by itself is not "not found"', async (t) => {
  if (skip) return t.skip(skip);
  const { r } = await runDialog(scriptedDialog('d.hidden=false;x.focus();T(300,()=>{d.hidden=true})'));
  assert.deepEqual(r.map((f) => f.rule), ['dialog-closed-itself']);
  assert.equal(r[0].severity, 'needs-human');
  assert.match(r[0].message, /\d+ ms/);
});

test('dialog check: a navigation during the poll is named, with its cause', async (t) => {
  if (skip) return t.skip(skip);
  await withPage(dialogPage(true, true), async (p) => {
    const o = p.getByRole('button', { name: 'Open' });
    await o.click();
    let n = 0;
    const flaky = new Proxy(p, { get(tg, k) { if (k === 'evaluate') return (...a) => (++n > 4 ? Promise.reject(new Error('Execution context was destroyed')) : tg.evaluate(...a)); const v = tg[k]; return typeof v === 'function' ? v.bind(tg) : v; } });
    await assert.rejects(checkDialog(flaky, ctx, { opener: o }), (e) => e.message === 'the page navigated during the dialog check: Execution context was destroyed' && /Execution context was destroyed/.test(String(e.cause?.message)));
  });
});

test('dialog check: focus that returns to the opener late still counts as returned', async (t) => {
  if (skip) return t.skip(skip);
  const { r } = await runDialog(scriptedDialog('d.hidden=false;x.focus()', 'd.hidden=true;T(300,()=>o.focus());T(450,()=>o.blur());T(800,()=>o.focus())'));
  assert.deepEqual(r.map((f) => f.rule), []);
});

// The kit's clock is driven (Date.now and page.waitForTimeout), so a busy machine changes nothing. `moves` = [[ms after Esc, script run in the page]].
// `opening` = the same, before Esc, from the start of the check; `beforeEsc`: script run at every kit wait before Esc. `slowRead`: kit time the first page read after Esc takes; `slowFirst`: the same for the first dialog read before Esc. `openerError`: thrown by every opener read.
// `decided`: kit time from Esc to the verdict (the re-open click, or the end when there is no re-open). `clicked`: the re-open was tried. `escAt`: kit time from the start to Esc.
const drivenEsc = (t, html, moves = [], { opener: withOpener = true, selector = '#o', opening = [], beforeEsc, slowRead = 0, slowFirst = 0, openerError } = {}) => withPage(html, async (p) => {
  p.setDefaultTimeout(2000); // an opener that is gone must not hold the re-open for 30 s
  const o = p.locator(selector);
  await o.click();
  let now = Date.now(), esc = null, decided = null, slow = slowRead, slowStart = slowFirst;
  const due = [...moves], first = [...opening], began = now;
  const clock = t.mock.method(Date, 'now', () => now);
  const driven = { press: async (k) => { await p.keyboard.press(k); esc = now; } };
  const page = new Proxy(p, { get(target, key) {
    if (key === 'keyboard') return driven;
    if (key === 'waitForTimeout') return async (ms) => {
      now += ms;
      if (esc === null && beforeEsc) await target.evaluate(beforeEsc);
      while (esc === null && first.length && now - began >= first[0][0]) await target.evaluate(first.shift()[1]);
      while (esc !== null && due.length && now - esc >= due[0][0]) await target.evaluate(due.shift()[1]);
    };
    if (key === 'evaluate') return async (...a) => {
      const r = await target.evaluate(...a);
      if (esc !== null) { now += slow; slow = 0; } else if (String(a[0]).startsWith('(')) { now += slowStart; slowStart = 0; } // the dialog read is sent as source
      return r;
    };
    const v = target[key]; return typeof v === 'function' ? v.bind(target) : v;
  } });
  const read = (method) => async (...a) => { if (openerError) throw openerError; return o[method](...a); };
  const opener = withOpener ? { count: read('count'), evaluate: read('evaluate'), evaluateAll: read('evaluateAll'), click: () => { decided = now - esc; return o.click(); } } : undefined;
  try {
    const r = await checkDialog(page, ctx, { opener });
    return { r, decided: decided ?? now - esc, clicked: decided !== null, escAt: esc === null ? null : esc - began };
  } finally { clock.mock.restore(); }
});
const closing = scriptedDialog('d.hidden=false;x.focus()', 'd.hidden=true');
const toOpener = "document.getElementById('o').focus()";
const toBody = "document.getElementById('o').blur()";
const NOT_RETURNED = 'After Esc, focus did not return to the control that opened the dialog (focus on: body)';

test('dialog check: focus that reaches the opener well after the steady window still counts as returned', async (t) => {
  if (skip) return t.skip(skip);
  const { r } = await drivenEsc(t, closing, [[1200, toOpener]]);
  assert.deepEqual(r.map((f) => f.rule), []);
});

test('dialog check: focus that never returns is required, decided when the budget ends', async (t) => {
  if (skip) return t.skip(skip);
  const { r, decided } = await drivenEsc(t, closing);
  assert.deepEqual(r.map((f) => [f.rule, f.severity, f.message]), [['dialog-focus-not-returned', 'required', NOT_RETURNED]]);
  assert.ok(decided >= 2000 && decided < 2500, `decided at ${decided} ms`);
});

test('dialog check: focus still moving when the budget ends after Esc is needs-human, not required', async (t) => {
  if (skip) return t.skip(skip);
  const flips = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => [i * 300, i % 2 ? toOpener : toBody]); // at 2 s: on body since 1.8 s
  const { r } = await drivenEsc(t, closing, flips);
  assert.deepEqual(r.map((f) => [f.rule, f.severity]), [['dialog-focus-unsettled', 'needs-human']]);
  assert.match(r[0].message, /^The dialog or focus had not settled 2\.0 s after Esc: .*\(focus on: body\)$/);
  const late = await drivenEsc(t, closing, [[1800, toOpener]]); // on the opener, but not for the steady window yet
  assert.deepEqual(late.r.map((f) => f.rule), ['dialog-focus-unsettled']);
  assert.match(late.r[0].message, /focus on: <button #o "Open">/);
});

test('dialog check: focus unsettled before and after Esc is two findings with their own ids', async (t) => {
  if (skip) return t.skip(skip);
  const flips = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => [i * 300, i % 2 ? toOpener : toBody]);
  const flip = "if(!d.hidden)(document.activeElement===x?o:x).focus()"; // open and never steady before Esc
  const { r } = await drivenEsc(t, closing, flips, { beforeEsc: flip });
  assert.deepEqual(r.map((f) => f.rule), ['dialog-focus-unsettled', 'dialog-focus-unsettled']);
  assert.notEqual(r[0].id, r[1].id);
});

test('dialog check: focus back at once or no opener wait no longer than the steady window', async (t) => {
  if (skip) return t.skip(skip);
  const atOnce = await drivenEsc(t, scriptedDialog('d.hidden=false;x.focus()'));
  assert.deepEqual(atOnce.r, []);
  const unknown = await drivenEsc(t, closing, [], { opener: false });
  assert.deepEqual(unknown.r.map((f) => f.rule), ['dialog-focus-return-unknown']);
  for (const x of [atOnce, unknown]) assert.ok(x.decided < 1000 && x.escAt < 1000, `Esc at ${x.escAt} ms, decided ${x.decided} ms later`);
});

test('dialog check: an opener removed or hidden on close is not returned, without crashing or waiting on it', async (t) => {
  if (skip) return t.skip(skip);
  for (const gone of ['o.remove()', 'o.hidden=true']) {
    const { r } = await drivenEsc(t, scriptedDialog('d.hidden=false;x.focus()', `d.hidden=true;${gone}`));
    assert.deepEqual(r.map((f) => f.rule), ['dialog-focus-not-returned'], gone);
  }
  // a role locator matches neither: a read that waited for it would hold the verdict for the page's default timeout
  await withPage(scriptedDialog('d.hidden=false;x.focus()', 'd.hidden=true;o.remove()'), async (p) => {
    p.setDefaultTimeout(30000);
    const o = p.getByRole('button', { name: 'Open' });
    await o.click();
    const t0 = performance.now();
    let ms;
    const r = await checkDialog(p, ctx, { opener: { evaluateAll: (...a) => o.evaluateAll(...a), click: async () => { ms = performance.now() - t0; } } });
    assert.deepEqual(r.map((f) => f.rule), ['dialog-focus-not-returned']);
    assert.ok(ms < 20000, `took ${ms} ms`);
  });
});

const unfocused = scriptedDialog('d.hidden=false', 'd.hidden=true;o.focus()'); // opens without taking focus
const inside = "document.getElementById('x').focus()";
const hide = "document.getElementById('d').hidden=true";
const idOf = (rule) => makeFinding(ctx, { source: 'dialog', rule, severity: 'required', target: 'dialog', message: '' }).id;

test('dialog check: a dialog that closes on Esc and opens again is not "Esc does not close"', async (t) => {
  if (skip) return t.skip(skip);
  for (const again of ['d.hidden=false', 'd.hidden=false;x.focus()']) {
    const { r, clicked } = await drivenEsc(t, closing, [[1000, `{const d=document.getElementById('d'),x=document.getElementById('x');${again}}`]]);
    assert.deepEqual(r.map((f) => [f.rule, f.severity, f.id]), [['dialog-focus-not-returned', 'required', idOf('dialog-focus-not-returned')]], again);
    assert.match(r[0].message, /\(dialog open again after the check\)$/);
    assert.equal(clicked, false, 'the open dialog covers the opener: no re-open click');
  }
});

test('dialog check: a re-open does not restart the 2 s after Esc', async (t) => {
  if (skip) return t.skip(skip);
  const { r, decided } = await drivenEsc(t, closing, [[1800, "document.getElementById('d').hidden=false"]]);
  assert.deepEqual(r.map((f) => f.rule), ['dialog-focus-unsettled']);
  assert.ok(decided >= 2000 && decided <= 2100, `decided at ${decided} ms`);
});

test('dialog check: an opener locator matching several elements is needs-human only when one of them has focus', async (t) => {
  if (skip) return t.skip(skip);
  const html = closing.replace('<button id="o">', '<button id="o" class="op">');
  const twin = "document.body.insertAdjacentHTML('beforeend','<button class=op>Open</button>')";
  const one = await drivenEsc(t, html, [[0, twin], [50, toOpener]], { selector: '.op' });
  assert.deepEqual(one.r.map((f) => [f.rule, f.severity]), [['dialog-focus-return-unknown', 'needs-human']]);
  assert.match(one.r[0].message, /matches several elements/);
  const none = await drivenEsc(t, html, [[0, twin]], { selector: '.op' });
  assert.deepEqual(none.r.map((f) => [f.rule, f.severity, f.id]), [['dialog-focus-not-returned', 'required', idOf('dialog-focus-not-returned')]]);
});

test('dialog check: one slow read after Esc does not count as a steady state', async (t) => {
  if (skip) return t.skip(skip);
  const { r } = await drivenEsc(t, scriptedDialog('d.hidden=false;x.focus()'), [[100, toBody]], { slowRead: 600 });
  assert.deepEqual(r.map((f) => f.rule), ['dialog-focus-not-returned']);
});

test('dialog check: one slow read before Esc is not a required "not inside", however long it takes', async (t) => {
  if (skip) return t.skip(skip);
  const { r } = await drivenEsc(t, unfocused, [], { slowFirst: 2100 });
  assert.deepEqual(r.map((f) => [f.rule, f.severity]), [['dialog-focus-unsettled', 'needs-human']]);
});

test('dialog check: a dialog that never took focus and then closes by itself says both', async (t) => {
  if (skip) return t.skip(skip);
  const never = await drivenEsc(t, unfocused, [], { opening: [[1200, hide]] });
  assert.deepEqual(never.r.map((f) => [f.rule, f.severity]), [['dialog-closed-itself', 'needs-human']]);
  assert.match(never.r[0].message, /^Dialog was open, then closed by itself \d+ ms later with no key pressed, and focus was never seen inside it: confirm/);
  const had = await drivenEsc(t, scriptedDialog('d.hidden=false;x.focus()'), [], { opening: [[300, hide]] });
  assert.match(had.r[0].message, /with no key pressed: confirm/);
});

test('dialog check: a read error names its real cause; "navigated" is said only of a navigation', async (t) => {
  if (skip) return t.skip(skip);
  const cause = new Error('locator.evaluateAll: Error: boom\n<p>more</p>');
  await assert.rejects(drivenEsc(t, closing, [], { openerError: cause }), (e) => e.message === 'the dialog check could not read the page: boom' && e.cause === cause);
  const opener = { evaluateAll: async () => { throw cause; }, click: async () => {} };
  await assert.rejects(withPage(closing, async (p) => { await p.locator('#o').click(); return runChecks(p, ctx, { dialog: true, opener, only: ['dialog'] }); }),
    { message: 'check dialog: the dialog check could not read the page: boom' });
});


test('dialog check: focus that enters the dialog late is inside it', async (t) => {
  if (skip) return t.skip(skip);
  for (const ms of [800, 1200]) {
    const { r } = await drivenEsc(t, unfocused, [], { opening: [[ms, inside]] });
    assert.deepEqual(r.map((f) => f.rule), [], `focus at ${ms} ms`);
  }
});

test('dialog check: focus that never enters the dialog is required once the budget ends; arriving at its end is needs-human', async (t) => {
  if (skip) return t.skip(skip);
  const never = await drivenEsc(t, unfocused);
  assert.deepEqual(never.r.map((f) => [f.rule, f.severity, f.id]), [['dialog-focus-not-inside', 'required', idOf('dialog-focus-not-inside')]]);
  assert.match(never.r[0].message, /^Dialog is open but keyboard focus is outside it \(checked: /);
  assert.ok(never.escAt >= 2000 && never.escAt <= 2100, `Esc at ${never.escAt} ms`);
  const late = await drivenEsc(t, unfocused, [], { opening: [[1800, inside]] });
  assert.deepEqual(late.r.map((f) => [f.rule, f.severity]), [['dialog-focus-unsettled', 'needs-human']]);
  assert.match(late.r[0].message, /^Dialog focus had not settled after 2\.0 s: confirm by hand where focus is/);
});

test('dialog check: a dialog that closes late after Esc did close; focus is then judged within the same 2 s', async (t) => {
  if (skip) return t.skip(skip);
  const slow = scriptedDialog('d.hidden=false;x.focus()', '');
  for (const [close, focus] of [[800, 800], [1200, 1200], [1200, 1300]]) {
    const { r, clicked } = await drivenEsc(t, slow, [[close, hide], [focus, toOpener]]);
    assert.deepEqual(r.map((f) => f.rule), [], `closed at ${close}, focus at ${focus} ms`);
    assert.equal(clicked, true);
  }
  const lost = await drivenEsc(t, slow, [[800, hide]]);
  assert.deepEqual(lost.r.map((f) => f.rule), ['dialog-focus-not-returned']);
  const unknown = await drivenEsc(t, slow, [[1200, hide]], { opener: false });
  assert.deepEqual(unknown.r.map((f) => f.rule), ['dialog-focus-return-unknown']);
  const atEnd = await drivenEsc(t, slow, [[1900, `${hide};${toOpener}`]]);
  assert.deepEqual(atEnd.r.map((f) => [f.rule, f.severity]), [['dialog-focus-unsettled', 'needs-human']]);
  assert.ok(atEnd.decided >= 2000 && atEnd.decided <= 2100, `decided at ${atEnd.decided} ms`);
});

test('dialog check: a dialog Esc never closes is reported when the budget ends', async (t) => {
  if (skip) return t.skip(skip);
  const { r, decided } = await drivenEsc(t, scriptedDialog('d.hidden=false;x.focus()', ''));
  assert.deepEqual(r.map((f) => [f.rule, f.severity, f.id]), [['dialog-esc-does-not-close', 'recommended', idOf('dialog-esc-does-not-close')]]);
  assert.ok(decided >= 2000 && decided <= 2100, `decided at ${decided} ms`);
});

test('dialog check: the re-open waits for a slow dialog to be open again', async (t) => {
  if (skip) return t.skip(skip);
  const { extra } = await runDialog(scriptedDialog('T(400,()=>{d.hidden=false;x.focus()})'), (p) => p.evaluate(() => !document.getElementById('d').hidden));
  assert.equal(extra, true);
});

test('runChecks picks checks by width', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><p>hi</p></main></body></html>';
  const narrow = await withPage(html, (p) => runChecks(p, { flow: 'f', checkpoint: 'c' }), { width: 320, height: 640 });
  assert.ok(narrow.ran.includes('reflow') && !narrow.ran.includes('zoom'));
  const wide = await withPage(html, (p) => runChecks(p, { flow: 'f', checkpoint: 'c' }));
  assert.ok(wide.ran.includes('zoom') && wide.ran.includes('spacing') && wide.skipped.length === 1);
});

test('axe keeps every node, and ids do not depend on class hashes', async (t) => {
  if (skip) return t.skip(skip);
  const imgs = (cls) => Array.from({ length: 12 }, (_, i) => `<img id="pic-${String.fromCharCode(97 + i)}" class="${cls}" src="x.png">`).join('');
  const page = (cls) => `<html lang="en"><head><title>t</title></head><body><main><h1>x</h1>${imgs(cls)}</main></body></html>`;
  const a = (await withPage(page('css-aaa111'), (p) => checkAxe(p, ctx))).filter((f) => f.rule === 'image-alt');
  const b = (await withPage(page('css-bbb222'), (p) => checkAxe(p, ctx))).filter((f) => f.rule === 'image-alt');
  assert.equal(a.length, 12);
  assert.deepEqual(a.map((f) => f.id).sort(), b.map((f) => f.id).sort());
  assert.equal(new Set(a.map((f) => f.id)).size, 12);
});

test('best-practice checks cite no criterion and are recommended; A/AA criteria are required', async (t) => {
  if (skip) return t.skip(skip);
  const s = await withPage('<body><nav>n</nav><h2>x</h2><h4>y</h4></body>', (p) => checkStructure(p, ctx));
  assert.ok(s.length >= 3 && s.every((f) => f.severity === 'recommended' && f.wcag.length === 0));
  const l = await withPage('<body><input></body>', (p) => checkLabels(p, ctx));
  assert.equal(has(l, 'input-no-name').severity, 'required');
  assert.equal(has(await withPage('<body><input placeholder="Email"></body>', (p) => checkLabels(p, ctx)), 'placeholder-only-label').severity, 'recommended');
});

test('rendered-html: html-validate on the page, a11y preset plus heading-level', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<!DOCTYPE html><html lang="en"><head><title>t</title></head><body><main><h1>x</h1><h3>skipped</h3><form><input aria-label="q"></form><div id="a"></div><div id="a"></div><p style="color:red">hi</p></main></body></html>';
  const r = await withPage(html, (p) => runChecks(p, { flow: 'f', checkpoint: 'c' }, { only: ['rendered-html'] }), { width: 1280, height: 800 });
  assert.deepEqual(r.ran, ['rendered-html']);
  assert.match(r.html, /<form/);
  const rules = r.findings.map((f) => f.rule);
  assert.ok(rules.includes('wcag/h32') && rules.includes('no-dup-id'));
  assert.equal(r.findings.find((f) => f.rule === 'heading-level').severity, 'recommended');
  assert.ok(!rules.includes('no-inline-style'));
  const h32 = r.findings.find((f) => f.rule === 'wcag/h32');
  assert.equal(h32.source, 'rendered-html');
  assert.equal(h32.severity, 'needs-human');
  assert.deepEqual(h32.wcag, ['3.2.2']);
  assert.ok(!rules.includes('wcag/h37')); // axe image-alt reports a missing alt
});

test('`only` limits the checks; the dialog check runs first; focus and scroll are restored', async (t) => {
  if (skip) return t.skip(skip);
  const page = `<html lang="en"><head><title>t</title></head><body><main><h1>x</h1>
    <button id="open" onclick="d.hidden=false;document.getElementById('in').focus()">Open</button><button id="other">Other</button>
    <div id="d" role="dialog" aria-label="Dlg" hidden><button id="in">Close</button></div>
    <div style="height:3000px"></div></main>
    <script>const d=document.getElementById('d');document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!d.hidden){d.hidden=true;document.getElementById('open').focus()}})</script></body></html>`;
  const r = await withPage(page, async (p) => {
    const opener = p.getByRole('button', { name: 'Open' });
    await opener.click();
    await p.evaluate(() => window.scrollTo(0, 400));
    const res = await runChecks(p, { flow: 'f', checkpoint: 'c' }, { dialog: true, opener, only: ['dialog', 'axe', 'keyboard'] });
    const state = await p.evaluate(() => ({ y: Math.round(scrollY), active: document.activeElement.id }));
    return { res, state };
  });
  assert.deepEqual(r.res.ran, ['dialog', 'axe', 'keyboard']);
  assert.equal(r.state.y, 400);
  assert.ok(['in', 'open'].includes(r.state.active)); // focus is where the dialog left it, not wherever the tab walk ended
});

test('rendered-html: rules that map to no WCAG criterion are recommended; criterion rules stay required', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<!DOCTYPE html><html lang="en"><head><title>t</title></head><body><main><h1>x</h1><button role="button">ok</button><form><input aria-label="q"></form></main></body></html>';
  const r = await withPage(html, (p) => runChecks(p, { flow: 'f', checkpoint: 'c' }, { only: ['rendered-html'] }));
  assert.equal(has(r.findings, 'no-redundant-role').severity, 'recommended');
  assert.equal(has(r.findings, 'wcag/h32').severity, 'needs-human');
});

test('GATE_CHECKS lives in checks.mjs', () => {
  assert.deepEqual(GATE_CHECKS, ['dialog', 'axe', 'rendered-html']);
});

test('axe label-content-name-mismatch (2.5.3, experimental in axe) is enabled and required', async (t) => {
  if (skip) return t.skip(skip);
  const fs = await withPage('<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><button aria-label="Go">Search the catalogue</button></main></body></html>', (p) => checkAxe(p, ctx));
  const f = has(fs, 'label-content-name-mismatch');
  assert.ok(f);
  assert.deepEqual(f.wcag, ['2.5.3']);
  assert.equal(f.severity, 'required');
});

test('checkTitles: empty titles are left to axe document-title; same title on different paths is one recommended finding listing the paths', async () => {
  const { checkTitles } = await import('./checks.mjs');
  const scans = [
    { checkpoint: 'a', url: 'http://x.test/a?q=1', title: 'App' },
    { checkpoint: 'b', url: 'http://x.test/b', title: 'App' },
    { checkpoint: 'a2', url: 'http://x.test/a?q=2', title: 'App' },
    { checkpoint: 'c', url: 'http://x.test/c', title: 'Unique' },
    { checkpoint: 'd', url: 'http://x.test/d', title: '  ' },
  ];
  const fs = checkTitles(scans, { flow: 'f', evidence: 'browser' });
  const dup = fs.filter((f) => f.rule === 'page-title-duplicate');
  assert.equal(dup.length, 1);
  assert.equal(dup[0].severity, 'recommended');
  assert.deepEqual(dup[0].wcag, ['2.4.2']);
  assert.match(dup[0].message, /\/a, \/b/);
  assert.doesNotMatch(dup[0].message, /\/c/);
  assert.equal(fs.filter((f) => f.checkpoint === 'd').length, 0);
});

test('runChecks records the URL the page ended on, and the requested one when it differs', async (t) => {
  if (skip) return t.skip(skip);
  const http = await import('node:http');
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(req.url === '/start' ? '<html lang="en"><head><title>s</title></head><body><main><h1>x</h1><script>history.replaceState({}, "", "/final")</script><img src="a.png"></main></body></html>' : 'no'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${srv.address().port}/start`);
    const r = await runChecks(page, { ...ctx, requestedUrl: '/start' }, { only: ['axe'] });
    assert.ok(r.findings.length);
    for (const f of r.findings) { assert.equal(f.url, '/final'); assert.equal(f.requestedUrl, '/start'); }
    const same = await runChecks(page, { ...ctx, requestedUrl: '/final' }, { only: ['axe'] });
    for (const f of same.findings) assert.equal(f.requestedUrl, undefined);
    await context.close();
  } finally { srv.close(); }
});

test('runAxe: runs only the WCAG tags, yet label-content-name-mismatch fires', async (t) => {
  if (skip) return t.skip(skip);
  const { runAxe } = await import('./checks.mjs');
  const html = '<!doctype html><html lang="en"><head><title>t</title></head><body><div><button aria-label="Send now">Go</button><img src="x.png"></div></body></html>';
  const ids = (await withPage(html, runAxe)).violations.map((v) => v.id);
  assert.ok(ids.includes('label-content-name-mismatch'), ids.join());
  assert.ok(ids.includes('image-alt'), ids.join());
  assert.ok(!ids.includes('region'), 'best-practice rule must not run');
  assert.ok(!ids.includes('landmark-one-main'), 'best-practice rule must not run');
});

test('checkTitles: hash routes are different pages', async () => {
  const { checkTitles } = await import('./checks.mjs');
  const scans = [
    { checkpoint: 'a', url: 'http://x.test/#/a', title: 'App' },
    { checkpoint: 'b', url: 'http://x.test/#/b', title: 'App' },
  ];
  assert.equal(checkTitles(scans, { flow: 'f', evidence: 'browser' }).filter((f) => f.rule === 'page-title-duplicate').length, 1);
  const plain = [{ checkpoint: 'a', url: 'http://x.test/p#top', title: 'App' }, { checkpoint: 'b', url: 'http://x.test/p#end', title: 'App' }];
  assert.equal(checkTitles(plain, { flow: 'f', evidence: 'browser' }).length, 0);
});

test('checkTitles: hashbang routes (#!/x) are different pages too', async () => {
  const { checkTitles } = await import('./checks.mjs');
  const scans = [
    { checkpoint: 'a', url: 'http://x.test/#!/a', title: 'App' },
    { checkpoint: 'b', url: 'http://x.test/#!/b', title: 'App' },
  ];
  const fs = checkTitles(scans, { flow: 'f', evidence: 'browser' });
  assert.equal(fs.filter((f) => f.rule === 'page-title-duplicate').length, 1);
});

test('axe contrast findings carry the measured colours and ratio, and the id does not depend on them', async (t) => {
  if (skip) return t.skip(skip);
  const page = (colour) => `<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><p id="p" style="color:${colour};background:#fff;font-size:16px">Low contrast text</p></main></body></html>`;
  const f = has(await withPage(page('#777'), (p) => checkAxe(p, ctx)), 'color-contrast');
  assert.deepEqual(f.measured, { fg: '#777777', bg: '#ffffff', ratio: 4.47, expected: 4.5, fontSize: '16px', fontWeight: 'normal' });
  assert.equal(measuredText(f.measured), '#777777 on #ffffff, 4.47:1 (needs 4.5:1), 16px normal');
  assert.equal(f.evidence, 'browser');
  const g = has(await withPage(page('#767676'), (p) => checkAxe(p, ctx)), 'color-contrast');
  assert.equal(g, undefined); // 4.54:1 passes
  const h = has(await withPage(page('#888'), (p) => checkAxe(p, ctx)), 'color-contrast');
  assert.equal(h.id, f.id); // other colours, same finding
  assert.equal(f.id, makeFinding(ctx, { source: 'axe', rule: 'color-contrast', severity: 'required', target: f.target, idTarget: 'p#p', message: 'x' }).id);
});

test('axe contrast over a background image is needs-human and says why', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><p id="p" style="color:#777;font-size:16px;background:url(data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=)">Text on an image</p></main></body></html>';
  const f = has(await withPage(html, (p) => checkAxe(p, ctx)), 'color-contrast');
  assert.equal(f.severity, 'needs-human');
  assert.equal(f.measured.reason, 'bgImage');
  assert.match(measuredText(f.measured), /reason: bgImage$/);
});

test('a finding without measured data has no measured key', () => {
  assert.equal('measured' in makeFinding(ctx, { source: 'axe', rule: 'r', severity: 'required', message: 'm' }), false);
});

const OVERLAY_BODY = (tag, attrs = '') => `<html lang="en"><head><title>t</title></head><body><main><h1>x</h1><button>ok</button></main><${tag}${attrs}><a href="#z" style="position:absolute;left:-500px;top:-500px">Off</a><p style="color:#ddd;background:#fff">Pale text</p><input id="u"></${tag}></body></html>`;

test('dev overlays are ignored by axe and the own checks, the same content outside them is found', async (t) => {
  if (skip) return t.skip(skip);
  for (const [tag, attrs] of [['nextjs-portal', ''], ['vite-error-overlay', ''], ['astro-dev-toolbar', ''], ['div', ' id="nuxt-devtools-container"'], ['devframes-dock-embedded', '']]) {
    const inside = await withPage(OVERLAY_BODY(tag, attrs), async (p) => [...await checkAxe(p, ctx), ...await checkKeyboard(p, ctx), ...await checkLabels(p, ctx), ...await checkContrastNonText(p, ctx)]);
    assert.deepEqual(inside.map((f) => f.rule), [], tag + attrs);
  }
  const outside = await withPage(OVERLAY_BODY('div'), async (p) => [...await checkAxe(p, ctx), ...await checkKeyboard(p, ctx), ...await checkLabels(p, ctx)]);
  assert.ok(has(outside, 'color-contrast'));
  assert.ok(has(outside, 'focus-offscreen'));
  assert.ok(has(outside, 'input-no-name'));
});

test('dev overlays: a focus stop inside one is not counted, and reflow, zoom and spacing do not measure it', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<body><button>A</button><nextjs-portal><button>P</button><div style="width:900px;overflow:hidden;height:10px">clipped clipped clipped clipped clipped clipped clipped clipped clipped</div></nextjs-portal><button>B</button></body>';
  await withPage(html, async (p) => {
    const stops = await tabWalk(p, 6);
    assert.deepEqual(stops.filter((s) => s.name).map((s) => s.name).slice(0, 2), ['A', 'B']);
    assert.ok(!stops.some((s) => s.name === 'P'));
    assert.deepEqual((await reflow(p, { width: 1280, height: 800 })).over, []);
    assert.deepEqual((await zoom200(p, { width: 1280, height: 800 })).clipped, []);
    assert.deepEqual((await textSpacing(p)).newlyClipped, []);
  });
});

test('look-alikes of the Nuxt overlay (another id, a class, a tag) are the app: they are not skipped', async (t) => {
  if (skip) return t.skip(skip);
  for (const attrs of [' id="nuxt-devtools-container-x"', ' class="nuxt-devtools-container"', ' id="devframes-dock-embedded"', ' id="nuxt-devtools-anchor"']) {
    const found = await withPage(OVERLAY_BODY('div', attrs), async (p) => [...await checkAxe(p, ctx), ...await checkKeyboard(p, ctx), ...await checkLabels(p, ctx)]);
    assert.ok(has(found, 'color-contrast') && has(found, 'focus-offscreen') && has(found, 'input-no-name'), attrs);
  }
  const tagged = await withPage(OVERLAY_BODY('nuxt-devtools-container'), async (p) => checkLabels(p, ctx)); // an id selector, not a tag
  assert.ok(has(tagged, 'input-no-name'));
});

test('rendered-html skips a light-DOM dev overlay, and still reads the same markup in the app', async (t) => {
  if (skip) return t.skip(skip);
  const page = (attrs) => `<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>x</h1></main><div${attrs}><h4>skipped levels</h4></div></body></html>`;
  const rules = async (attrs) => (await withPage(page(attrs), async (p) => runChecks(p, ctx, { only: ['rendered-html'] }))).findings.map((f) => f.rule);
  assert.deepEqual(await rules(' id="nuxt-devtools-container"'), []);
  assert.deepEqual(await rules(' id="nuxt-devtools-anchor"'), ['heading-level']); // only the container holds it
  assert.deepEqual(await rules(' id="nuxt-devtools-container-x"'), ['heading-level']);
  assert.deepEqual(await rules(' class="nuxt-devtools-container"'), ['heading-level']);
  const r = await withPage(page(' id="nuxt-devtools-container"'), (p) => runChecks(p, ctx, { only: ['rendered-html'] }));
  assert.match(r.html, /^<!DOCTYPE html>/);
  assert.doesNotMatch(r.html, /nuxt-devtools/);
});

test('a dev overlay holding an open dialog (in its shadow root or not) gives one warning for the checkpoint', async (t) => {
  if (skip) return t.skip(skip);
  const shadow = '<body><main><h1>x</h1></main><nextjs-portal></nextjs-portal><script>document.querySelector("nextjs-portal").attachShadow({ mode: "open" }).innerHTML = "<div role=dialog>Runtime Error</div>";</script></body>';
  const r = await withPage(shadow, (p) => runChecks(p, { ...ctx, checkpoint: 'home' }, { only: ['keyboard'] }));
  assert.deepEqual(r.warnings, ["warning: a dev overlay is open at home (nextjs-portal); an error may be showing, the scan may not be the app's real state"]);
  const light = await withPage('<body><main><h1>x</h1></main><div id="nuxt-devtools-container"><dialog open>d</dialog></div></body>', (p) => runChecks(p, { ...ctx, checkpoint: 'home' }, { only: ['keyboard'] }));
  assert.equal(light.warnings.length, 1);
  assert.match(light.warnings[0], /#nuxt-devtools-container/);
  const none = await withPage('<body><main><h1>x</h1></main><nextjs-portal><button>dev</button></nextjs-portal></body>', (p) => runChecks(p, ctx, { only: ['axe'] }));
  assert.deepEqual(none.warnings, []);
});

test('focus landing inside a dev overlay with no dialog (the Next.js dev indicator) gives no warning', async (t) => {
  if (skip) return t.skip(skip);
  const r = await withPage('<body><button>A</button><nextjs-portal><button>P</button></nextjs-portal><button>B</button></body>', (p) => runChecks(p, { ...ctx, checkpoint: 'cp' }, { only: ['keyboard'] }));
  assert.deepEqual(r.warnings, []);
});

test('reading the HTML without overlays does not run custom-element constructors and equals page.content() when there is no overlay', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>x</h1><input id="i" value="a"><textarea>t</textarea><template><p>in template</p></template><my-el></my-el></main><script>window.made = 0; customElements.define("my-el", class extends HTMLElement { constructor() { super(); window.made++; } });</script></body></html>';
  await withPage(html, async (p) => {
    await p.fill('#i', 'typed');
    const made = await p.evaluate(() => window.made);
    const got = await contentWithoutOverlays(p);
    assert.equal(await p.evaluate(() => window.made), made);
    assert.equal(got, await p.content());
    assert.match(got, /<template><p>in template<\/p><\/template>/);
  });
  await withPage('<body><main>m</main><nextjs-portal><p>dev</p></nextjs-portal></body>', async (p) => {
    assert.equal(await contentWithoutOverlays(p), (await p.content()).replace('<nextjs-portal><p>dev</p></nextjs-portal>', ''));
  });
});

test('reading the HTML without overlays keeps a <noscript> in <head> where it is, so it equals page.content()', async (t) => {
  if (skip) return t.skip(skip);
  const doc = (overlay) => `<!doctype html><html lang="en"><head><noscript><img src=x></noscript><title>t</title><meta charset="utf-8"></head><body><main><h1>x</h1></main>${overlay}</body></html>`;
  await withPage(doc(''), async (p) => {
    const got = await contentWithoutOverlays(p);
    assert.equal(got, await p.content());
    assert.match(got, /<head><noscript><img src="?x"?><\/noscript><title>t<\/title>/);
  });
  const overlay = '<nextjs-portal><p>dev</p></nextjs-portal>';
  await withPage(doc(overlay), async (p) => assert.equal(await contentWithoutOverlays(p), (await p.content()).replace(overlay, '')));
});

test('reading the HTML without overlays cuts every top-level overlay, identical ones too, and not the one nested in another', async (t) => {
  if (skip) return t.skip(skip);
  const ov = '<nextjs-portal><p>dev</p></nextjs-portal>';
  const body = `<body><main>m</main>${ov}<p>between</p>${ov}<div id="nuxt-devtools-container"><vite-error-overlay>e</vite-error-overlay></div></body>`;
  await withPage(body, async (p) => {
    const got = await contentWithoutOverlays(p);
    assert.doesNotMatch(got, /nextjs-portal|vite-error-overlay|nuxt-devtools/);
    assert.match(got, /<main>m<\/main><p>between<\/p><\/body>/);
  });
});

test('reading the page reports shadow hosts by document-order index and changes nothing in the live page', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<!doctype html><html lang="en"><head><title>t</title></head><body><nextjs-portal id="dev"></nextjs-portal><form><my-card id="plain"></my-card><my-host id="open"></my-host><my-field id="assoc"></my-field></form>'
    + '<script>customElements.define("my-field", class extends HTMLElement { static formAssociated = true; });'
    + 'document.querySelector("#open").attachShadow({mode:"open"}).innerHTML = "<input>"; document.querySelector("#dev").attachShadow({mode:"open"});'
    + 'window.mutations = 0; new MutationObserver((m) => { window.mutations += m.length; }).observe(document, { attributes: true, childList: true, subtree: true });</script></body></html>';
  await withPage(html, async (p) => {
    const before = await p.content();
    const { html: read, shadow } = await pageForHtmlCheck(p);
    assert.equal(read, before.replace('<nextjs-portal id="dev"></nextjs-portal>', ''));
    // html 0, head 1, title 2, body 3, (nextjs-portal skipped), form 4, my-card 5, my-host 6, my-field 7, script 8
    assert.deepEqual(shadow, { elements: 9, hosts: [{ index: 6, tag: 'my-host' }, { index: 7, tag: 'my-field' }] });
    assert.equal(await p.evaluate(() => window.mutations), 0);
    assert.equal(await p.content(), before);
  });
});

test('rendered-html: h32 counts a custom element that hosts a shadow root or is form-associated, not one that is merely hyphenated; indexes stay aligned past tbody, template, noscript, an overlay host and the saved HTML is the plain one', async (t) => {
  if (skip) return t.skip(skip);
  const field = 'customElements.define("my-field", class extends HTMLElement { static formAssociated = true; });';
  const h32 = (before, form, script = '') => withPage(`<!doctype html><html lang="en"><head><title>t</title></head><body>${before}<main><h1>x</h1>${form}</main><script>${field}${script}</script></body></html>`,
    async (p) => { const r = await runChecks(p, { ...ctx, checkpoint: 'cp' }, { only: ['rendered-html'] }); assert.equal(r.html, await p.content().then((c) => c.replace(/<nextjs-portal[^>]*><\/nextjs-portal>/g, ''))); return r.findings.filter((f) => f.rule === 'wcag/h32').map((f) => f.severity); });
  const open = 'document.querySelector("#c").attachShadow({mode:"open"}).innerHTML = "<input aria-label=x>";';
  assert.deepEqual(await h32('', '<form><my-card></my-card></form>'), []);
  assert.deepEqual(await h32('', '<form><my-card id="c"></my-card></form>', open), ['needs-human']);
  assert.deepEqual(await h32('', '<form><my-field></my-field></form>'), ['needs-human']);
  // an overlay's own shadow host is not counted and does not shift the later ones
  assert.deepEqual(await h32('<nextjs-portal id="o"></nextjs-portal>', '<form><my-card id="c"></my-card></form>', `document.querySelector("#o").attachShadow({mode:"open"}); ${open}`), ['needs-human']);
  assert.deepEqual(await h32('<nextjs-portal id="o"></nextjs-portal>', '<form><my-card id="c"></my-card></form>', 'document.querySelector("#o").attachShadow({mode:"open"});'), []);
  // the parser adds <tbody>; a <template> holds elements the DOM does not list; <noscript> holds text for the DOM and elements for html-validate
  assert.deepEqual(await h32('<table><tr><td>a</td></tr></table>', '<form><my-card id="c"></my-card></form>', open), ['needs-human']);
  assert.deepEqual(await h32('<template><div><b>t</b></div></template>', '<form><my-card id="c"></my-card></form>', open), ['needs-human']);
  assert.deepEqual(await h32('<noscript><p>a</p><img src=x></noscript>', '<form><my-card id="c"></my-card></form>', open), ['needs-human']);
  assert.deepEqual(await h32('<svg><title>t</title><g><title>u</title><circle r="1"/></g><desc>d</desc></svg><math><mi>x</mi></math>', '<form><my-card id="c"></my-card></form>', open), ['needs-human']);
  assert.deepEqual(await h32('<noscript><p>a</p></noscript><textarea><i></i></textarea><pre>\n<b>x</b></pre><svg><path d="M0"/></svg><select><option>a</option></select>', '<form><my-card></my-card></form>'), []);
});

test('rendered-html: an <iframe> or <noembed> whose fallback holds markup misaligns the shadow host indexes: the walk goes on, h32 falls back to any custom element, one warning', async (t) => {
  if (skip) return t.skip(skip);
  for (const fallback of ['<iframe srcdoc="x">hello <b>bold</b> <img src=x></iframe>', '<noembed><p>plain <i>text</i></p></noembed>']) {
    await withPage(`<!doctype html><html lang="en"><head><title>t</title></head><body>${fallback}<main><h1>x</h1><form><my-card></my-card></form></main></body></html>`, async (p) => {
      const r = await runChecks(p, { ...ctx, checkpoint: 'cp' }, { only: ['rendered-html'] });
      assert.deepEqual(r.findings.filter((f) => f.rule === 'wcag/h32').map((f) => f.severity), ['needs-human'], fallback);
      assert.equal(r.warnings.length, 1, fallback);
      assert.match(r.warnings[0], /^warning: .*cp/);
    });
  }
});

test('reading the HTML without overlays writes the doctype like page.content()', async (t) => {
  if (skip) return t.skip(skip);
  for (const doctype of ['<!DOCTYPE html SYSTEM "about:legacy-compat">', '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">', '']) {
    await withPage(`${doctype}<html><head><title>t</title></head><body>b</body></html>`, async (p) => {
      const got = await contentWithoutOverlays(p);
      assert.equal(got, await p.content(), doctype);
      if (doctype.includes('SYSTEM')) assert.match(got, /^<!DOCTYPE html SYSTEM "about:legacy-compat">/);
    });
  }
});

test('a devframes-dock-embedded with a shadow root is skipped by rendered-html, the own checks and the tab walk', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>x</h1></main><button>A</button><devframes-dock-embedded><h4>dock</h4></devframes-dock-embedded><script>document.querySelector("devframes-dock-embedded").attachShadow({ mode: "open" }).innerHTML = "<button>dock</button>";</script></body></html>';
  const r = await withPage(html, (p) => runChecks(p, { ...ctx, checkpoint: 'cp' }, { only: ['rendered-html', 'keyboard'] }));
  assert.deepEqual(r.findings.map((f) => f.rule), []);
  assert.doesNotMatch(r.html, /<devframes-dock-embedded/);
  assert.deepEqual(r.warnings, []); // no open dialog in it
});

test('motion: identical siblings running the same animation are one finding on `parent > tag`; another animation is its own finding; none for no animations', () => {
  const running = [
    { target: 'span.b', path: '#hero > span', name: 'slide', duration: 2000, iterations: 1 },
    { target: 'span.b', path: '#hero > span', name: 'slide', duration: 2000, iterations: 1 },
    { target: 'span.b', path: '#hero > span', name: 'transition opacity', duration: 300, iterations: 1 },
    { target: 'div#card', path: '#card', name: 'script', duration: 400, iterations: 1 },
  ];
  const fs = checkMotion(running, ctx);
  assert.deepEqual(fs.map((f) => [f.source, f.rule, f.severity, f.wcag, f.target]), [
    ['motion', 'still-moving', 'needs-human', ['2.2.2'], '#hero > span'],
    ['motion', 'still-moving', 'needs-human', ['2.2.2'], '#hero > span'],
    ['motion', 'still-moving', 'needs-human', ['2.2.2'], '#card'],
  ]);
  assert.equal(new Set(fs.map((f) => f.id)).size, 3, 'the animation name is part of the finding id');
  assert.equal(fs[0].message, 'Still moving after 5 s (slide, 2000 ms): if it starts by itself and runs past 5 s beside other content, it needs a pause, stop or hide control (2.2.2)');
  assert.match(fs[1].message, /^Still moving after 5 s \(transition opacity, 300 ms\)/);
  assert.deepEqual(checkMotion([], ctx), []);
});

test('motion: runChecks runs it from the `moving` option, and `only` (the gate) leaves it out', async (t) => {
  if (skip) return t.skip(skip);
  const moving = [{ target: 'span.b', path: '#hero > span', name: 'slide', duration: 2000, iterations: 1 }];
  const all = await withPage('<body><main><h1>x</h1></main></body>', (p) => runChecks(p, ctx, { only: ['motion'], moving }));
  assert.deepEqual([all.ran, all.findings.length], [['motion'], 1]);
  const gate = await withPage('<body><main><h1>x</h1></main></body>', (p) => runChecks(p, ctx, { only: GATE_CHECKS, moving }));
  assert.ok(!gate.ran.includes('motion') && !gate.findings.some((f) => f.rule === 'still-moving'));
});

test('runChecks: a check that crashes says which check failed, without the Playwright prefix, and keeps the cause', async (t) => {
  const boom = new Error('locator.count: Target closed');
  if (skip) return t.skip(skip);
  const moving = { map() { throw boom; }, filter() { throw boom; }, [Symbol.iterator]() { throw boom; }, get length() { throw boom; } };
  const e = await withPage('<main><h1>x</h1></main>', (p) => runChecks(p, { flow: 'f', checkpoint: 'c' }, { only: ['motion'], moving })).then(() => null, (x) => x);
  assert.ok(e, 'should throw');
  assert.equal(e.message, 'check motion: Target closed');
  assert.equal(e.cause, boom);
});

test('focus history: names when focus left the dialog, where it went and the step, last in the message', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
    o.onclick=()=>{d.hidden=false;x.focus()};
  </script></body>`;
  const run = (html2, leave) => withPage(html2, async (p) => {
    const o = p.getByRole('button', { name: 'Open' });
    await startFocusLog(p, DIALOG_SEL); await markFocusLog(p, 'step 2 click'); await o.click();
    await p.waitForTimeout(100); await markFocusLog(p, 'step 3 waitFor');
    if (leave) { await p.evaluate(() => document.activeElement.blur()); }
    await p.waitForTimeout(50);
    return checkDialog(p, ctx, { opener: o });
  });
  const f = has(await run(html, true), 'dialog-focus-not-inside');
  assert.match(f.message, /; focus was inside <button "Close"> from \+\d+ ms, moved to body at \+\d+ ms \(during step 3 waitFor\)\)$/);
  assert.ok(f.message.startsWith('Dialog is open but keyboard focus is outside it (checked: <div role=dialog #d "D">; focus on: body;'));
  assert.equal(has(await run(html, false), 'dialog-focus-not-inside'), undefined); // focus stays inside: nothing to say
  const never = has(await run(html.replace('x.focus()', ''), false), 'dialog-focus-not-inside');
  assert.match(never.message, /; no focus move into a dialog since step 2 click\)$/);
});

const focusHtml = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden>Panel <button id="x">Close</button></div><script>
  o.onclick=()=>{d.hidden=false;x.focus()};
</script></body>`;
const runLogged = (html, between, { wait = 0 } = {}) => withPage(html, async (p) => {
  const o = p.getByRole('button', { name: 'Open' });
  await startFocusLog(p, DIALOG_SEL); await markFocusLog(p, 'step 2 click');
  if (wait) await p.waitForTimeout(wait);
  await o.click();
  await p.waitForTimeout(100); await between(p);
  return checkDialog(p, ctx, { opener: o });
});

test('focus history: a focused element removed from the page (no focusout) is said so, never nothing', async (t) => {
  if (skip) return t.skip(skip);
  // This Chromium does fire focusout on a removal; the real case did not (an older one, or the app stopping it): a `window` capture listener registered before the recorder's models that (nothing registered later on `window` or below can see the event).
  const quiet = focusHtml.replace('<script>', "<script>window.addEventListener('focusout',(e)=>e.stopImmediatePropagation(),true);");
  const f = has(await runLogged(quiet, (p) => p.evaluate(() => document.getElementById('x').remove())), 'dialog-focus-not-inside');
  assert.match(f.message, /that element was removed \(no focusout\)\)$/);
});

test('focus history: times count from the click, not from when the log started', async (t) => {
  if (skip) return t.skip(skip);
  const f = has(await runLogged(focusHtml, (p) => p.evaluate(() => document.activeElement.blur()), { wait: 600 }), 'dialog-focus-not-inside');
  const from = Number(/from \+(\d+) ms/.exec(f.message)?.[1]);
  assert.ok(from < 400, `from ${from}`);
});

test('focus history: stops with the dialog check; a later check with no click in between reads none of it', async (t) => {
  if (skip) return t.skip(skip);
  const f = await withPage(focusHtml.replace('</script>', "document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true;o.focus()}});</script>"), async (p) => {
    const o = p.getByRole('button', { name: 'Open' });
    await startFocusLog(p, DIALOG_SEL); await o.click();
    await checkDialog(p, ctx, { opener: o }); // presses Esc and re-opens
    await p.evaluate(() => document.activeElement.blur());
    return has(await checkDialog(p, ctx, { opener: o }), 'dialog-focus-not-inside');
  });
  assert.ok(f);
  assert.ok(!/focus was inside|no focus move/.test(f.message), f.message);
});

test('focus history: a connected element that lost focus with no event is said so', () => {
  const log = { events: [], marks: [], since: 'step 4 click', lastIn: { target: '<button "Close">', t: 107, connected: true, focused: false } };
  assert.equal(focusHistory({ ...log, lastIn: { ...log.lastIn, focused: true } }), 'focus is still in <button "Close"> (another dialog), from +107 ms');
  assert.equal(focusHistory(log), 'focus was inside <button "Close"> from +107 ms; it left without a focus event');
  assert.equal(focusHistory({ ...log, lastIn: null }), 'no focus move into a dialog since step 4 click');
});

test('the helper sent to the page as source runs in a blank page', async (t) => {
  if (skip) return t.skip(skip);
  assert.equal(await withPage('<body><button id="b" aria-label="Go">x</button></body>', (p) => evaluateWithDescribe(p, (id, d) => d(document.getElementById(id)), 'b')), '<button #b "Go">');
});

const describeIn = (html, fn) => withPage(html, (p) => evaluateWithDescribe(p, fn, null));

test('describeEl: a shadow host, an iframe and nothing are named', async (t) => {
  if (skip) return t.skip(skip);
  assert.equal(await describeIn('<body><div id="h"></div></body>', (_, d) => { document.getElementById('h').attachShadow({ mode: 'open' }); return d(document.getElementById('h')); }), '<div #h [shadow host]>');
  assert.equal(await describeIn('<body><iframe id="f"></iframe></body>', (_, d) => d(document.getElementById('f'))), '<iframe #f [iframe]>');
  assert.equal(await describeIn('<body></body>', (_, d) => d(null)), 'nothing');
  assert.equal(await describeIn('<body><p>x</p></body>', (_, d) => d(document.body)), 'body');
});

test('dialog check: focus on a shadow host names what is inside it; focus on an iframe says so', async (t) => {
  if (skip) return t.skip(skip);
  const host = `<body><div id="h"></div><button id="o">Open</button><div role="dialog" aria-label="D">x</div><script>
    const r=h.attachShadow({mode:'open'});r.innerHTML='<button>Go</button>';
    o.onclick=()=>r.querySelector('button').focus();</script></body>`;
  const f = has(await runOpen(host), 'dialog-focus-not-inside');
  assert.match(f.message, /focus on: <div #h \[shadow host\]> \(inside it: <button "Go">\)/);
  const frame = `<body><iframe id="f"></iframe><button id="o">Open</button><div role="dialog" aria-label="D">x</div><script>o.onclick=()=>f.focus()</script></body>`;
  const g = has(await runOpen(frame), 'dialog-focus-not-inside');
  assert.match(g.message, /focus on: <iframe #f \[iframe\]>/);
});

test('dialog check: the dialog open again at the describing read is not called a focus move', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
    o.onclick=()=>{d.hidden=false;x.focus()};
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.hidden=true}});
  </script></body>`;
  const f = has(await runMoved(html, () => { document.getElementById('d').hidden = false; }), 'dialog-focus-not-returned');
  assert.equal(f.message, 'After Esc, focus did not return to the control that opened the dialog (dialog open again after the check)');
});

test('focus history: with two dialogs, focus in the other one is said to be there, not to have "left without an event"', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><div role="dialog" aria-label="A">a</div><div role="dialog" aria-label="B"><button id="b">Inner</button></div><button id="o">Open</button><script>o.onclick=()=>b.focus()</script></body>`;
  const f = has(await withPage(html, async (p) => {
    const o = p.getByRole('button', { name: 'Open' });
    await startFocusLog(p, DIALOG_SEL); await o.click();
    return checkDialog(p, ctx, { opener: o });
  }), 'dialog-focus-not-inside');
  assert.match(f.message, /focus is still in <button "Inner"> \(another dialog\)/);
  assert.doesNotMatch(f.message, /left without a focus event/);
});

test('focus history: a later focus move inside a dialog updates the element, so a removed one is reported removed', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">One</button><button id="y">Two</button></div><script>
    window.addEventListener('focusout',(e)=>e.stopImmediatePropagation(),true);
    o.onclick=()=>{d.hidden=false;x.focus();setTimeout(()=>y.focus(),50)};</script></body>`;
  const f = has(await runLogged(html, (p) => p.evaluate(() => document.getElementById('y').remove())), 'dialog-focus-not-inside');
  assert.match(f.message, /that element was removed \(no focusout\)/);
});

test('focus history: marks capped at 50 still say "since" the click step', async (t) => {
  if (skip) return t.skip(skip);
  const f = has(await withPage(focusHtml.replace('x.focus()', ''), async (p) => {
    const o = p.getByRole('button', { name: 'Open' });
    await startFocusLog(p, DIALOG_SEL); await markFocusLog(p, 'step 2 click'); await o.click();
    for (let i = 0; i < 60; i++) await markFocusLog(p, `step ${i + 3} wait`);
    return checkDialog(p, ctx, { opener: o });
  }), 'dialog-focus-not-inside');
  assert.match(f.message, /no focus move into a dialog since step 2 click\)$/);
});

test('focus history: a click, then a scan with no dialog check, then a dialog scan with no click reads no history', async (t) => {
  if (skip) return t.skip(skip);
  const html = '<body><div role="dialog" aria-label="D">x</div><button id="o">Open</button></body>';
  const f = has((await withPage(html, async (p) => {
    const o = p.getByRole('button', { name: 'Open' });
    await startFocusLog(p, DIALOG_SEL); await o.click();
    await runChecks(p, { flow: 'f', checkpoint: 'c' }, { only: ['keyboard'] });
    await p.evaluate(() => document.activeElement.blur());
    return runChecks(p, { flow: 'f', checkpoint: 'c' }, { dialog: true, only: ['dialog'] });
  })).findings, 'dialog-focus-not-inside');
  assert.ok(f);
  assert.doesNotMatch(f.message, /focus was inside|no focus move|since/);
});

test('focus history: a listener on the document that stops propagation does not hide the focus moves', async (t) => {
  if (skip) return t.skip(skip);
  const quiet = focusHtml.replace('<script>', "<script>document.addEventListener('focusout',(e)=>e.stopImmediatePropagation(),true);document.addEventListener('focusin',(e)=>e.stopImmediatePropagation(),true);");
  const f = has(await runLogged(quiet, (p) => p.evaluate(() => document.activeElement.blur())), 'dialog-focus-not-inside');
  assert.match(f.message, /moved to body at/);
});

test('focus history: a page that owns window.__a11yFocusLog neither stops the log nor breaks the finding', async (t) => {
  if (skip) return t.skip(skip);
  const owned = focusHtml.replace('<script>', '<script>window.__a11yFocusLog={taken:true};');
  const f = has(await runLogged(owned, (p) => p.evaluate(() => document.activeElement.blur())), 'dialog-focus-not-inside');
  assert.match(f.message, /moved to body at/);
});

const longName = 'An accessible name that is much longer than forty characters';
const bigDialog = (n, extra = '') => `<body>${Array.from({ length: n }, (_, i) => `<section id="a-rather-long-dialog-identifier-${i}" role="dialog" aria-modal="true" aria-label="${longName} ${i}"${i === 0 ? ' tabindex="-1"' : ''}>x</section>`).join('')}<button id="a-rather-long-button-identifier" aria-label="${longName}">Open</button>${extra}</body>`;

test('dialog check: checked + focus + count alone over 300 characters are shortened so "focus on" survives; "+N more" is printed even when no other fits', async (t) => {
  if (skip) return t.skip(skip);
  const open = 'o';
  const html = bigDialog(5, "<script>const b=document.querySelector('button');b.onclick=()=>b.focus()</script>");
  const f = has(await withPage(html, async (p) => { const b = p.locator('button'); await b.click(); return checkDialog(p, ctx, { opener: b }); }), 'dialog-focus-not-inside');
  assert.ok(f, open);
  const nohist = f.message.split('; focus was inside')[0].split('; no focus move')[0];
  assert.ok(nohist.length <= SUMMARY_MESSAGE_MAX, `message without history is ${nohist.length}`);
  assert.ok(focusKept(f.message), f.message);
  assert.match(f.message, /5 visible dialogs; others: \+4 more\)/);
});

test('dialog check: the unsettled lead with long descriptions still keeps "focus on" inside the limit', async (t) => {
  if (skip) return t.skip(skip);
  const html = bigDialog(1, "<script>const b=document.querySelector('button'),d=document.querySelector('[role=dialog]');let i=0;b.onclick=()=>setInterval(()=>(i++%2?b:d).focus(),200)</script>");
  const f = has(await withPage(html, async (p) => { const b = p.locator('button'); await b.click(); return checkDialog(p, ctx, { opener: b }); }), 'dialog-focus-unsettled');
  assert.ok(f);
  assert.ok(focusKept(f.message), f.message);
  assert.ok(f.message.split('; focus was inside')[0].split('; no focus move')[0].split('; focus is')[0].length <= SUMMARY_MESSAGE_MAX, f.message);
});

test('focus history: focus still in the checked dialog is "focus is in", only another dialog is "(another dialog)"', () => {
  const log = { events: [], marks: [], since: 'step 4 click', lastIn: { target: '<button "Close">', t: 107, connected: true, focused: true, inChecked: true } };
  assert.equal(focusHistory(log), 'focus is in <button "Close">, from +107 ms');
  assert.equal(focusHistory({ ...log, lastIn: { ...log.lastIn, inChecked: false } }), 'focus is still in <button "Close"> (another dialog), from +107 ms');
});

test('focus history: focus that alternates into the checked dialog never reads "another dialog"', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><div id="d" role="dialog" aria-label="D" tabindex="-1">x</div><button id="o">Open</button><script>o.onclick=()=>{let n=0;setInterval(()=>(n++%2?o:d).focus(),200)}</script></body>`;
  const f = has(await withPage(html, async (p) => { const o = p.locator('#o'); await startFocusLog(p, DIALOG_SEL); await o.click(); return checkDialog(p, ctx, { opener: o }); }), 'dialog-focus-unsettled');
  assert.ok(f);
  assert.doesNotMatch(f.message, /another dialog/);
});

test('focus history: focus on a shadow host inside another dialog is "still in" it, not "left without a focus event"', async (t) => {
  if (skip) return t.skip(skip);
  const html = `<body><div role="dialog" aria-label="A">a</div><div role="dialog" aria-label="B"><div id="h"></div></div><button id="o">Open</button><script>
    const r=h.attachShadow({mode:'open'});r.innerHTML='<button>Go</button>';o.onclick=()=>r.querySelector('button').focus();</script></body>`;
  const f = has(await withPage(html, async (p) => { const o = p.locator('#o'); await startFocusLog(p, DIALOG_SEL); await o.click(); return checkDialog(p, ctx, { opener: o }); }), 'dialog-focus-not-inside');
  assert.match(f.message, /focus is still in <div #h[^>]*> \(another dialog\)/);
  assert.doesNotMatch(f.message, /left without a focus event/);
});

// a page whose `evaluateHandle` is watched: how many handles were taken and disposed, or failing as a navigation does
const watched = (p, { fail = false } = {}) => {
  const seen = { taken: 0, disposed: 0 };
  const proxy = new Proxy(p, { get(tg, k) {
    if (k === 'evaluateHandle') return async (...a) => {
      if (fail) throw new Error('Execution context was destroyed');
      const h = await tg.evaluateHandle(...a); seen.taken++;
      const dispose = h.dispose.bind(h); h.dispose = async () => { seen.disposed++; return dispose(); };
      return h;
    };
    const v = tg[k]; return typeof v === 'function' ? v.bind(tg) : v;
  } });
  return { proxy, seen };
};
const outsideHtml = '<body><div role="dialog" aria-label="D">x</div><button id="o">Open</button><script>o.onclick=()=>o.focus()</script></body>';

test('dialog check: the checked-dialog handle is taken before Esc (never when the check ends before it), and disposed', async (t) => {
  if (skip) return t.skip(skip);
  const taken = await withPage(outsideHtml, async (p) => { const { proxy, seen } = watched(p); const o = p.locator('#o'); await o.click(); await checkDialog(proxy, ctx, { opener: o }); return seen; });
  assert.deepEqual(taken, { taken: 1, disposed: 1 });
  const inside = await withPage(dialogPage(true, true), async (p) => { const { proxy, seen } = watched(p); const o = p.getByRole('button', { name: 'Open' }); await o.click(); await checkDialog(proxy, ctx, { opener: o }); return seen; });
  assert.deepEqual(inside, { taken: 1, disposed: 1 }); // taken just before Esc, so a later history can tell the closed dialog from another
  const none = await withPage('<body><p>no dialog</p></body>', async (p) => { const { proxy, seen } = watched(p); await checkDialog(proxy, ctx, {}); return seen; });
  assert.equal(none.taken, 0);
});

test('dialog check: a navigation while the checked-dialog handle is taken does not replace the finding, the history is just empty', async (t) => {
  if (skip) return t.skip(skip);
  const f = has(await withPage(outsideHtml, async (p) => { const { proxy } = watched(p, { fail: true }); const o = p.locator('#o'); await startFocusLog(p, DIALOG_SEL); await o.click(); return checkDialog(proxy, ctx, { opener: o }); }), 'dialog-focus-not-inside');
  assert.ok(f);
  assert.doesNotMatch(f.message, /Execution context/);
});

test('focus history: focus left in the dialog that just closed is "focus is in", not "(another dialog)"', async (t) => {
  if (skip) return t.skip(skip);
  // Esc stops the element being a dialog (role removed) and moves focus nowhere: it stays on the button inside it
  const html = `<body><button id="o">Open</button><div id="d" role="dialog" aria-label="D" hidden><button id="x">Close</button></div><script>
    o.onclick=()=>{d.hidden=false;x.focus()};
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){d.removeAttribute('role')}});
  </script></body>`;
  const f = has(await withPage(html, async (p) => { const o = p.locator('#o'); await startFocusLog(p, DIALOG_SEL); await o.click(); return checkDialog(p, ctx, { opener: o }); }), 'dialog-focus-not-returned');
  assert.ok(f);
  assert.match(f.message, /focus is in <button "Close">, from \+\d+ ms\)$/);
  assert.doesNotMatch(f.message, /another dialog/);
});
