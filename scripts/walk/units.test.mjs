import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from '../findings.mjs';
import { locatorSpec, describeStep, runStep } from './steps.mjs';
import { severityFromAxe, wcagFromTags, visualOrderJumps } from './checks.mjs';
import { summarize, dedupe, countBySeverity, missingEnv } from './run.mjs';
import { stableAxeTarget, stableSelector, planChecks } from './checks.mjs';
import { severityFor, SEVERITY, SOURCE } from '../findings.mjs';

test('fingerprint is stable and sensitive to every part', () => {
  const a = { flow: 'f', checkpoint: 'c', rule: 'r', target: 't' };
  assert.equal(fingerprint(a), fingerprint({ ...a }));
  assert.match(fingerprint(a), /^[0-9a-f]{40}$/);
  for (const k of Object.keys(a)) assert.notEqual(fingerprint(a), fingerprint({ ...a, [k]: 'x' }));
});

test('locatorSpec maps config targets to Playwright locators', () => {
  assert.deepEqual(locatorSpec({ role: 'button', name: 'Save' }), { method: 'getByRole', args: ['button', { name: 'Save' }] });
  assert.deepEqual(locatorSpec({ role: 'heading', level: 1 }), { method: 'getByRole', args: ['heading', { level: 1 }] });
  assert.deepEqual(locatorSpec({ role: 'main' }), { method: 'getByRole', args: ['main'] });
  assert.deepEqual(locatorSpec({ label: 'Email' }), { method: 'getByLabel', args: ['Email'] });
  assert.deepEqual(locatorSpec({ text: 'Hi' }), { method: 'getByText', args: ['Hi'] });
  assert.deepEqual(locatorSpec({ testId: 'x' }), { method: 'getByTestId', args: ['x'] });
  assert.deepEqual(locatorSpec({ css: '.a' }), { method: 'locator', args: ['.a'] });
  assert.throws(() => locatorSpec({}), /needs one of/);
  assert.throws(() => locatorSpec(null));
});

test('describeStep names the action and never shows a secret', () => {
  assert.equal(describeStep({ goto: '/login' }).action, 'goto');
  assert.equal(describeStep({ scan: 'home', dialog: true }).action, 'scan');
  const d = describeStep({ fill: { label: 'Password' }, valueEnv: 'A11Y_PASSWORD' });
  assert.match(d.text, /\$A11Y_PASSWORD/);
  assert.throws(() => describeStep({ nope: 1 }), /Unknown step/);
});

test('fill with a missing env var names the variable, not a value', async () => {
  const page = { getByLabel: () => ({ fill: async () => { throw new Error('should not fill'); } }) };
  await assert.rejects(runStep(page, { fill: { label: 'P' }, valueEnv: 'A11Y_MISSING' }, { env: {} }), /A11Y_MISSING is not set/);
  let filled;
  const page2 = { getByLabel: () => ({ fill: async (v) => { filled = v; } }) };
  await assert.rejects(runStep(page, { fill: { label: 'P' }, valueEnv: 'A11Y_EMPTY' }, { env: { A11Y_EMPTY: '' } }), /A11Y_EMPTY is not set/);
  await runStep(page2, { fill: { label: 'P' }, valueEnv: 'S' }, { env: { S: 'secret' } });
  assert.equal(filled, 'secret');
});

test('severity follows the target', () => {
  const t21 = { wcag: '2.1', level: 'AA' };
  assert.equal(severityFromAxe({ tags: ['wcag22aa', 'wcag258'] }, { target: t21 }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag21aa', 'wcag1410'] }, { target: t21 }), 'required');
  assert.equal(severityFromAxe({ tags: ['wcag21aa', 'wcag1410'] }, { target: { wcag: '2.0', level: 'AA' } }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag2aa', 'wcag143'] }, { target: { wcag: '2.2', level: 'A' } }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag2a', 'wcag111'] }, { target: { wcag: '2.2', level: 'A' } }), 'required');
  assert.equal(severityFromAxe({ tags: ['wcag22aa', 'wcag258'] }, { target: { wcag: '2.2', level: 'AA' } }), 'required');
  assert.equal(severityFromAxe({ tags: ['wcag22aa', 'wcag258'] }), 'required'); // default 2.2 AA
});

