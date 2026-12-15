import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { instantIn, clockEnv, newContext } from './clock.mjs';

const preload = fileURLToPath(new URL('./clock-preload.mjs', import.meta.url));

test('instantIn reads the local time in the zone, winter and summer', () => {
  assert.equal(instantIn('2026-12-02T10:00:00', 'Europe/Lisbon').toISOString(), '2026-12-02T10:00:00.000Z');
  assert.equal(instantIn('2026-07-02T10:00', 'Europe/Lisbon').toISOString(), '2026-07-02T09:00:00.000Z');
  assert.equal(instantIn('2026-12-02T10:00:00', 'America/New_York').toISOString(), '2026-12-02T15:00:00.000Z');
});

test('instantIn rejects a bad zone and a bad time', () => {
  assert.throws(() => instantIn('2026-12-02T10:00:00', 'Mars/Olympus'), /not a valid IANA time zone/);
  assert.throws(() => instantIn('2026-12-02 10:00', 'UTC'), /not a local date-time/);
  assert.throws(() => instantIn('2026-02-30T10:00:00', 'UTC'), /not a real date-time/);
  assert.throws(() => instantIn('2026-12-02T10:00:00Z', 'UTC'), /not a local date-time/);
});

const clock = { time: '2026-07-02T10:00:00', timeZone: 'Europe/Lisbon' };

test('clockEnv pins TZ, the UTC instant and the preload', () => {
  const env = clockEnv(clock, {});
  assert.equal(env.TZ, 'Europe/Lisbon');
  assert.equal(env.A11Y_CLOCK, '2026-07-02T09:00:00.000Z');
  assert.equal(env.NODE_OPTIONS, `--import "${preload}"`);
});

test('clockEnv keeps an existing NODE_OPTIONS, and returns nothing without a clock', () => {
  assert.match(clockEnv(clock, { NODE_OPTIONS: '--max-old-space-size=512' }).NODE_OPTIONS, /^--max-old-space-size=512 --import "/);
  assert.deepEqual(clockEnv(undefined), {});
});

test('the quoted preload path survives a path with spaces', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'a11y clock ')), 'sub dir');
  mkdirSync(dir);
  copyFileSync(preload, join(dir, 'clock-preload.mjs'));
  const env = { ...process.env, A11Y_CLOCK: '2001-01-01T00:00:00.000Z', NODE_OPTIONS: `--import "${join(dir, 'clock-preload.mjs')}"` };
  const r = spawnSync(process.execPath, ['-e', 'console.log(new Date().getUTCFullYear())'], { env, encoding: 'utf8' });
  assert.equal(r.stdout.trim(), '2001', r.stderr);
});

test('the preload pins Date, keeps it moving, and leaves Date a Date', () => {
  const code = `
    const p = Date.parse('2026-07-02T09:00:00.000Z');
    const a = Date.now(); const b = new Date().getTime();
    await new Promise((r) => setTimeout(r, 60));
    const c = Date.now();
    console.log(JSON.stringify({
      near: Math.abs(a - p) < 5000 && Math.abs(b - p) < 5000, moved: c - a >= 50 && c - a < 1000,
      zero: new Date(0).toISOString(), utc: Date.UTC(2020, 0, 2), parse: Date.parse('2020-01-02T00:00:00Z'),
      args: new Date(2020, 0, 2, 3).getHours(), inst: new Date() instanceof Date, proto: Object.getPrototypeOf(new Date()) === Date.prototype,
      str: typeof Date(), hour: new Date().getHours(),
    }));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, ...clockEnv(clock, {}) }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { near: true, moved: true, zero: '1970-01-01T00:00:00.000Z', utc: 1577923200000, parse: 1577923200000, args: 3, inst: true, proto: true, str: 'string', hour: 10 });
});

test('newContext pins the zone and installs the clock in each context it opens', async () => {
  const calls = [];
  const browser = { newContext: async (o) => { calls.push(['context', o]); return { clock: { install: async (o2) => calls.push(['install', o2]) } }; } };
  await newContext(browser, { viewport: { width: 320, height: 800 } }, clock);
  await newContext(browser, { viewport: { width: 1280, height: 900 } }, clock);
  assert.deepEqual(calls.map((c) => c[0]), ['context', 'install', 'context', 'install']);
  assert.equal(calls[0][1].timezoneId, 'Europe/Lisbon');
  assert.equal(calls[0][1].viewport.width, 320);
  assert.equal(calls[1][1].time.toISOString(), '2026-07-02T09:00:00.000Z');
  assert.equal(calls[2][1].timezoneId, 'Europe/Lisbon');
});

test('newContext with no clock changes nothing', async () => {
  let seen;
  const browser = { newContext: async (o) => { seen = o; return {}; } };
  await newContext(browser, { viewport: { width: 1 } }, undefined);
  assert.deepEqual(seen, { viewport: { width: 1 } });
});
