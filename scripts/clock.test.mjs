import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtempSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { instantIn, clockEnv, newContext, anchored, canonicalZone } from './clock.mjs';

const preload = fileURLToPath(new URL('./clock-preload.mjs', import.meta.url));

test('instantIn reads the local time in the zone, winter and summer', () => {
  assert.equal(instantIn('2026-12-02T10:00:00', 'Europe/Lisbon').toISOString(), '2026-12-02T10:00:00.000Z');
  assert.equal(instantIn('2026-07-02T10:00', 'Europe/Lisbon').toISOString(), '2026-07-02T09:00:00.000Z');
  assert.equal(instantIn('2026-12-02T10:00:00', 'America/New_York').toISOString(), '2026-12-02T15:00:00.000Z');
});

test('instantIn rejects a bad zone and a bad time', () => {
  assert.throws(() => instantIn('2026-12-02T10:00:00', 'Mars/Olympus'), /not a valid IANA time zone/);
  assert.throws(() => instantIn('2026-12-02T10:00:00', '+01:00'), /not a valid IANA time zone/);
  assert.throws(() => instantIn('2026-12-02 10:00', 'UTC'), /not a local date-time/);
  assert.throws(() => instantIn('2026-02-30T10:00:00', 'UTC'), /not a real date-time/);
  assert.throws(() => instantIn('2026-12-02T10:00:00Z', 'UTC'), /not a local date-time/);
});

test('canonicalZone fixes the case and rejects offsets', () => {
  assert.equal(canonicalZone('europe/lisbon'), 'Europe/Lisbon');
  assert.equal(canonicalZone('UTC'), 'UTC');
  assert.throws(() => canonicalZone('GMT+1'), /not a valid IANA time zone/);
  assert.equal(canonicalZone('Etc/UTC'), 'UTC');
  assert.equal(canonicalZone('Asia/Calcutta'), 'Asia/Calcutta');
  assert.equal(canonicalZone('US/Eastern'), 'America/New_York');
});

test('canonicalZone rejects a UTC offset by its own rule, whatever Intl does with it', () => {
  for (const z of ['+01:00', '-0300', '+1']) assert.throws(() => canonicalZone(z), /not a valid IANA time zone/, z);
  const realFormat = Intl.DateTimeFormat;
  Intl.DateTimeFormat = class extends realFormat { resolvedOptions() { return { ...super.resolvedOptions(), timeZone: '+01:00' }; } };
  try { assert.throws(() => canonicalZone('Europe/Lisbon'), /not a valid IANA time zone/); } finally { Intl.DateTimeFormat = realFormat; }
});

test('a local time that a DST change skips or repeats is an error, in Lisbon and New York', () => {
  assert.throws(() => instantIn('2026-03-29T01:30:00', 'Europe/Lisbon'), /2026-03-29T01:30:00 does not exist in Europe\/Lisbon \(DST change\); pick another time/);
  assert.throws(() => instantIn('2026-10-25T01:30:00', 'Europe/Lisbon'), /occurs twice in Europe\/Lisbon \(DST change\); pick another time/);
  assert.throws(() => instantIn('2026-03-08T02:30:00', 'America/New_York'), /does not exist in America\/New_York/);
  assert.throws(() => instantIn('2026-11-01T01:30:00', 'America/New_York'), /occurs twice in America\/New_York/);
  assert.equal(instantIn('2026-03-29T02:30:00', 'Europe/Lisbon').toISOString(), '2026-03-29T01:30:00.000Z'); // just after the gap
});

const clock = { time: '2026-07-02T10:00:00', timeZone: 'Europe/Lisbon', since: 1000 };

test('clockEnv pins TZ, the UTC instant, the anchor and the preload', () => {
  const env = clockEnv(clock, {});
  assert.equal(env.TZ, 'Europe/Lisbon');
  assert.equal(env.A11Y_CLOCK, '2026-07-02T09:00:00.000Z');
  assert.equal(env.A11Y_CLOCK_SINCE, '1000');
  assert.equal(env.NODE_OPTIONS, `--import ${pathToFileURL(preload).href}`);
  assert.equal(clockEnv({ ...clock, timeZone: 'europe/lisbon' }, {}).TZ, 'Europe/Lisbon');
});

test('clockEnv keeps an existing NODE_OPTIONS, and returns nothing without a clock', () => {
  assert.match(clockEnv(clock, { NODE_OPTIONS: '--max-old-space-size=512' }).NODE_OPTIONS, /^--max-old-space-size=512 --import file:/);
  assert.deepEqual(clockEnv(undefined), {});
});

test('clockEnv without clock.since is an error', () => {
  assert.throws(() => clockEnv({ time: '2026-07-02T10:00:00', timeZone: 'UTC' }, {}), /needs clock\.since/);
});

test('anchored adds the start time once and keeps an earlier one', () => {
  assert.equal(anchored({ time: 't', timeZone: 'z' }, 5).since, 5);
  assert.equal(anchored({ time: 't', timeZone: 'z', since: 3 }, 5).since, 3);
  assert.equal(anchored(undefined), undefined);
});

const run = (code, env) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, ...env }, encoding: 'utf8' });