test('severity from axe tags and result kind', () => {
  assert.equal(severityFromAxe({ tags: ['wcag2aa', 'wcag143'] }), 'required');
  assert.equal(severityFromAxe({ tags: ['wcag22aa', 'wcag258'] }), 'required');
  assert.equal(severityFromAxe({ tags: ['best-practice'] }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag2aaa'] }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag2aa', 'wcag143'] }, { incomplete: true }), 'needs-human');
  assert.deepEqual(wcagFromTags(['wcag2aa', 'wcag143', 'wcag1410', 'wcag2411', 'cat.color']), ['1.4.3', '1.4.10', '2.4.11']);
});

test('visualOrderJumps flags stops that go back up the page', () => {
  const s = (top) => ({ el: 'a', top });
  assert.equal(visualOrderJumps([s(10), s(100), s(200)]).length, 0);
  assert.equal(visualOrderJumps([s(10), s(300), s(100)]).length, 1);
  assert.equal(visualOrderJumps([s(100), s(80)]).length, 0); // within tolerance
});

test('summary counts by severity, lists top items and what was not checked', () => {
  const fs = [
    { id: '1', severity: 'optional', rule: 'a', checkpoint: 'c', width: 320, message: 'm', target: 't', wcag: [] },
    { id: '2', severity: 'required', rule: 'b', checkpoint: 'c', width: 320, message: 'm', target: 't', wcag: ['1.4.3'] },
  ];
  assert.deepEqual(countBySeverity(fs), { required: 1, recommended: 0, optional: 1, 'needs-human': 0 });
  const md = summarize(fs, { flow: 'f', date: '2026-01-01', widths: [320], checkpoints: ['c'], skipped: ['zoom'], evidence: 'mock-data' });
  assert.match(md, /- required: 1/);
  assert.ok(md.indexOf('**required**') < md.indexOf('**optional**'));
  assert.match(md, /NOT checked/);
  assert.match(md, /recheck on real data/);
  assert.equal(dedupe([fs[0], { ...fs[0], width: 1280 }]).length, 1);
});

test('summary names the checks run, the checks not run, and the final URL of each page', () => {
  const md = summarize([], {
    flow: 'f', date: '2026-01-01', widths: [320], checkpoints: ['home'],
    ran: ['axe', 'rendered-html'],
    scanned: [{ checkpoint: 'home', url: 'https://x.test/login', from: 'https://x.test/' }, { checkpoint: 'about', url: 'https://x.test/about' }],
  });
  assert.match(md, /^Checks run: axe, rendered-html$/m);
  assert.match(md, /^Not run: dialog, structure, keyboard, labels, contrast, reflow, zoom, spacing$/m);
  assert.match(md, /^Scanned: "home" https:\/\/x.test\/login \(redirected from https:\/\/x.test\/\)$/m);
  assert.match(md, /^Scanned: "about" https:\/\/x.test\/about$/m);
});

test('locator nth is optional and applied; no .first() hides ambiguity', async () => {
  assert.deepEqual(locatorSpec({ role: 'button', name: 'Save', nth: 1 }), { method: 'getByRole', args: ['button', { name: 'Save' }], nth: 1 });
  assert.throws(() => locatorSpec({ text: 'x', nth: -1 }), /nth/);
  const calls = [];
  const loc = { click: async () => calls.push('click'), nth: (n) => ({ click: async () => calls.push(`nth${n}`) }) };
  const page = { getByText: () => loc };
  await runStep(page, { click: { text: 'x' } });
  await runStep(page, { click: { text: 'x', nth: 2 } });
  assert.deepEqual(calls, ['click', 'nth2']);
});

