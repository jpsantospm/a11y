import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { exampleConfig } from './config.test-helper.mjs';

const bin = new URL('../bin/a11y.mjs', import.meta.url).pathname;
const run = (...args) => spawnSync(process.execPath, [bin, 'env-names', ...args], { encoding: 'utf8' });
const withDir = (files, fn) => {
  const d = mkdtempSync(join(tmpdir(), 'a11y-envn-'));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(d, name), text);
    return fn(d);
  } finally { rmSync(d, { recursive: true, force: true }); }
};
const json = (d, names = 'A,B_URL') => JSON.parse(run('--dir', d, '--names', names, '--json').stdout);
const hits = (d, names) => Object.fromEntries(json(d, names).files.map((f) => [f.file, f.names]));

test('env-names is a listed command with help', () => {
  const r = run('--help');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /env-names/);
});

test('dotenv forms: NAME=v, export, spaces, colon, quotes, CRLF, BOM', () => {
  withDir({
    '.env': 'A=1\nexport B_URL=2\n',
    '.env.local': '  A = 1\r\nB_URL: 2\r\n',
    '.env.q': 'A="x y"\nB_URL=\'z\'\n',
    '.env.bom': '\uFEFFA=1\n',
    '.env.none': 'OTHER=1\n# A=1\n',
  }, (d) => {
    assert.deepEqual(hits(d), {
      '.env': ['A', 'B_URL'], '.env.local': ['A', 'B_URL'], '.env.q': ['A', 'B_URL'], '.env.bom': ['A'], '.env.none': [],
    });
  });
});

test('look-alikes do not hit: prefixes, a name inside a value, a commented line', () => {
  withDir({ '.env': 'AA=1\nXA=1\nC=A=B_URL=zzz\nB_URL_X=1\n#A=1\n' }, (d) => assert.deepEqual(hits(d), { '.env': [] }));
});

test('a NAME= line inside a quoted multi-line value is not a key', () => {
  withDir({
    '.env': 'KEY="-----BEGIN\nA=pem\n-----END"\nB_URL=1\n',
    '.env.b': "KEY='x\nA=y\nz'\nA=2\n",
    '.env.c': 'KEY=`x\nA=y`\n',
  }, (d) => assert.deepEqual(hits(d), { '.env': ['B_URL'], '.env.b': ['A'], '.env.c': [] }));
});

test('only .env* files directly in the folder are read', () => {
  withDir({ 'other.txt': 'A=1\n', 'a.env': 'A=1\n', '.env': 'A=1\n' }, (d) => assert.deepEqual(Object.keys(hits(d)), ['.env']));
});

test('text output: names per file, examples marked, nothing else', () => {
  withDir({ '.env.local': 'A=secret\nOTHER=secret\n', '.env.example': 'B_URL=secret\n', '.env.sample': 'X=1\n' }, (d) => {
    const r = run('--dir', d, '--names', 'A,B_URL');
    assert.equal(r.status, 0);
    assert.doesNotMatch(r.stdout + r.stderr, /secret|OTHER|X=1/);
    assert.match(r.stdout, /^\.env\.local: A$/m);
    assert.match(r.stdout, /^\.env\.example \(example, not loaded by the app\): B_URL$/m);
    assert.doesNotMatch(r.stdout, /\.env\.sample/);
    const ex = json(d).files.find((f) => f.file === '.env.example');
    assert.equal(ex.example, true);
  });
});

test('no file sets the names: one line, exit 0', () => {
  withDir({ '.env': 'OTHER=secret\n' }, (d) => {
    const r = run('--dir', d, '--names', 'A,B_URL');
    assert.equal(r.status, 0);
    assert.equal(r.stdout, 'No .env file sets A, B_URL.\n');
  });
  withDir({}, (d) => assert.equal(run('--dir', d, '--names', 'A').stdout, 'No .env file sets A.\n'));
});

test('names come from stack.mockBackend.env in the config; its folder is the default', () => {
  withDir({
    '.env.local': 'BACKEND_URL=secret\nA=secret\n',
    'a11y.config.json': JSON.stringify({ ...exampleConfig(), stack: { ...exampleConfig().stack, mockBackend: { start: 'x', env: { BACKEND_URL: 'http://localhost:1/api' } } } }),
  }, (d) => {
    const r = run('--config', join(d, 'a11y.config.json'));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '.env.local: BACKEND_URL\n');
  });
});

test('usage and config errors exit non-zero, without printing file content', () => {
  withDir({ '.env': 'A=secret\n' }, (d) => {
    for (const args of [['--dir', d], ['--bogus'], ['--dir', d, '--names', 'not a name'], ['--config', join(d, 'missing.json')]]) {
      const r = run(...args);
      assert.notEqual(r.status, 0, args.join(' '));
      assert.doesNotMatch(r.stdout + r.stderr, /secret/);
    }
  });
});
