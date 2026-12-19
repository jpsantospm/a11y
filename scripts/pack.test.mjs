// The installed kit is the packed package, not the checkout: these tests pack it and run it from there.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(import.meta.dirname, '..');
const work = mkdtempSync(join(tmpdir(), 'a11y-pack-'));
const pkg = join(work, 'package');

before(() => {
  const dest = join(work, 'tarball');
  mkdirSync(dest);
  execFileSync('npm', ['pack', '--pack-destination', dest, '--ignore-scripts', '--silent'], { cwd: repo, stdio: 'pipe' });
  const [tgz] = readdirSync(dest);
  execFileSync('tar', ['-xzf', join(dest, tgz), '-C', work]); // a packed tarball holds a top-level `package/` folder
  symlinkSync(join(repo, 'node_modules'), join(pkg, 'node_modules'));
});
after(() => rmSync(work, { recursive: true, force: true }));

const sources = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && e.name.endsWith('.mjs')).map((e) => join(e.parentPath, e.name));

/** Paths a shipped file builds from its own location: join/resolve(import.meta.dirname | here, 'a', 'b') and new URL('./x', import.meta.url). */
function runtimeReads(file) {
  const text = readFileSync(file, 'utf8');
  const out = [];
  for (const m of text.matchAll(/(?:join|resolve)\(\s*(?:import\.meta\.dirname|here)((?:\s*,\s*'[^']*')+)\s*\)/g)) out.push(resolve(dirname(file), ...[...m[1].matchAll(/'([^']*)'/g)].map((s) => s[1])));
  for (const m of text.matchAll(/new URL\(\s*'([^']+)'\s*,\s*import\.meta\.url\s*\)/g)) out.push(resolve(dirname(file), m[1]));
  return out;
}

test('the packed package holds every file its scripts read at runtime', async () => {
  const shipped = [...sources(join(pkg, 'bin')), ...sources(join(pkg, 'scripts'))].filter((f) => !/\.test(-helper)?\.mjs$/.test(f));
  const reads = shipped.flatMap((f) => runtimeReads(f).map((p) => ({ file: f.slice(pkg.length + 1), path: p })));
  assert.ok(reads.some((r) => r.path.endsWith('card.md')), 'the scan should see the card template read');
  const missing = reads.filter((r) => !existsSync(r.path)).map((r) => `${r.file} reads ${r.path.slice(pkg.length + 1)}`);
  assert.deepEqual(missing, []);
  // `a11y example` and every script command: the files the bin dispatches to.
  const { COMMANDS } = await import(pathToFileURL(join(pkg, 'bin', 'a11y.mjs')).href);
  const dispatched = Object.entries(COMMANDS).flatMap(([name, c]) => [c.script, ...(c.file ?? [])].filter(Boolean).map((p) => `${name}: ${p}`));
  assert.deepEqual(dispatched.filter((d) => !existsSync(join(pkg, d.split(': ')[1]))), []);
});

const a11y = (args, opts = {}) => spawnSync(process.execPath, [join(pkg, 'bin', 'a11y.mjs'), ...args], { encoding: 'utf8', ...opts });

test('the packed a11y runs: help exits 0', () => {
  const r = a11y(['--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /cards/);
});

test('the packed a11y cards prints a card from a run folder', () => {
  const dir = join(work, 'run', '2026-12-01');
  mkdirSync(join(dir, 'home'), { recursive: true });
  writeFileSync(join(dir, 'home', 'findings.json'), JSON.stringify([{ id: 'x1', flow: 'home', checkpoint: 'start', width: 1280, source: 'axe', rule: 'label', wcag: ['4.1.2'], severity: 'required', impact: null, target: '.a', message: 'Form elements must have labels', evidence: 'browser', url: null }]));
  const r = a11y(['cards', '--dir', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<!-- a11y-card -->/);
  assert.match(r.stdout, /1 card;/);
});