test('severityFor follows the target', () => {
  assert.equal(severityFor(['1.4.3']), SEVERITY.REQUIRED);
  assert.equal(severityFor(['2.4.11']), SEVERITY.REQUIRED);
  assert.equal(severityFor(['2.4.11'], { wcag: '2.1', level: 'AA' }), SEVERITY.RECOMMENDED);
  assert.equal(severityFor(['1.4.11'], { wcag: '2.0', level: 'AA' }), SEVERITY.RECOMMENDED);
  assert.equal(severityFor(['1.4.3'], { wcag: '2.2', level: 'A' }), SEVERITY.RECOMMENDED);
  assert.equal(severityFor(['2.4.3'], { wcag: '2.0', level: 'A' }), SEVERITY.REQUIRED);
  assert.equal(severityFor(['1.4.6']), SEVERITY.RECOMMENDED);
  assert.equal(severityFor([]), SEVERITY.RECOMMENDED);
  assert.ok(Object.isFrozen(SEVERITY) && Object.isFrozen(SOURCE) && SOURCE.RENDERED_HTML === 'rendered-html' && SOURCE.MANUAL === 'manual' && !('ARIA_SNAPSHOT' in SOURCE));
});

test('axe ids survive class-hash, nth-child and markup churn', () => {
  const node = (target, html) => ({ target: [target], html });
  // hashed classes and nth-child positions are dropped from the fallback selector
  assert.equal(stableSelector('div.css-1x2y3z > ul:nth-child(3) > li.item'), 'div > ul > li.item');
  assert.equal(stableAxeTarget(node('.sc-bdnylx.kJxZpA > span', '<span class="x">')), 'span');
  assert.equal(stableAxeTarget(node('.css-abc12 .card', '<div>')), '.card');
  // the same button after a re-styling and a reorder keeps its target
  assert.equal(stableAxeTarget(node('.css-aaa11 > button:nth-child(2)', '<button class="css-aaa11">Save</button>')), 'button "Save"');
  assert.equal(stableAxeTarget(node('.css-zzz99 > button:nth-child(5)', '<button class="css-zzz99">Save</button>')), 'button "Save"');
  // preference order
  assert.equal(stableAxeTarget(node('x', '<input data-testid="email" id="a">')), 'input[data-testid=email]');
  assert.equal(stableAxeTarget(node('x', '<input id="email">')), 'input#email');
  assert.equal(stableAxeTarget(node('x', '<input id=":r1:" name="email">')), 'input[name=email]');
  assert.equal(stableAxeTarget(node('x', '<div role="img" aria-label="Logo">')), 'img "Logo"');
});

test('missingEnv names the variables that are not set, never their values', () => {
  const flows = [{ steps: [{ fill: { label: 'x' }, valueEnv: 'T' }, { fill: { label: 'y' }, valueEnv: 'P' }] }];
  assert.deepEqual(missingEnv(flows, { T: 'secret' }), ['P']);
  assert.deepEqual(missingEnv(flows, { P: '2', T: '3' }), []);
  assert.deepEqual(missingEnv(flows, { P: '', T: '3' }), ['P']); // an empty secret counts as unset
});

test('check plan: reflow at 320 or the narrowest up to 400; zoom at the widest from 1280', () => {
  assert.deepEqual(planChecks([320, 390, 1280]), { reflowAt: 320, zoomAt: 1280 });
  assert.deepEqual(planChecks([390, 1440]), { reflowAt: 390, zoomAt: 1440 });
  assert.deepEqual(planChecks([768, 1024]), { reflowAt: null, zoomAt: null });
});

test('exact: true is passed to Playwright for role name, label and text', () => {
  assert.deepEqual(locatorSpec({ label: 'Password', exact: true }), { method: 'getByLabel', args: ['Password', { exact: true }] });
  assert.deepEqual(locatorSpec({ text: 'Hi', exact: true }), { method: 'getByText', args: ['Hi', { exact: true }] });
  assert.deepEqual(locatorSpec({ role: 'button', name: 'Save', exact: true }), { method: 'getByRole', args: ['button', { name: 'Save', exact: true }] });
  assert.deepEqual(locatorSpec({ label: 'Password', exact: true, nth: 1 }), { method: 'getByLabel', args: ['Password', { exact: true }], nth: 1 });
  assert.deepEqual(locatorSpec({ label: 'Password', exact: false }), { method: 'getByLabel', args: ['Password'] });
  assert.throws(() => locatorSpec({ label: 'P', exact: 'yes' }), /exact must be true or false/);
});

