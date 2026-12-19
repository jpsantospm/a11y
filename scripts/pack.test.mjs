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

const SEG = String.raw`(?:'[^']*'|"[^"]*"|\`[^\`$]*\`)`; // a string literal; a template literal only without `${}`
const strip = (lit) => lit.slice(1, -1);

/** Uses of import.meta that are not a path read. Every other use must be a path the scan below resolves, so a new kind of use fails the test until it is read here or listed with its reason. */
const NOT_A_READ = [
  { line: /runIfMain\(import\.meta\.url/, why: 'asks whether this file is the entry point; reads nothing' },
  { file: 'bin/a11y.mjs', line: /fileURLToPath\(import\.meta\.url\)/, why: 'entry-point check, reads nothing' },
  { file: 'bin/a11y.mjs', line: /createRequire\(import\.meta\.url\)/, why: 'resolves npm dependencies from node_modules, not shipped files' },
];

/** Every use of import.meta.dirname / .url / .filename (and of a name assigned from one) in a shipped file: the path it builds, or an unresolved use to fail on. */
function metaUses(file, rel) {
  const text = readFileSync(file, 'utf8');
  const bases = ['import\\.meta\\.dirname']; // regex sources of what a call may start from
  for (const m of text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*import\.meta\.(?:dirname|filename)\b/g)) bases.push(`\\b${m[1]}\\b`);
  const resolved = [];
  const spans = [];
  const dirCalls = new RegExp(String.raw`(?:join|resolve)\(\s*(?:${bases.join('|')})((?:\s*,\s*${SEG})*)\s*\)`, 'g');
  for (const m of text.matchAll(dirCalls)) {
    resolved.push(resolve(dirname(file), ...[...m[1].matchAll(new RegExp(SEG, 'g'))].map((x) => strip(x[0]))));
    spans.push([m.index, m.index + m[0].length]);
  }
  for (const m of text.matchAll(new RegExp(String.raw`new URL\(\s*(${SEG})\s*,\s*import\.meta\.url\s*\)`, 'g'))) {
    resolved.push(resolve(dirname(file), strip(m[1])));
    spans.push([m.index, m.index + m[0].length]);
  }
  const lineOf = (i) => text.slice(0, i).split('\n').length;
  const lineText = (i) => text.slice(text.lastIndexOf('\n', i - 1) + 1, text.indexOf('\n', i) === -1 ? undefined : text.indexOf('\n', i));
  const unresolved = [];
  const sites = [...text.matchAll(/import\.meta\.(?:dirname|url|filename)\b/g)].map((m) => m.index);
  for (const m of text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*import\.meta\.(?:dirname|filename)\b/g)) {
    for (const u of text.matchAll(new RegExp(String.raw`(?:[(,+=\[?:]|\$\{)\s*${m[1]}\b|\b${m[1]}\s*\+`, 'g'))) sites.push(u.index + u[0].indexOf(m[1])); // an argument, `${alias}`, or either side of `+`, not only `(alias,`; prose containing the word is not a use
  }
  for (const i of sites) {
    const declaration = /^\s*(?:const|let|var)\s+\w+\s*=\s*import\.meta\.(?:dirname|filename)\s*;?\s*$/.test(lineText(i)); // the alias itself: its uses are checked
    const allowed = NOT_A_READ.some((a) => (!a.file || a.file === rel) && a.line.test(lineText(i)));
    if (!declaration && !allowed && !spans.some(([from, to]) => i >= from && i < to)) unresolved.push(`${rel}:${lineOf(i)} ${lineText(i).trim().slice(0, 100)}`);
  }
  return { resolved, unresolved };
}

test('the packed package holds every file its scripts read at runtime', async () => {
  const shipped = [...sources(join(pkg, 'bin')), ...sources(join(pkg, 'scripts'))].filter((f) => !/\.test(-helper)?\.mjs$/.test(f));
  const uses = shipped.map((f) => ({ rel: f.slice(pkg.length + 1), ...metaUses(f, f.slice(pkg.length + 1)) }));
  assert.deepEqual(uses.flatMap((u) => u.unresolved), [], 'import.meta uses the scan cannot resolve: write them as join/resolve(import.meta.dirname, "literal", ...) or new URL("literal", import.meta.url), or list them in NOT_A_READ with the reason');
  const reads = uses.flatMap((u) => u.resolved.map((p) => ({ file: u.rel, path: p })));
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
