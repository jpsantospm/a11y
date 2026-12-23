import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMANDS } from './a11y.mjs';

const bin = new URL('./a11y.mjs', import.meta.url).pathname;
const a11y = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });

test('--help lists every command', () => {
  const r = a11y('--help');
  assert.equal(r.status, 0);
  for (const name of Object.keys(COMMANDS)) assert.match(r.stdout, new RegExp(`\\b${name}\\b`));
});

test('an unknown command exits 2 and says so', () => {
  const r = a11y('nope');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown command "nope"/);
});

test('detect dispatches to detect-stack', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-bin-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>');
  const r = a11y('detect', dir);
  assert.equal(r.status, 0);
  assert.ok(JSON.parse(r.stdout).stack);
});

test('validate dispatches and passes the exit code through', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-bin-'));
  writeFileSync(join(dir, 'a11y.config.json'), '{}');
  assert.notEqual(a11y('validate', join(dir, 'a11y.config.json')).status, 0);
});

test('example prints the example config; --light the Light one', () => {
  assert.ok(JSON.parse(a11y('example').stdout).triage);
  assert.ok(JSON.parse(a11y('example', '--light').stdout).triage);
});

test('every script a command points to exists', async () => {
  const { existsSync } = await import('node:fs');
  for (const [name, c] of Object.entries(COMMANDS)) if (c.script) assert.ok(existsSync(new URL(`../${c.script}`, import.meta.url)), name);
});

test('a leading "a11y" (npx <pkg> a11y <cmd>) is ignored', () => {
  assert.equal(a11y('a11y', '--help').stdout, a11y('--help').stdout);
});

test('html-validate and install-browser resolve their bins', () => {
  const r = a11y('html-validate', '--version');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /\d+\.\d+/);
  assert.equal(a11y('install-browser', '--help').status, 0);
});

test('--help shows the canonical npx form', () => {
  assert.match(a11y('--help').stdout, /npx -y github:premium-minds\/a11y#<commit> a11y <cmd>/);
  assert.match(a11y('--help').stdout, /kit\.source/);
});

test('a leading "a11y" argument is tolerated', () => {
  assert.ok(JSON.parse(a11y('a11y', 'example').stdout).triage);
});

test('every command has a script, a tool or a file', () => {
  for (const [n, c] of Object.entries(COMMANDS)) assert.ok(c.script || c.tool || c.file, n);
});

test('SIGINT to the bin stops the child it runs and everything the child started', async () => {
  const { spawn } = await import('node:child_process');
  const { mkdtempSync: mk, writeFileSync: wf, readFileSync: rf } = await import('node:fs');
  const dir = mk(join(tmpdir(), 'a11y-bin-sig-'));
  const pidFile = join(dir, 'pid');
  // a fake child: records its pid, exits 130 on SIGINT
  const script = join(dir, 'child.mjs');
  wf(script, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); process.on('SIGINT', () => process.exit(130)); setInterval(() => {}, 1000);`);
  const { COMMANDS: C } = await import('./a11y.mjs');
  const orig = C.detect.script;
  C.detect.script = (await import('node:path')).relative(new URL('..', import.meta.url).pathname, script);
  const runner = join(dir, 'runner.mjs');
  wf(runner, `import { COMMANDS, main } from ${JSON.stringify(new URL('./a11y.mjs', import.meta.url).href)}; COMMANDS.detect.script = ${JSON.stringify(C.detect.script)}; process.exit(await main(['detect']));`);
  C.detect.script = orig;
  const p = spawn(process.execPath, [runner], { stdio: 'ignore' });
  const exited = new Promise((r) => p.once('close', r));
  for (let i = 0; i < 100; i++) { try { rf(pidFile); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  const childPid = Number(rf(pidFile, 'utf8'));
  p.kill('SIGINT');
  assert.equal(await exited, 130);
  assert.throws(() => process.kill(childPid, 0), { code: 'ESRCH' });
});

test('SIGHUP to the bin reaches the child it runs', async () => {
  const { relative } = await import('node:path');
  const { spawn } = await import('node:child_process');
  const { mkdtempSync: mk, writeFileSync: wf, readFileSync: rf } = await import('node:fs');
  const dir = mk(join(tmpdir(), 'a11y-bin-hup-'));
  const pidFile = join(dir, 'pid');
  const script = join(dir, 'child.mjs');
  wf(script, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); process.on('SIGHUP', () => process.exit(129)); setInterval(() => {}, 1000);`);
  const runner = join(dir, 'runner.mjs');
  wf(runner, `import { COMMANDS, main } from ${JSON.stringify(new URL('./a11y.mjs', import.meta.url).href)}; COMMANDS.detect.script = ${JSON.stringify(relative(new URL('..', import.meta.url).pathname, script))}; process.exit(await main(['detect']));`);
  const p = spawn(process.execPath, [runner], { stdio: 'ignore' });
  const exited = new Promise((r) => p.once('close', r));
  for (let i = 0; i < 100; i++) { try { rf(pidFile); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  const childPid = Number(rf(pidFile, 'utf8'));
  p.kill('SIGHUP');
  assert.equal(await exited, 129);
  assert.throws(() => process.kill(childPid, 0), { code: 'ESRCH' });
});

test('a child killed by SIGKILL gives 137 through the bin', async () => {
  const { relative } = await import('node:path');
  const { spawn } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'a11y-bin-kill-'));
  const script = join(dir, 'child.mjs');
  writeFileSync(script, `process.kill(process.pid, 'SIGKILL');`);
  const runner = join(dir, 'runner.mjs');
  writeFileSync(runner, `import { COMMANDS, main } from ${JSON.stringify(new URL('./a11y.mjs', import.meta.url).href)}; COMMANDS.detect.script = ${JSON.stringify(relative(new URL('..', import.meta.url).pathname, script))}; process.exit(await main(['detect']));`);
  const p = spawn(process.execPath, [runner], { stdio: 'ignore' });
  assert.equal(await new Promise((r) => p.once('close', r)), 137);
});

test('<command> --help and -h print that command\'s help and do not run it', () => {
  for (const [name, flag] of [['gate', '--help'], ['validate', '-h'], ['update-check', '--help'], ['stop', '--help']]) {
    const r = a11y(name, flag);
    assert.equal(r.status, 0, name);
    assert.ok(r.stdout.includes(COMMANDS[name].help), name);
    assert.match(r.stdout, new RegExp(`Run: npx -y \\S+#<commit> a11y ${name}\\n`));
    assert.equal(r.stderr, '', name);
  }
});

test('html-validate --help is passed through to the tool', () => {
  const r = a11y('html-validate', '--help');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /html-validate/);
  assert.ok(!r.stdout.includes('Run: npx'));
});

test('--help after `--` belongs to the command start runs, not to a11y', () => {
  const r = a11y('start', '--', 'node', '-h');
  assert.ok(!r.stdout.includes('Run: npx'));
  assert.match(r.stderr, /one quoted argument/); // start ran and judged its own args
});