test('dedupe keeps one entry per id but lists every width; the summary shows them', () => {
  const base = { id: 'x', flow: 'f', checkpoint: 'c', width: 320, source: 'axe', rule: 'r', wcag: [], severity: 'required', target: 't', message: 'm' };
  const out = dedupe([base, { ...base, width: 1280 }, { ...base, id: 'y', width: 1280 }]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].widths, [320, 1280]);
  assert.deepEqual(out[1].widths, [1280]);
  const md = summarize(out, { flow: 'f', date: '2026-01-01', widths: [320, 1280], checkpoints: ['c'] });
  assert.match(md, /at "c" \(320, 1280px\)/);
  assert.match(md, /at "c" \(1280px\)/);
});

// A cold dev server can refuse connections or answer 504 for a moment while it re-optimizes dependencies.
const refused = () => new Error('page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3002/');
const fakeGoto = (outcomes) => {
  const calls = [];
  return { calls, goto: async (url) => { calls.push(url); const o = outcomes[Math.min(calls.length - 1, outcomes.length - 1)]; if (o instanceof Error) throw o; return { status: () => o }; } };
};
const noWait = async () => assert.fail('waited');

test('goto retries a refused connection after waiting for the checked baseUrl, and logs a warning', async () => {
  const page = fakeGoto([refused(), 200]);
  const waited = [], logs = [];
  await runStep(page, { goto: '/a' }, { baseUrl: 'http://localhost:3002/app', log: (m) => logs.push(m), waitForServer: async (u, o) => waited.push([u, o?.anyStatus]) });
  assert.equal(page.calls.length, 2);
  assert.deepEqual(waited, [['http://localhost:3002/app', undefined]]);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /warning.*ERR_CONNECTION_REFUSED.*retry 1 of 3/i);
});

test('goto without a baseUrl waits for the URL origin to give any HTTP answer', async () => {
  const page = fakeGoto([refused(), 200]);
  const waited = [];
  await runStep(page, { goto: 'http://localhost:3002/a/b' }, { waitForServer: async (u, o) => waited.push([u, o?.anyStatus]) });
  assert.deepEqual(waited, [['http://localhost:3002', true]]);
});

test('goto retries a 504 from the dev server', async () => {
  const page = fakeGoto([504, 200]);
  await runStep(page, { goto: 'http://localhost:3002/a' }, { waitForServer: async () => {} });
  assert.equal(page.calls.length, 2);
});

test('goto fails with the original error after the retries run out', async () => {
  const page = fakeGoto([refused()]);
  await assert.rejects(runStep(page, { goto: '/a' }, { baseUrl: 'http://localhost:3002', waitForServer: async () => {} }), /ERR_CONNECTION_REFUSED/);
  assert.equal(page.calls.length, 4);
});

test('goto returns the last 504 response when every attempt gets one', async () => {
  const page = fakeGoto([504]);
  await runStep(page, { goto: 'http://localhost:3002/a' }, { waitForServer: async () => {} });
  assert.equal(page.calls.length, 4);
});

test('goto does not retry a 4xx/5xx from the app, an expected 504, or an error that is not a connection loss', async () => {
  for (const status of [404, 500]) {
    const page = fakeGoto([status]);
    await runStep(page, { goto: 'http://localhost:3002/a' }, { waitForServer: noWait });
    assert.equal(page.calls.length, 1);
  }
  const expected = fakeGoto([504]);
  await runStep(expected, { goto: 'http://localhost:3002/a', expectStatus: 504 }, { waitForServer: noWait });
  assert.equal(expected.calls.length, 1);
  for (const msg of ['page.goto: Timeout 30000ms exceeded', 'page.goto: net::ERR_ABORTED at http://localhost:3002/a']) {
    const page = fakeGoto([new Error(msg)]);
    await assert.rejects(runStep(page, { goto: 'http://localhost:3002/a' }, { waitForServer: noWait }), new RegExp(msg.slice(10, 20)));
    assert.equal(page.calls.length, 1);
  }
});

test('when the server does not come back, the error names the original failure and the poller message', async () => {
  const page = fakeGoto([refused()]);
  await assert.rejects(
    runStep(page, { goto: '/a' }, { baseUrl: 'http://localhost:3002', waitForServer: async () => { throw new Error('no answer at http://localhost:3002 after 30 s'); } }),
    /ERR_CONNECTION_REFUSED at http:\/\/localhost:3002\/; server did not come back: no answer at/,
  );
  assert.equal(page.calls.length, 1);
});
