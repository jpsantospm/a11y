import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { exampleConfig } from './config.test-helper.mjs';
import { mockEnvWarnings } from './env-names.mjs';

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

test('--dir without --config reads the config from that folder, not from the cwd', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'a11y-envn-cwd-'));
  try {
    withDir({
      '.env.local': 'BACKEND_URL=secret\n',
      'a11y.config.json': JSON.stringify({ ...exampleConfig(), stack: { ...exampleConfig().stack, mockBackend: { start: 'x', env: { BACKEND_URL: 'u' } } } }),
    }, (d) => {
      const r = spawnSync(process.execPath, [bin, 'env-names', '--dir', d], { encoding: 'utf8', cwd });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, '.env.local: BACKEND_URL\n');
    });
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('one unreadable entry does not fail the scan: its line says unreadable, the others are listed', (t) => {
  withDir({ '.env': 'A=1\n', '.env.locked': 'A=secret\n' }, (d) => {
    symlinkSync(join(d, 'nowhere'), join(d, '.env.old')); // dangling
    const locked = process.getuid?.() !== 0;
    if (locked) chmodSync(join(d, '.env.locked'), 0o000);
    const r = run('--dir', d, '--names', 'A');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^\.env: A$/m);
    assert.match(r.stdout, /^\.env\.old: unreadable$/m);
    if (locked) assert.match(r.stdout, /^\.env\.locked: unreadable$/m);
    assert.doesNotMatch(r.stdout + r.stderr, /secret/);
    const files = Object.fromEntries(json(d, 'A').files.map((f) => [f.file, f]));
    assert.equal(files['.env.old'].unreadable, true);
    assert.deepEqual(files['.env'].names, ['A']);
  });
});

test('an escaped quote does not end a multi-line value; the colon form needs whitespace after it', () => {
  withDir({
    '.env': 'KEY="a\\"\nA=x\nb"\nB_URL=1\n',
    '.env.c': 'A:x\nB_URL: y\n',
  }, (d) => assert.deepEqual(hits(d), { '.env': ['B_URL'], '.env.c': ['B_URL'] }));
});

// stack.app.start itself: it runs after the kit set the env, so a name it sets or a file it sources can override the mock.
const startCfg = (start, env = { BACKEND_URL: 'http://localhost:1/api', OTHER_URL: 'x' }) => ({ stack: { app: { start }, mockBackend: { start: 'x', env } } });
const SETS = 'stack.app.start sets BACKEND_URL after the kit sets it from stack.mockBackend.env: check that it is the mock\'s value';

test('stack.app.start: a NAME=… word anywhere sets a mock name (plain, export, env, cross-env)', () => {
  for (const start of ['BACKEND_URL=http://real npm run dev', 'export BACKEND_URL=http://real && npm run dev', 'env BACKEND_URL=http://real npm run dev', 'cross-env NODE_ENV=x BACKEND_URL="http://real" npm run dev'])
    assert.deepEqual(mockEnvWarnings(startCfg(start), tmpdir()), [SETS], start);
});

test('stack.app.start: only mock names count, and several names share one line', () => {
  assert.deepEqual(mockEnvWarnings(startCfg('PORT=3000 NODE_ENV=x npm run dev --foo=BACKEND_URL=1'), tmpdir()), []);
  assert.deepEqual(mockEnvWarnings(startCfg('BACKEND_URL=a OTHER_URL=b npm run dev'), tmpdir()),
    ['stack.app.start sets BACKEND_URL, OTHER_URL after the kit sets them from stack.mockBackend.env: check that they are the mock\'s values']);
});

test('stack.app.start: a sourced file (. or source, after && || ;, quoted) is read, examples included', () => {
  withDir({ '.env.example': 'BACKEND_URL=secret-value\nOTHER=secret-value\n', 'my env': 'OTHER_URL=secret-value\n' }, (d) => {
    const msg = 'stack.app.start sources ./.env.example, which sets BACKEND_URL after the kit sets it from stack.mockBackend.env: check that it is the mock\'s value';
    for (const start of ['. ./.env.example && npm run dev', 'source ./.env.example; npm run dev', 'true && . "./.env.example" || true'])
      assert.deepEqual(mockEnvWarnings(startCfg(start), d), [msg], start);
    assert.deepEqual(mockEnvWarnings(startCfg('. "./my env" && npm run dev'), d),
      ['stack.app.start sources ./my env, which sets OTHER_URL after the kit sets it from stack.mockBackend.env: check that it is the mock\'s value']);
  });
});

test('stack.app.start: a sourced file that cannot be read gets one line; $VAR and ~ paths, a file without a mock name and nested sources give nothing', () => {
  withDir({ '.env.example': 'OTHER=1\n', 'a.sh': '. ./b.sh\n' }, (d) => {
    assert.deepEqual(mockEnvWarnings(startCfg('. ./missing.env && npm run dev'), d), ['stack.app.start sources ./missing.env, which could not be read']);
    assert.deepEqual(mockEnvWarnings(startCfg('. $HOME/.env && . ~/x && . ./.env.example && . ./a.sh'), d), []);
  });
});