test('a preload path with spaces works in a real child process', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'a11y "clock" ')), 'sub dir');
  mkdirSync(dir);
  const spaced = join(dir, 'clock-preload.mjs');
  copyFileSync(preload, spaced);
  copyFileSync(fileURLToPath(new URL('./clock-date.mjs', import.meta.url)), join(dir, 'clock-date.mjs')); // the preload imports its sibling
  const env = clockEnv({ time: '2001-01-01T10:00:00', timeZone: 'UTC', since: Date.now() }, {}, spaced);
  const r = run('console.log(new Date().getUTCFullYear())', env);
  assert.equal(r.stdout.trim(), '2001', r.stderr);
});

test('the preload pins Date, keeps it moving, and leaves Date a Date', () => {
  const code = `
    const p = Date.parse('2026-07-02T09:00:00.000Z');
    const a = Date.now(); const b = new Date().getTime();
    await new Promise((r) => setTimeout(r, 60));
    const c = Date.now();
    class X extends Date {}
    const x = new X();
    console.log(JSON.stringify({
      near: Math.abs(a - p) < 5000 && Math.abs(b - p) < 5000, moved: c - a >= 50 && c - a < 1000,
      zero: new Date(0).toISOString(), utc: Date.UTC(2020, 0, 2), parse: Date.parse('2020-01-02T00:00:00Z'),
      args: new Date(2020, 0, 2, 3).getHours(), inst: new Date() instanceof Date, proto: Object.getPrototypeOf(new Date()) === Date.prototype,
      ctor: new Date().constructor === Date, sub: x instanceof X && x instanceof Date && Math.abs(x.getTime() - p) < 5000,
      len: Date.length, name: Date.name, str: typeof Date(), hour: new Date().getHours(),
    }));`;
  const r = run(code, clockEnv({ ...clock, since: Date.now() }, {}));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { near: true, moved: true, zero: '1970-01-01T00:00:00.000Z', utc: 1577923200000, parse: 1577923200000, args: 3, inst: true, proto: true, ctor: true, sub: true, len: 7, name: 'Date', str: 'string', hour: 10 });
});

test('the offset is measured from the shared anchor, so a later process does not jump back', () => {
  const env = clockEnv({ time: '2026-07-02T10:00:00', timeZone: 'UTC', since: Date.now() - 60000 }, {});
  const r = run('console.log(Date.now() - Date.parse("2026-07-02T10:00:00Z"))', env);
  const delta = Number(r.stdout);
  assert.ok(delta >= 60000 && delta < 65000, `${delta} ${r.stderr}`);
});

test('an invalid A11Y_CLOCK changes nothing', () => {
  const r = run('console.log(Math.abs(Date.now() - Number(process.env.REAL)) < 5000, new Date().constructor === Date)', { A11Y_CLOCK: 'not a date', REAL: String(Date.now()), NODE_OPTIONS: `--import ${pathToFileURL(preload).href}` });
  assert.equal(r.stdout.trim(), 'true true', r.stderr);
});

test('a worker_threads Worker in a preloaded process sees the pinned time', () => {
  const code = `import { Worker, isMainThread } from 'node:worker_threads';
    if (isMainThread) new Worker(new URL('data:text/javascript,console.log(new Date().getUTCFullYear())'));`;
  const r = run(code, clockEnv({ time: '2001-01-01T10:00:00', timeZone: 'UTC', since: Date.now() }, {}));
  assert.equal(r.stdout.trim(), '2001', r.stderr);
});

test('newContext pins the zone and shifts Date in the page, carried forward from the anchor, and leaves timers, rAF and performance.now real', async (t) => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { return t.skip(`headless Chromium not available: ${e.message.split('\n')[0]}`); }
  try {
    const c = { ...clock, since: Date.now() - 60000 };
    const context = await newContext(browser, { viewport: { width: 320, height: 800 } }, c);
    const page = await context.newPage();
    await page.goto('about:blank');
    const r = await page.evaluate(async () => {
      const d0 = Date.now();
      await new Promise((res) => setTimeout(res, 300));
      return { d0, d1: Date.now(), ctor: new Date().constructor === Date, iso: new Date(d0).toISOString(), origin: performance.timeOrigin, now: performance.now(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
    });
    const moved = r.d0 - Date.parse('2026-07-02T09:00:00.000Z');
    assert.ok(moved >= 60000 && moved < 65000, `Date starts at the pinned time plus the time since the anchor: ${moved}`);
    assert.ok(r.d1 - r.d0 >= 290 && r.d1 - r.d0 < 400, `Date keeps moving: ${r.d1 - r.d0}`);
    assert.ok(r.ctor, 'Date is still Date');
    assert.equal(r.tz, 'Europe/Lisbon');
    assert.ok(Math.abs(r.origin - Date.now()) < 60000, `performance.timeOrigin is the real time, so timelines and animations are not shifted: ${r.origin}`);
    assert.ok(r.now < 30000, 'performance.now is not faked');
  } finally { await browser.close(); }
});

test('newContext with no clock changes nothing', async () => {
  let seen;
  const browser = { newContext: async (o) => { seen = o; return {}; } };
  await newContext(browser, { viewport: { width: 1 } }, undefined);
  assert.deepEqual(seen, { viewport: { width: 1 } });
});
