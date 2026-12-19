import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCards, manualChecksCard, main, keyOf, PLACEHOLDER, SEPARATOR, END } from './cards.mjs';

let n = 0;
const f = (o) => ({ id: `id${n++}`, flow: 'home', checkpoint: 'start', width: 1280, source: 'axe', rule: 'label', wcag: ['4.1.2'], severity: 'required', impact: null, target: '.a', message: 'Form elements must have labels', evidence: 'browser', url: null, ...o });

test('same rule + same normalised target in two flows is one card listing both flows; volatile targets collapse', () => {
  const cards = buildCards([f({ flow: 'home', target: 'li:nth-child(2) > a' }), f({ flow: 'cart', target: 'li:nth-child(5) > a', width: 390 })]);
  assert.equal(cards.length, 1);
  assert.match(cards[0].body, /Flows: cart, home/);
  assert.match(cards[0].body, /Widths: 390, 1280 px/);
  assert.match(cards[0].body, /Targets: `li > a`$/m);
  assert.match(cards[0].title, /^Accessibility: Form elements must have labels in li > a \(WCAG 4\.1\.2\)$/);
});

test('lint findings group by source file, whatever the line', () => {
  const lint = (target) => f({ source: 'lint', flow: 'static', rule: 'jsx-a11y/alt-text', target });
  const cards = buildCards([lint('src/A.tsx:3:5'), lint('src/A.tsx:40:1'), lint('src/B.tsx:1:1')]);
  assert.equal(cards.length, 2);
  assert.match(cards[0].title, /in src\/A\.tsx/);
  assert.match(cards[0].body, /`src\/A\.tsx:3:5`, `src\/A\.tsx:40:1`/);
});

test('required before recommended; count desc then rule inside; optional and needs-human get no card', () => {
  const cards = buildCards([
    f({ rule: 'z', target: '.z', severity: 'recommended' }), f({ rule: 'z', target: '.z', severity: 'recommended' }),
    f({ rule: 'b', target: '.b' }), f({ rule: 'a', target: '.a' }), f({ rule: 'c', target: '.c' }), f({ rule: 'c', target: '.c', checkpoint: 'x' }),
    f({ severity: 'optional' }), f({ severity: 'needs-human' }),
  ]);
  assert.deepEqual(cards.map((c) => c.key.split('/')[0]), ['c', 'a', 'b', 'z']);
});

test('keys are stable across runs and written in the body', () => {
  const a = buildCards([f({ target: '.x:nth-child(1)' })]);
  const b = buildCards([f({ target: '.x:nth-child(9)', flow: 'other' })]);
  assert.equal(a[0].key, b[0].key);
  assert.equal(a[0].key, keyOf('label', '.x'));
  assert.match(a[0].key, /^label\/[0-9a-f]{10}$/);
  assert.match(a[0].body, new RegExp(`^a11y-key: ${a[0].key}$`, 'm'));
});

test('more than five targets: five shown, then +N more', () => {
  const lint = (i) => f({ source: 'lint', rule: 'r', target: `src/A.tsx:${i}:1` });
  const one = buildCards([1, 2, 3, 4, 5, 6, 7].map(lint));
  assert.equal(one.length, 1);
  assert.match(one[0].body, /\+2 more/);
});

test('the draft keeps the agent placeholders and fills everything else', () => {
  const [c] = buildCards([f()], { commit: 'abc123', date: '2026-12-01' });
  assert.equal([...c.body.matchAll(/\{\{AGENT:/g)].length, 3);
  assert.ok(c.body.includes(PLACEHOLDER));
  assert.doesNotMatch(c.body.replaceAll(/\{\{AGENT:[^}]*\}\}/g, ''), /\{\{/);
  assert.match(c.body, /Label: accessibility/);
  assert.match(c.body, /Kit:\*\* abc123 · run of 2026-12-01/);
  assert.doesNotMatch(c.body, /^Filled by/m);
});

test('manual checks: one optional draft with counts and the summary files; none without needs-human', () => {
  const m = manualChecksCard([f({ severity: 'needs-human', rule: 'color-contrast', measured: { reason: 'bgImage' } }), f({ severity: 'needs-human', rule: 'color-contrast', measured: { reason: 'bgImage' } })], ['home/summary.md']);
  assert.match(m.body, /`color-contrast` \(text on a background image\): 2 findings/);
  assert.match(m.body, /home\/summary\.md/);
  assert.equal(manualChecksCard([f()], []), null);
});

const run = (flows) => {
  const raw = mkdtempSync(join(tmpdir(), 'a11y-cards-'));
  const dir = join(raw, '2026-12-01');
  for (const [name, findings] of Object.entries(flows)) { mkdirSync(join(dir, name), { recursive: true }); writeFileSync(join(dir, name, 'findings.json'), JSON.stringify(findings)); }
  mkdirSync(dir, { recursive: true });
  return dir;
};
const sink = () => ({ out: '', write(s) { this.out += s; } });
const cli = async (args) => { const stdout = sink(), stderr = sink(); const code = await main(args, { stdout, stderr }); return { code, out: stdout.out, err: stderr.out }; };

test('cli: drafts split on the separator, a footer follows the end marker, --flow filters', async () => {
  const dir = run({ home: [f()], cart: [f({ flow: 'cart', rule: 'other', target: '.o' }), f({ severity: 'optional' })] });
  const r = await cli(['--dir', dir]);
  assert.equal(r.code, 0);
  const [cards, footer] = r.out.split(`${END}\n`);
  assert.equal(cards.split(SEPARATOR).filter(Boolean).length, 2);
  assert.match(footer, /2 cards; 1 optional finding not carded\./);
  assert.match((await cli(['--dir', dir, '--flow', 'home'])).out, /1 card;/);
  assert.equal(JSON.parse((await cli(['--dir', dir, '--json'])).out).cards.length, 2);
});

test('cli: an empty run says so and exits 0; a missing folder exits 2', async () => {
  const r = await cli(['--dir', run({ home: [f({ severity: 'optional' })] })]);
  assert.deepEqual([r.code, r.out], [0, 'No required or recommended findings: no cards.\n']);
  const missing = await cli(['--dir', join(tmpdir(), 'a11y-cards-nope')]);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /does not exist/);
});