test('stack.app.start: no mockBackend.env or no start gives nothing, and no value is ever printed', () => {
  assert.deepEqual(mockEnvWarnings({ stack: { app: { start: 'BACKEND_URL=x npm run dev' } } }, tmpdir()), []);
  assert.deepEqual(mockEnvWarnings({ stack: { app: {}, mockBackend: { start: 'x', env: { BACKEND_URL: 'y' } } } }, tmpdir()), []);
  withDir({ '.env.example': 'BACKEND_URL=secret-value\n' }, (d) => {
    const all = mockEnvWarnings(startCfg('BACKEND_URL=secret-value . ./.env.example'), d).join('\n') + mockEnvWarnings(startCfg('. ./.env.example'), d).join('\n');
    assert.doesNotMatch(all, /secret-value/);
  });
});

test('the CLI shows the start-command lines after the file lines, and in --json under `start`', () => {
  withDir({ '.env.local': 'BACKEND_URL=secret\n', '.env.example': 'BACKEND_URL=secret\n',
    'a11y.config.json': JSON.stringify({ ...exampleConfig(), stack: { ...exampleConfig().stack, app: { ...exampleConfig().stack.app, start: '. ./.env.example && npm run dev' }, mockBackend: { start: 'x', env: { BACKEND_URL: 'http://localhost:1/api' } } } }) }, (d) => {
    const cfg = join(d, 'a11y.config.json');
    const r = run('--config', cfg);
    assert.equal(r.stdout, '.env.example (example, not loaded by the app): BACKEND_URL\n.env.local: BACKEND_URL\nstack.app.start sources ./.env.example, which sets BACKEND_URL after the kit sets it from stack.mockBackend.env: check that it is the mock\'s value\n');
    assert.equal(JSON.parse(run('--config', cfg, '--json').stdout).start.length, 1);
    assert.equal('start' in JSON.parse(run('--dir', d, '--names', 'BACKEND_URL', '--json').stdout), false);
  });
});

test('stack.app.start: a word that sets the mock\'s own value, or $NAME / ${NAME}, is not a change; another value still is; values are never printed', () => {
  const cfg = (start) => startCfg(start, { BACKEND_URL: 'http://localhost:1/api' });
  for (const start of ['BACKEND_URL=http://localhost:1/api npm run dev', 'BACKEND_URL="http://localhost:1/api" npm run dev', 'export BACKEND_URL=$BACKEND_URL', 'BACKEND_URL="${BACKEND_URL}" npm run dev'])
    assert.deepEqual(mockEnvWarnings(cfg(start), tmpdir()), [], start);
  const out = mockEnvWarnings(cfg('BACKEND_URL=http://real-host npm run dev'), tmpdir());
  assert.deepEqual(out, [SETS]);
  assert.doesNotMatch(out.join(), /real-host|localhost/);
});

test('stack.app.start: a sourced directory, /dev/stdin or FIFO is not read: the could-not-be-read line', () => {
  withDir({ '.env.example': 'BACKEND_URL=1\n' }, (d) => {
    mkdirSync(join(d, 'sub'));
    assert.deepEqual(mockEnvWarnings(startCfg('. ./sub && . /dev/stdin'), d), ['stack.app.start sources ./sub, which could not be read', 'stack.app.start sources /dev/stdin, which could not be read']);
  });
});

test('stack.app.start: sources after cd/pushd, after |, are not followed; a newline separates commands; the same file is reported once', () => {
  withDir({ '.env.example': 'BACKEND_URL=1\n' }, (d) => {
    const msg = 'stack.app.start sources ./.env.example, which sets BACKEND_URL after the kit sets it from stack.mockBackend.env: check that it is the mock\'s value';
    assert.deepEqual(mockEnvWarnings(startCfg('cd app && . ./.env.example'), d), []);
    assert.deepEqual(mockEnvWarnings(startCfg('pushd app; source ./.env.example'), d), []);
    assert.deepEqual(mockEnvWarnings(startCfg('cd app && BACKEND_URL=x npm run dev'), d), [SETS]);
    assert.deepEqual(mockEnvWarnings(startCfg('true | . ./.env.example'), d), []);
    assert.deepEqual(mockEnvWarnings(startCfg('echo hi\n. ./.env.example\nnpm run dev'), d), [msg]);
    assert.deepEqual(mockEnvWarnings(startCfg('. ./.env.example && . .env.example && . ./x/../.env.example'), d), [msg]);
  });
});

test('the CLI with --names and a config uses those names for the start lines', () => {
  withDir({ 'a11y.config.json': JSON.stringify({ ...exampleConfig(), stack: { ...exampleConfig().stack, app: { ...exampleConfig().stack.app, start: 'OTHER_URL=x npm run dev' }, mockBackend: { start: 'x', env: { BACKEND_URL: 'http://localhost:1/api' } } } }) }, (d) => {
    const r = run('--config', join(d, 'a11y.config.json'), '--names', 'OTHER_URL');
    assert.match(r.stdout, /^stack\.app\.start sets OTHER_URL after the kit sets it/m);
    assert.doesNotMatch(run('--config', join(d, 'a11y.config.json')).stdout, /stack\.app\.start/);
  });
});
