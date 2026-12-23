import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { exampleConfig } from './config.test-helper.mjs';
import { stackEnvWarnings } from './env-names.mjs';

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

test('a .env* file whose last dot part is example, sample or template is a template', () => {
  const templates = ['.env.local.example', '.env.remote.sample', '.env.template'];
  const loaded = ['.env.dist', '.env.example.local', '.env.local'];
  withDir(Object.fromEntries([...templates, ...loaded].map((f) => [f, 'A=secret\n'])), (d) => {
    assert.deepEqual(Object.fromEntries(json(d).files.map((f) => [f.file, f.example])),
      Object.fromEntries([...templates.map((f) => [f, true]), ...loaded.map((f) => [f, false])]));
    const r = run('--dir', d, '--names', 'A');
    for (const f of templates) assert.ok(r.stdout.includes(`${f} (example, not loaded by the app): A\n`), f);
    for (const f of loaded) assert.ok(r.stdout.includes(`${f}: A\n`), f);
    assert.deepEqual(stackEnvWarnings({ stack: { mockBackend: { start: 'x', env: { A: 'u' } } } }, d),
      loaded.map((f) => `${f} sets A, also in stack.mockBackend.env: check that the app talks to the mock`));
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
    assert.deepEqual(stackEnvWarnings(startCfg(start), tmpdir()), [SETS], start);
});

test('stack.app.start: only mock names count, and several names share one line', () => {
  assert.deepEqual(stackEnvWarnings(startCfg('PORT=3000 NODE_ENV=x npm run dev --foo=BACKEND_URL=1'), tmpdir()), []);
  assert.deepEqual(stackEnvWarnings(startCfg('BACKEND_URL=a OTHER_URL=b npm run dev'), tmpdir()),
    ['stack.app.start sets BACKEND_URL, OTHER_URL after the kit sets them from stack.mockBackend.env: check that they are the mock\'s values']);
});

test('stack.app.start: a sourced file (. or source, after && || ;, quoted) is read, examples included', () => {
  withDir({ '.env.example': 'BACKEND_URL=secret-value\nOTHER=secret-value\n', 'my env': 'OTHER_URL=secret-value\n' }, (d) => {
    const msg = 'stack.app.start sources ./.env.example, which sets BACKEND_URL after the kit sets it from stack.mockBackend.env: check that it is the mock\'s value';
    for (const start of ['. ./.env.example && npm run dev', 'source ./.env.example; npm run dev', 'true && . "./.env.example" || true'])
      assert.deepEqual(stackEnvWarnings(startCfg(start), d), [msg], start);
    assert.deepEqual(stackEnvWarnings(startCfg('. "./my env" && npm run dev'), d),
      ['stack.app.start sources ./my env, which sets OTHER_URL after the kit sets it from stack.mockBackend.env: check that it is the mock\'s value']);
  });
});

test('stack.app.start: a sourced file that cannot be read gets one line; $VAR and ~ paths, a file without a mock name and nested sources give nothing', () => {
  withDir({ '.env.example': 'OTHER=1\n', 'a.sh': '. ./b.sh\n' }, (d) => {
    assert.deepEqual(stackEnvWarnings(startCfg('. ./missing.env && npm run dev'), d), ['stack.app.start sources ./missing.env, which could not be read']);
    assert.deepEqual(stackEnvWarnings(startCfg('. $HOME/.env && . ~/x && . ./.env.example && . ./a.sh'), d), []);
  });
});

test('stack.app.start: no env in the config, or no start, gives nothing, and no value is ever printed', () => {
  assert.deepEqual(stackEnvWarnings({ stack: { app: { start: 'BACKEND_URL=x npm run dev' } } }, tmpdir()), []);
  assert.deepEqual(stackEnvWarnings({ stack: { app: {}, mockBackend: { start: 'x', env: { BACKEND_URL: 'y' } } } }, tmpdir()), []);
  withDir({ '.env.example': 'BACKEND_URL=secret-value\n' }, (d) => {
    const all = stackEnvWarnings(startCfg('BACKEND_URL=secret-value . ./.env.example'), d).join('\n') + stackEnvWarnings(startCfg('. ./.env.example'), d).join('\n');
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
    assert.deepEqual(stackEnvWarnings(cfg(start), tmpdir()), [], start);
  const out = stackEnvWarnings(cfg('BACKEND_URL=http://real-host npm run dev'), tmpdir());
  assert.deepEqual(out, [SETS]);
  assert.doesNotMatch(out.join(), /real-host|localhost/);
});

test('stack.app.start: a sourced directory, /dev/stdin or FIFO is not read: the could-not-be-read line', () => {
  withDir({ '.env.example': 'BACKEND_URL=1\n' }, (d) => {
    mkdirSync(join(d, 'sub'));
    assert.deepEqual(stackEnvWarnings(startCfg('. ./sub && . /dev/stdin'), d), ['stack.app.start sources ./sub, which could not be read', 'stack.app.start sources /dev/stdin, which could not be read']);
  });
});

test('stack.app.start: sources after cd/pushd, after |, are not followed; a newline separates commands; the same file is reported once', () => {
  withDir({ '.env.example': 'BACKEND_URL=1\n' }, (d) => {
    const msg = 'stack.app.start sources ./.env.example, which sets BACKEND_URL after the kit sets it from stack.mockBackend.env: check that it is the mock\'s value';
    assert.deepEqual(stackEnvWarnings(startCfg('cd app && . ./.env.example'), d), []);
    assert.deepEqual(stackEnvWarnings(startCfg('pushd app; source ./.env.example'), d), []);
    assert.deepEqual(stackEnvWarnings(startCfg('cd app && BACKEND_URL=x npm run dev'), d), [SETS]);
    assert.deepEqual(stackEnvWarnings(startCfg('true | . ./.env.example'), d), []);
    assert.deepEqual(stackEnvWarnings(startCfg('echo hi\n. ./.env.example\nnpm run dev'), d), [msg]);
    assert.deepEqual(stackEnvWarnings(startCfg('. ./.env.example && . .env.example && . ./x/../.env.example'), d), [msg]);
  });
});

test('the CLI with --names and a config uses those names for the start lines', () => {
  withDir({ 'a11y.config.json': JSON.stringify({ ...exampleConfig(), stack: { ...exampleConfig().stack, app: { ...exampleConfig().stack.app, start: 'OTHER_URL=x npm run dev' }, mockBackend: { start: 'x', env: { BACKEND_URL: 'http://localhost:1/api' } } } }) }, (d) => {
    const r = run('--config', join(d, 'a11y.config.json'), '--names', 'OTHER_URL');
    assert.match(r.stdout, /^stack\.app\.start sets OTHER_URL after the kit sets it/m);
    assert.doesNotMatch(run('--config', join(d, 'a11y.config.json')).stdout, /stack\.app\.start/);
  });
});

// stack.app.env without a mock env (or beside it): only stack.app.start is checked for its names, never the `.env*` files.
const appCfg = (start, appEnv = { SMTP_MOCK: 'on', SMTP_HOST: '' }, mockEnv) => ({ stack: { app: { start, env: appEnv }, ...(mockEnv && { mockBackend: { start: 'x', env: mockEnv } }) } });
const APP_SETS = "stack.app.start sets SMTP_MOCK after the kit sets it from stack.app.env: check that it is stack.app.env's value";

test('stack.app.env: a start that sets or sources one of its names gets one line naming stack.app.env, names only', () => {
  for (const start of ['SMTP_MOCK=secret-value npm run dev', 'export SMTP_MOCK=secret-value && npm run dev', 'env SMTP_MOCK=secret-value npm run dev', 'cross-env SMTP_MOCK=secret-value npm run dev'])
    assert.deepEqual(stackEnvWarnings(appCfg(start), tmpdir()), [APP_SETS], start);
  assert.deepEqual(stackEnvWarnings(appCfg('SMTP_MOCK=secret-value SMTP_HOST=secret-value OTHER=1 npm run dev'), tmpdir()),
    ["stack.app.start sets SMTP_MOCK, SMTP_HOST after the kit sets them from stack.app.env: check that they are stack.app.env's values"]);
  withDir({ '.env.example': 'SMTP_MOCK=secret-value\n' }, (d) => assert.deepEqual(stackEnvWarnings(appCfg('. ./.env.example && npm run dev'), d),
    ["stack.app.start sources ./.env.example, which sets SMTP_MOCK after the kit sets it from stack.app.env: check that it is stack.app.env's value"]));
});

test('stack.app.env: the .env* files are not scanned for its names, readable or not', () => {
  withDir({ '.env.local': 'SMTP_MOCK=secret-value\n' }, (d) => {
    symlinkSync(join(d, 'nowhere'), join(d, '.env.old'));
    assert.deepEqual(stackEnvWarnings(appCfg('npm run dev'), d), []);
    assert.deepEqual(stackEnvWarnings(appCfg('npm run dev', { SMTP_MOCK: 'on' }, {}), d), []);
  });
  assert.deepEqual(stackEnvWarnings(appCfg('npm run dev'), join(tmpdir(), 'a11y-no-such-folder')), []);
});

test("stack.app.env: its own value, $NAME or ${NAME} is not a change; an empty value too", () => {
  for (const start of ['SMTP_MOCK=on npm run dev', 'SMTP_MOCK="on" SMTP_HOST= npm run dev', 'export SMTP_MOCK=$SMTP_MOCK', 'SMTP_MOCK="${SMTP_MOCK}" npm run dev'])
    assert.deepEqual(stackEnvWarnings(appCfg(start), tmpdir()), [], start);
});

test('a name in both stack.app.env and mockBackend.env is a mock name: one warning, compared with the mock value', () => {
  const cfg = (start) => appCfg(start, { BACKEND_URL: 'http://real' }, { BACKEND_URL: 'http://localhost:1/api' });
  assert.deepEqual(stackEnvWarnings(cfg('BACKEND_URL=http://real npm run dev'), tmpdir()), [SETS]);
  assert.deepEqual(stackEnvWarnings(cfg('BACKEND_URL=http://localhost:1/api npm run dev'), tmpdir()), []);
});

test('mock and app names together: one line per origin; an unreadable sourced file gets one line', () => {
  const cfg = (start) => appCfg(start, { SMTP_MOCK: 'on' }, { BACKEND_URL: 'u' });
  assert.deepEqual(stackEnvWarnings(cfg('SMTP_MOCK=off BACKEND_URL=x npm run dev'), tmpdir()), [SETS, APP_SETS]);
  withDir({}, (d) => assert.deepEqual(stackEnvWarnings(cfg('. ./missing.env && npm run dev'), d), ['stack.app.start sources ./missing.env, which could not be read']));
});

test('the CLI keeps its default names: stack.app.env alone gives no names, exit 2', () => {
  withDir({ 'a11y.config.json': JSON.stringify({ ...exampleConfig(), stack: { ...exampleConfig().stack, app: { ...exampleConfig().stack.app, start: 'SMTP_MOCK=off npm run dev', env: { SMTP_MOCK: 'on' } }, mockBackend: { start: 'x' } } }) }, (d) => {
    const r = run('--config', join(d, 'a11y.config.json'));
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no stack\.mockBackend\.env/);
  });
});

// The start command is read as shell words cut at ; & | and newlines, quotes kept together: the same for both origins.
const ORIGINS = [
  { origin: 'mock', cfg: (start) => startCfg(start, { FLAG: 'on', MAIL_NAME: 'My App', EMPTY: '' }), line: "stack.app.start sets FLAG after the kit sets it from stack.mockBackend.env: check that it is the mock's value" },
  { origin: 'app', cfg: (start) => appCfg(start, { FLAG: 'on', MAIL_NAME: 'My App', EMPTY: '' }), line: "stack.app.start sets FLAG after the kit sets it from stack.app.env: check that it is stack.app.env's value" },
];
for (const { origin, cfg, line } of ORIGINS) {
  const gives = (expected, starts) => { for (const start of starts) assert.deepEqual(stackEnvWarnings(cfg(start), tmpdir()), expected, start); };

  test(`${origin} env: the value ends at a separator`, () => {
    gives([], ['export FLAG=on; npm run dev', 'export FLAG=$FLAG; npm run dev', 'export FLAG=on&& npm run dev', 'export FLAG=on|| true', 'FLAG=on& npm run dev', 'export FLAG=on| cat', 'export FLAG=on\nnpm run dev', 'export EMPTY=; npm run dev']);
  });

  test(`${origin} env: a set right after a separator is seen`, () => {
    gives([line], ['true;FLAG=off npm run dev', 'true&&FLAG=off npm run dev', 'true||FLAG=off npm run dev', 'true&FLAG=off npm run dev', 'true|FLAG=off npm run dev', 'true\nFLAG=off npm run dev', 'npm run x \\\nFLAG=off']);
  });

  test(`${origin} env: a quoted value, whole or in part, is one word and compared unquoted`, () => {
    gives([], ['MAIL_NAME="My App" npm run dev', "MAIL_NAME='My App' npm run dev", 'MAIL_NAME=My" App" npm run dev', 'MAIL_NAME=My\\ App npm run dev', 'FLAG=o"n" npm run dev', 'EMPTY="" FLAG="$FLAG" npm run dev', 'FLAG=${FLAG} npm run dev', 'FLAG="${FLAG}"; npm run dev', 'EMPTY= npm run dev']);
    gives([line], ['FLAG="o ff" npm run dev', 'FLAG=o"ff" npm run dev', 'FLAG="on;x" npm run dev', 'FLAG= npm run dev', "FLAG='$FLAG' npm run dev", 'FLAG=${OTHER} npm run dev']);
  });

  test(`${origin} env: a wholly quoted NAME=… word counts after export, env or cross-env`, () => {
    gives([line], ['cross-env "FLAG=off" npm run dev', "env 'FLAG=off' npm run dev", 'export "FLAG=off"; npm run dev', 'npx cross-env NODE_ENV=x "FLAG=off" npm run dev']);
    gives([], ['cross-env "FLAG=on" npm run dev', 'cross-env "MAIL_NAME=My App" npm run dev', 'export "FLAG=$FLAG"']);
  });

  test(`${origin} env: nothing inside a quoted string is followed`, () => {
    gives([], ["sh -c 'cd a && FLAG=off npm start'", "sh -c 'FLAG=off npm start'", 'sh -c "true; FLAG=off npm start"', 'echo "FLAG=off"', 'echo "a \\" FLAG=off"']);
  });
}

test('stack.app.start: a source inside a quoted string is not followed; one after & is', () => {
  withDir({ '.env.example': 'BACKEND_URL=1\n' }, (d) => {
    for (const start of ["sh -c 'true; . ./.env.example'", 'echo "a && source ./.env.example"', "sh -c 'cd x; . ./nope'"])
      assert.deepEqual(stackEnvWarnings(startCfg(start), d), [], start);
    assert.equal(stackEnvWarnings(startCfg('sleep 1 & . ./.env.example && npm run dev'), d).length, 1);
  });
});

test('stack.app.start: one sourced file with a mock and an app name gets one line per origin, whatever the values', () => {
  withDir({ '.env.example': 'BACKEND_URL=u\nSMTP_MOCK=on\n' }, (d) => assert.deepEqual(stackEnvWarnings(appCfg('. ./.env.example && npm run dev', { SMTP_MOCK: 'on' }, { BACKEND_URL: 'u' }), d), [
    "stack.app.start sources ./.env.example, which sets BACKEND_URL after the kit sets it from stack.mockBackend.env: check that it is the mock's value",
    "stack.app.start sources ./.env.example, which sets SMTP_MOCK after the kit sets it from stack.app.env: check that it is stack.app.env's value",
  ]));
});

test('stack.app.env alone: an unreadable sourced file gets its line', () => {
  withDir({}, (d) => assert.deepEqual(stackEnvWarnings(appCfg('. ./missing.env && npm run dev'), d), ['stack.app.start sources ./missing.env, which could not be read']));
});

test('stack.app.start: a shell comment is ignored, from a # that starts a word to the end of the line', () => {
  for (const start of ["# don't use prod\nFLAG=off npm run dev -- --name 'x'", 'npm run x # it\'s fine\nFLAG=off npm run dev', '# note \\\nFLAG=off npm run dev', 'X=a#b FLAG=off npm run dev'])
    assert.equal(stackEnvWarnings(appCfg(start, { FLAG: 'on' }), tmpdir()).length, 1, start);
  for (const start of ['# FLAG=off\nnpm run dev', 'npm run dev # FLAG=off', 'true;# FLAG=off', 'npm run dev \\\n# FLAG=off', '# x; FLAG=off'])
    assert.deepEqual(stackEnvWarnings(appCfg(start, { FLAG: 'on' }), tmpdir()), [], start);
});

test('stack.app.start: process substitution and redirects are not followed or printed; a path before a redirect still is', () => {
  for (const start of ['source <(FLAG=secret-value cmd)', '. <(FLAG=secret-value cmd)', 'source >(FLAG=secret-value cmd)', 'source <<<"FLAG=secret-value"', '. <<<FLAG=secret-value'])
    assert.deepEqual(stackEnvWarnings(appCfg(start, { FLAG: 'on' }), tmpdir()), [], start);
  withDir({ '.env.example': 'FLAG=1\n' }, (d) => {
    for (const start of ['. ./.env.example<<<"X=secret-value"', '. ./.env.example>/dev/null', '. ./.env.example &>/dev/null']) {
      const out = stackEnvWarnings(appCfg(start, { FLAG: 'on' }), d);
      assert.equal(out.length, 1, start);
      assert.match(out[0], /^stack\.app\.start sources \.\/\.env\.example, which sets FLAG /);
      assert.doesNotMatch(out[0], /secret-value/);
    }
  });
});

test('stack.app.start: cd with 2>&1 still counts, CRLF ends a value, an unbalanced quote does not crash', () => {
  withDir({ '.env.example': 'FLAG=1\n' }, (d) => {
    assert.deepEqual(stackEnvWarnings(appCfg('cd app 2>&1 && . ./.env.example', { FLAG: 'on' }), d), []);
    assert.deepEqual(stackEnvWarnings(appCfg('FLAG=on\r\nnpm run dev', { FLAG: 'on' }), d), []);
    for (const start of ['echo "a; npm run dev', "FLAG=off npm run dev -- --name 'x", '. "./.env.example', '"'])
      assert.doesNotThrow(() => stackEnvWarnings(appCfg(start, { FLAG: 'on' }), d), start);
  });
});
