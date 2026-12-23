import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { fillTemplate as fillWith, parseBlocks, render, lintReportPath, detectProject, nodeVersionWarning, projectNodeWarning, KIT_NODE_MAJOR, nodeMajorFromEngines } from './fill.mjs';
import { envNames } from '../../config.mjs';
import { exampleConfig } from '../../config.test-helper.mjs';

// A git hook exports GIT_* variables that would point the temporary repos these tests create at the outer repo.
for (const k of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_PREFIX']) delete process.env[k];

const COMMIT = 'c'.repeat(40);
const A11Y = 'npx -y github:premium-minds/a11y#$A11Y_COMMIT a11y';
const fillTemplate = (t, c, o = {}) => fillWith(t, c, { commit: COMMIT, ...o });

const template = readFileSync(join(import.meta.dirname, 'github-actions.yml'), 'utf8');

// Minimal configs for the two fixtures of scripts/static/__fixtures__: a React app with Playwright, ESLint and a mock backend;
// and plain HTML with no lint.
const reactPw = {
  stack: { framework: 'react', lint: { tool: 'eslint', config: 'eslint.config.js', command: 'npx eslint -f json -o .a11y/eslint-report.json . || [ $? -eq 1 ]' }, app: { start: 'npm run dev', baseUrl: 'http://localhost:5173' }, mockBackend: { start: 'npm run mock' } },
  flows: [{ id: 'sign-in', priority: 'main', steps: [{ goto: '/login' }, { fill: { label: 'Email' }, valueEnv: 'A11Y_USER' }, { fill: { label: 'Password' }, valueEnv: 'A11Y_PASSWORD' }, { scan: 'home' }] }],
};
const plainHtml = {
  stack: { framework: 'html', lint: { tool: 'none' }, app: { start: 'npx --yes serve . -l 4173', baseUrl: 'http://localhost:4173' } },
  flows: [{ id: 'home', steps: [{ goto: '/index.html' }, { scan: 'home' }] }],
};

// A config the CLI accepts: the kit's example with the test's commit; `stack` and `flows` are filled up to what the schema requires.
const onDisk = (over = {}) => {
  const example = exampleConfig(COMMIT);
  const { stack, flows, ...rest } = over;
  return { ...example, ...rest, ...(stack ? { stack: { e2e: example.stack.e2e, ci: example.stack.ci, ...stack } } : {}),
    ...(flows ? { flows: flows.map((f) => ({ story: 'a story', priority: 'main', ...f })) } : {}) };
};

const stepsOf = (text) => parse(text).jobs.gate.steps;
const runs = (text) => stepsOf(text).map((s) => s.run ?? '').join('\n');

test('React + Playwright fixture: valid YAML, no placeholder left, everything kept', () => {
  const text = fillTemplate(template, reactPw, { project: { nodeVersionFile: '.nvmrc', packageManager: 'npm' } });
  const doc = parse(text);
  assert.doesNotMatch(text, /<[A-Z0-9_]+>/);
  assert.doesNotMatch(text, /a11y:(block|end|else)/);
  assert.deepEqual(doc.jobs.gate.env, { A11Y_COMMIT: COMMIT, A11Y_PASSWORD: '${{ secrets.A11Y_PASSWORD }}', A11Y_USER: '${{ secrets.A11Y_USER }}' });
  const setup = stepsOf(text)[1];
  assert.equal(setup.with['node-version-file'], '.nvmrc');
  assert.equal(setup.with.cache, 'npm');
  const r = runs(text);
  assert.match(r, /npm ci\b/);
  assert.ok(r.includes(`${A11Y} install-browser --with-deps`));
  // The gate starts the mock and the app itself, per data state: the workflow has no step for either.
  assert.doesNotMatch(r, /npm run (mock|dev)|wait-on|Start (app|mock)/);
  assert.doesNotMatch(stepsOf(text).map((x) => x.name ?? '').join('\n'), /Start|App setup/);
  assert.ok(r.includes(`${A11Y} gate --config a11y.config.json --flows main --lint .a11y/eslint-report.json`));
  assert.doesNotMatch(text, /--prefix|skills\/a11y|node .*gate\.mjs/);
  const cache = stepsOf(text).find((s) => s.uses?.startsWith('actions/cache'));
  assert.deepEqual(cache.with, { path: '~/.npm/_npx', key: 'a11y-npx-${{ env.A11Y_COMMIT }}' });
  assert.doesNotMatch(r, /\|\| true/);
  assert.match(r, /-ge 2/);
});

test('plain HTML fixture: no node file, no project install, no mock, no lint; still valid YAML', () => {
  const text = fillTemplate(template, plainHtml, { project: { nodeVersionFile: null, packageManager: null } });
  const doc = parse(text);
  assert.doesNotMatch(text, /<[A-Z0-9_]+>/);
  assert.deepEqual(doc.jobs.gate.env, { A11Y_COMMIT: COMMIT });
  const setup = stepsOf(text)[1];
  assert.deepEqual(setup.with, { 'node-version': 24 });
  const r = runs(text);
  assert.doesNotMatch(r, /npm ci\s*$/m);
  assert.doesNotMatch(r, /npm ci --prefix/);
  assert.doesNotMatch(r, /serve/);
  assert.doesNotMatch(r, /mock|eslint|--lint/);
  assert.doesNotMatch(text, /a11y-mock/);
});

test('no flows: the lint-only gate stays, the browser parts go', () => {
  const text = fillTemplate(template, { stack: { framework: 'react', lint: { tool: 'eslint', command: 'npx eslint -f json -o r.json .' } }, flows: [] }, { project: { nodeVersionFile: null, packageManager: 'npm' } });
  parse(text);
  assert.match(runs(text), /--lint-only --lint r\.json/);
  assert.doesNotMatch(runs(text), /playwright|wait-on/);
});

test('missing pieces are named instead of leaving placeholders', () => {
  assert.throws(() => fillTemplate(template, { stack: { lint: { tool: 'none' } }, flows: [] }), /nothing to gate/);
  assert.throws(() => fillTemplate(template, { stack: { app: {} }, flows: reactPw.flows }), /app\.start/);
});

test('blocks nest and keep the else part when deleted', () => {
  const t = parseBlocks('a\n# a11y:block x\nb\n# a11y:block y\nc\n# a11y:end\n# a11y:else\nd\n# a11y:end\ne');
  assert.deepEqual(render(t, new Set(['x', 'y'])), ['a', 'b', 'c', 'e']);
  assert.deepEqual(render(t, new Set(['x'])), ['a', 'b', 'e']);
  assert.deepEqual(render(t, new Set()), ['a', 'd', 'e']);
  assert.throws(() => parseBlocks('# a11y:block x\n'), /never closed/);
});

test('report path and env names are read from the config', () => {
  assert.equal(lintReportPath('npx eslint -f json -o out/e.json .'), 'out/e.json');
  assert.equal(lintReportPath('npx html-validate -f json . > hv.json'), 'hv.json');
  assert.equal(lintReportPath('npx html-validate -f json=.a11y/hv.json .'), '.a11y/hv.json');
  assert.equal(lintReportPath('npx eslint .'), 'a11y-lint-report.json');
  assert.deepEqual(envNames(reactPw.flows), ['A11Y_PASSWORD', 'A11Y_USER']);
});

const tmp = (files = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'fill-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

test('detectProject reads the node version file and the lockfile', () => {
  assert.deepEqual(detectProject(tmp({ 'package.json': '{}', 'package-lock.json': '{}', '.nvmrc': '20\n' })), { nodeVersionFile: '.nvmrc', packageManager: 'npm' });
  assert.deepEqual(detectProject(tmp({ 'package.json': '{}', 'pnpm-lock.yaml': '', '.node-version': '22' })), { nodeVersionFile: '.node-version', packageManager: 'pnpm' });
  assert.deepEqual(detectProject(tmp({ 'package.json': '{}', 'yarn.lock': '', '.yarnrc.yml': '' })), { nodeVersionFile: null, packageManager: 'yarn' });
  assert.deepEqual(detectProject(tmp({ 'package.json': '{}', 'yarn.lock': '' })), { nodeVersionFile: null, packageManager: 'yarn-classic' });
  assert.deepEqual(detectProject(tmp({ 'index.html': '' })), { nodeVersionFile: null, packageManager: null });
});

test('detectProject stops on a package.json with no lockfile', () => {
  assert.throws(() => detectProject(tmp({ 'package.json': '{}' })), /lockfile/);
});

const pm = (packageManager, nodeVersionFile = null) => fillTemplate(template, reactPw, { project: { nodeVersionFile, packageManager } });

test('npm: setup-node cache npm and npm ci; .node-version is used as the node file', () => {
  const text = pm('npm', '.node-version');
  const setup = stepsOf(text).find((s) => s.uses?.startsWith('actions/setup-node'));
  assert.deepEqual(setup.with, { 'node-version-file': '.node-version', cache: 'npm' });
  assert.match(runs(text), /^npm ci$/m);
  assert.doesNotMatch(text, /pnpm|corepack/);
});

test('pnpm: action-setup before setup-node, frozen lockfile, cache pnpm, node 24 without a node file', () => {
  const text = pm('pnpm');
  const steps = stepsOf(text);
  const i = steps.findIndex((s) => s.uses?.startsWith('pnpm/action-setup'));
  assert.ok(i > 0 && i < steps.findIndex((s) => s.uses?.startsWith('actions/setup-node')));
  const setup = steps.find((s) => s.uses?.startsWith('actions/setup-node'));
  assert.deepEqual(setup.with, { 'node-version': 24, cache: 'pnpm' });
  assert.match(runs(text), /^pnpm install --frozen-lockfile$/m);
  assert.doesNotMatch(runs(text), /^npm ci$/m);
});

test('yarn: corepack enable before setup-node, immutable install, cache yarn', () => {
  const text = pm('yarn', '.nvmrc');
  const steps = stepsOf(text);
  assert.ok(steps.findIndex((s) => s.run === 'corepack enable') < steps.findIndex((s) => s.uses?.startsWith('actions/setup-node')));
  assert.deepEqual(steps.find((s) => s.uses?.startsWith('actions/setup-node')).with, { 'node-version-file': '.nvmrc', cache: 'yarn' });
  assert.match(runs(text), /^yarn install --immutable$/m);
});

test('yarn classic (yarn.lock, no .yarnrc.yml): frozen lockfile, no corepack, cache yarn', () => {
  const text = pm('yarn-classic', '.nvmrc');
  const steps = stepsOf(text);
  assert.ok(!steps.some((s) => s.run === 'corepack enable'));
  assert.deepEqual(steps.find((s) => s.uses?.startsWith('actions/setup-node')).with, { 'node-version-file': '.nvmrc', cache: 'yarn' });
  assert.match(runs(text), /^yarn install --frozen-lockfile$/m);
  assert.doesNotMatch(runs(text), /--immutable/);
});

test('no package.json: no install and no cache', () => {
  const text = pm(null);
  assert.deepEqual(stepsOf(text).find((s) => s.uses?.startsWith('actions/setup-node')).with, { 'node-version': 24 });
  assert.doesNotMatch(runs(text), /^(npm ci|pnpm install --frozen-lockfile|yarn install --immutable)$/m);
});

test('PHP project (Laravel): stack.app.setup and start are the gate\'s to run, not workflow steps', () => {
  const laravel = {
    stack: { framework: 'laravel', lint: { tool: 'eslint', command: 'npx eslint -c eslint.a11y.config.mjs -f json -o r.json .' },
      app: { start: 'php artisan serve --port 8000', baseUrl: 'http://localhost:8000', setup: ['composer install --no-interaction', 'php artisan migrate --force'] } },
    flows: [{ id: 'home', steps: [{ goto: '/' }, { scan: 'home' }] }],
  };
  const text = fillTemplate(template, laravel, { project: { nodeVersionFile: null, packageManager: 'npm' } });
  assert.doesNotMatch(text, /<[A-Z0-9_]+>/);
  assert.doesNotMatch(runs(text), /composer|artisan/);
  assert.match(runs(text), /a11y gate .*--flows main/);
});

test('walking needs stack.app.start and baseUrl: the gate starts the app in CI', () => {
  const cfg = { stack: { app: { baseUrl: 'http://localhost:1' } }, flows: [{ id: 'h', steps: [{ goto: '/' }, { scan: 'h' }] }] };
  assert.throws(() => fillTemplate(template, cfg, { project: proj }), /stack\.app\.start/);
});

test('the artifact step uploads hidden files: `.a11y/` starts with a dot and v4 skips them by default', () => {
  const text = fillTemplate(template, reactPw, { project: { nodeVersionFile: null, packageManager: 'npm' } });
  const upload = stepsOf(text).find((s) => s.uses?.startsWith('actions/upload-artifact'));
  assert.equal(upload.with['include-hidden-files'], true);
});

const proj = { nodeVersionFile: null, packageManager: 'npm' };
const light = (extra = {}, gate) => ({ ...reactPw, triage: { track: 'Light' }, ...(gate ? { gate } : {}), ...extra });

test('Light with flows: lint-only gate, no walk block; lightOnPhp "walk" brings the walk back', () => {
  const text = fillTemplate(template, light(), { project: proj });
  assert.match(runs(text), /--lint-only/);
  assert.doesNotMatch(runs(text), /playwright|wait-on|npm run mock/);
  const walk = fillTemplate(template, light({}, { lightOnPhp: 'walk' }), { project: proj });
  assert.match(runs(walk), /install-browser/);
  assert.match(runs(walk), /--flows main/);
  for (const choice of ['pest', 'none']) {
    const cfg = { ...light({}, { lightOnPhp: choice }), stack: { ...reactPw.stack, lint: { tool: 'none' } } };
    assert.throws(() => fillTemplate(template, cfg, { project: proj }), /nothing to gate/);
  }
});

test('html-validate lint goes through the pinned CLI; no kit install, no playwright without a walk', () => {
  const cfg = { stack: { framework: 'html', lint: { tool: 'html-validate', command: '<a11y> html-validate -c .htmlvalidate.a11y.json -f json . > hv.json' } }, flows: [] };
  const text = fillTemplate(template, cfg, { project: { nodeVersionFile: null, packageManager: null } });
  assert.doesNotMatch(text, /npm ci --prefix|<[A-Z0-9_]+>/);
  assert.ok(runs(text).includes(`${A11Y} html-validate -c .htmlvalidate.a11y.json`));
  assert.doesNotMatch(runs(text), /playwright|install-browser/);
  assert.ok(runs(text).includes(`${A11Y} gate --config a11y.config.json --lint-only --lint hv.json`));
});

test('the commit is required, and must be a full sha', () => {
  assert.throws(() => fillWith(template, reactPw, { project: proj }), /kit\.commit/);
  assert.throws(() => fillWith(template, reactPw, { project: proj, commit: 'abc123' }), /commit/);
});

test('plain HTML fill: html-validate lint, then walk and gate through the CLI', () => {
  const cfg = { ...plainHtml, stack: { ...plainHtml.stack, lint: { tool: 'html-validate', command: '<a11y> html-validate -c .htmlvalidate.a11y.json -f json=.a11y/html-validate-report.json public' } } };
  const text = fillTemplate(template, cfg, { project: { nodeVersionFile: null, packageManager: null } });
  parse(text);
  assert.doesNotMatch(text, /<[A-Z0-9_]+>/);
  assert.match(runs(text), /--lint \.a11y\/html-validate-report\.json/);
  assert.ok(text.indexOf('install-browser') < text.indexOf('gate --config'));
});

test('pull requests fetch the base branch and the gate gets --base-ref origin/<base>', () => {
  const text = fillTemplate(template, reactPw, { project: proj });
  const steps = stepsOf(text);
  const fetch = steps.find((s) => /git fetch --depth=1 origin/.test(s.run ?? ''));
  assert.equal(fetch.if, "github.event_name == 'pull_request'");
  assert.match(fetch.run, /github\.base_ref/);
  const gate = steps.find((s) => / gate --config/.test(s.run ?? ''));
  assert.match(gate.env.BASE_REF, /origin\/\{0\}.*github\.base_ref/);
  assert.match(gate.run, /--base-ref "\$BASE_REF"/);
  assert.ok(steps.indexOf(fetch) < steps.indexOf(gate));
  const lintOnly = fillTemplate(template, { stack: { lint: { tool: 'eslint', command: 'npx eslint -f json -o r.json .' } }, flows: [] }, { project: proj });
  assert.match(runs(lintOnly), /--lint-only.*--base-ref/s);
});

test('CLI: prints by default, --write saves, an existing file needs --force', () => {
  const dir = tmp({ 'a11y.config.json': JSON.stringify(onDisk(plainHtml)) });
  const run = (...a) => spawnSync(process.execPath, [join(import.meta.dirname, 'fill.mjs'), '--config', join(dir, 'a11y.config.json'), ...a], { encoding: 'utf8' });
  const out = join(dir, '.github', 'workflows', 'a11y.yml');
  const shown = run();
  assert.equal(shown.status, 0);
  assert.match(shown.stdout, /name: a11y/);
  assert.equal(existsSync(out), false);
  assert.equal(run('--write', '--out', out).status, 0);
  assert.equal(existsSync(out), true);
  const again = run('--write', '--out', out);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /--force/);
  assert.equal(run('--write', '--force', '--out', out).status, 0);
});

test('lintReportPath: formatter lists, --formatter and quoted paths', () => {
  assert.equal(lintReportPath('npx html-validate -f text,json=out.json .'), 'out.json');
  assert.equal(lintReportPath('npx html-validate --formatter json=out.json .'), 'out.json');
  assert.equal(lintReportPath('npx html-validate --formatter=json="my out.json" .'), 'my out.json');
  assert.equal(lintReportPath('npx eslint -f json -o "out dir/e.json" .'), 'out dir/e.json');
  assert.equal(lintReportPath("npx eslint -f json > 'e.json'"), 'e.json');
});

const monoProject = { nodeVersionFile: '.nvmrc', packageManager: 'pnpm' };

test('subfolder: working directory, path filter, and the inputs that ignore it are prefixed', () => {
  const text = fillTemplate(template, reactPw, { project: monoProject, projectPath: 'apps/web' });
  const doc = parse(text);
  assert.deepEqual(doc.on.pull_request.paths, ['apps/web/**']);
  assert.equal(doc.defaults.run['working-directory'], 'apps/web');
  const steps = doc.jobs.gate.steps;
  const node = steps.find((s) => s.uses?.startsWith('actions/setup-node'));
  assert.equal(node.with['node-version-file'], 'apps/web/.nvmrc');
  assert.equal(node.with['cache-dependency-path'], 'apps/web/pnpm-lock.yaml');
  assert.equal(steps.find((s) => s.uses?.startsWith('pnpm/action-setup')).with.package_json_file, 'apps/web/package.json');
  const art = steps.find((s) => s.uses?.startsWith('actions/upload-artifact')).with.path.split('\n').filter(Boolean);
  assert.deepEqual(art, ['apps/web/.a11y/', 'apps/web/.a11y/eslint-report.json']);
  assert.match(runs(text), /--lint \.a11y\/eslint-report\.json/);
});

test('root case: no subfolder blocks (no defaults, no paths, no prefix)', () => {
  const text = fillTemplate(template, reactPw, { project: monoProject, projectPath: '' });
  const doc = parse(text);
  assert.equal(doc.defaults, undefined);
  assert.equal(doc.on.pull_request, null);
  assert.doesNotMatch(text, /cache-dependency-path|package_json_file|apps\//);
  assert.match(text, /^ {12}\.a11y\/$/m);
});

test('CLI in a monorepo: writes <git root>/.github/workflows/a11y-<folder>.yml; at the root keeps a11y.yml', () => {
  const root = mkdtempSync(join(tmpdir(), 'a11y-mono-'));
  spawnSync('git', ['init', '-q', root]);
  const proj = join(root, 'apps', 'web');
  mkdirSync(proj, { recursive: true });
  writeFileSync(join(proj, 'a11y.config.json'), JSON.stringify(onDisk(plainHtml)));
  const fill = join(import.meta.dirname, 'fill.mjs');
  const run = (cwd, ...a) => spawnSync(process.execPath, [fill, '--config', join(cwd, 'a11y.config.json'), '--write', ...a], { encoding: 'utf8', cwd });
  assert.equal(run(proj).status, 0);
  const file = join(root, '.github', 'workflows', 'a11y-apps-web.yml');
  assert.equal(parse(readFileSync(file, 'utf8')).defaults.run['working-directory'], 'apps/web');
  assert.equal(existsSync(join(proj, '.github')), false);
  writeFileSync(join(root, 'a11y.config.json'), JSON.stringify(onDisk(plainHtml)));
  assert.equal(run(root).status, 0);
  assert.equal(existsSync(join(root, '.github', 'workflows', 'a11y.yml')), true);
});

test('the commit is written once: the job env; cache key, <a11y> and the lint command use it', () => {
  const cfg = { stack: { framework: 'html', lint: { tool: 'html-validate', command: '<a11y> html-validate -f json=r.json .' } }, flows: [] };
  const text = fillTemplate(template, cfg, { project: { nodeVersionFile: null, packageManager: null } });
  assert.equal(text.split(COMMIT).length - 1, 1);
});

test('main reads kit.commit from the config; --commit is gone; a short sha is refused', () => {
  const d = mkdtempSync(join(tmpdir(), 'a11y-fill-'));
  const cfg = join(d, 'a11y.config.json');
  const write = (kit) => writeFileSync(cfg, JSON.stringify(kit ? onDisk({ kit }) : (({ kit: _, ...rest }) => rest)(onDisk())));
  const fill = (...a) => spawnSync(process.execPath, [join(import.meta.dirname, 'fill.mjs'), '--config', cfg, ...a], { encoding: 'utf8' });
  write({ commit: COMMIT });
  assert.match(fill().stdout, new RegExp(`A11Y_COMMIT: ${COMMIT}`));
  assert.notEqual(fill('--commit', 'd'.repeat(40)).status, 0); // the pin lives only in kit.commit
  write({ commit: 'abc' });
  const short = fill();
  assert.notEqual(short.status, 0);
  assert.match(short.stderr, /\/kit\/commit/);
  write(null);
  assert.notEqual(fill().status, 0);
});

test('main stops with exit 1 on an invalid config and lists every problem', () => {
  const d = mkdtempSync(join(tmpdir(), 'a11y-fill-'));
  const cfg = join(d, 'a11y.config.json');
  writeFileSync(cfg, JSON.stringify(onDisk({ password: 'x', stack: { framework: 'react', lint: { tool: 'eslint' } } })));
  const r = spawnSync(process.execPath, [join(import.meta.dirname, 'fill.mjs'), '--config', cfg], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /password/);
  assert.match(r.stderr, /command/);
});

test('kit.source is used for <A11Y> and <a11y> in the lint command', () => {
  const source = 'git+ssh://git@git.example.com/team/a11y.git';
  const config = { ...reactPw, kit: { source }, stack: { ...reactPw.stack, lint: { ...reactPw.stack.lint, command: '<a11y> html-validate -f json=r.json .' } } };
  const out = fillTemplate(template, { ...exampleConfig(), ...config });
  assert.ok(out.includes(`npx -y ${source}#$A11Y_COMMIT a11y`));
  assert.ok(!out.includes('github:premium-minds/a11y'));
});

test('nodeVersionWarning: warns for a major below 24, in the forms a version file uses', () => {
  for (const [text, major] of [['20\n', '20'], ['v22.11.0', '22'], ['22.x', '22'], ['  18.20.4  \n', '18'], ['v23', '23']]) {
    const w = nodeVersionWarning('.nvmrc', text);
    assert.match(w, new RegExp(`^\\.nvmrc says Node ${major}; the kit needs Node 24 or later`));
    assert.match(w, /Raise \.nvmrc to 24/);
  }
});

test('nodeVersionWarning: silent for 24 or later, aliases and anything unparseable', () => {
  for (const text of ['24', 'v24.1.0', '25.x', '100', 'lts/*', 'lts/krypton', 'node', 'latest', '', 'banana']) assert.equal(nodeVersionWarning('.nvmrc', text), null, text);
});

test('main warns on stderr when the project pins a Node below 24, and still prints the workflow', () => {
  const dir = tmp({ 'package.json': '{}', 'package-lock.json': '{}', '.nvmrc': '20\n', 'a11y.config.json': JSON.stringify(onDisk({ kit: { commit: COMMIT } })) });
  const run = () => spawnSync(process.execPath, [join(import.meta.dirname, 'fill.mjs'), '--config', join(dir, 'a11y.config.json')], { encoding: 'utf8' });
  const r = run();
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^a11y ci: \.nvmrc says Node 20; the kit needs Node 24 or later/);
  assert.doesNotMatch(r.stdout, /says Node/);
  assert.match(r.stdout, /node-version-file: \.nvmrc/);
  writeFileSync(join(dir, '.nvmrc'), '24\n');
  assert.equal(run().stderr, '');
});

test('nodeVersionWarning: reads the first line that is not empty or a comment (CRLF, BOM)', () => {
  for (const [text, major] of [['20\r\n', '20'], ['# x\n20', '20'], ['20\n# c', '20'], ['\ufeff\r\n# c\r\n\r\n  22  \r\n', '22']]) {
    assert.match(nodeVersionWarning('.nvmrc', text), new RegExp(`says Node ${major};`), JSON.stringify(text));
  }
  assert.equal(nodeVersionWarning('.nvmrc', '# 20\n24\n'), null);
  assert.equal(nodeVersionWarning('.nvmrc', '# only a comment\n'), null);
});

test('nodeVersionWarning: old LTS codenames and ^ / ~ ranges warn; newer codenames, lts/* and >= do not', () => {
  assert.match(nodeVersionWarning('.nvmrc', 'lts/iron'), /says Node 20;/);
  assert.match(nodeVersionWarning('.nvmrc', 'LTS/Jod\n'), /says Node 22;/);
  assert.match(nodeVersionWarning('.nvmrc', '^20'), /says Node 20;/);
  assert.match(nodeVersionWarning('.nvmrc', '~20.11'), /says Node 20;/);
  for (const text of ['lts/krypton', 'lts/*', 'lts/unknown', 'node', '>=20', '^24', '~24.1']) assert.equal(nodeVersionWarning('.nvmrc', text), null, text);
});

test('projectNodeWarning: no file, or a file that cannot be read, gives no warning', () => {
  assert.equal(projectNodeWarning(tmp(), null), null);
  const dir = tmp();
  mkdirSync(join(dir, '.nvmrc'));
  assert.equal(projectNodeWarning(dir, '.nvmrc'), null);
  assert.equal(projectNodeWarning(dir, 'missing'), null);
});

test('main: an unreadable .nvmrc (a directory) still exits 0 with no warning; .node-version names itself in the warning', () => {
  const dir = tmp({ 'package.json': '{}', 'package-lock.json': '{}', 'a11y.config.json': JSON.stringify(onDisk({ kit: { commit: COMMIT } })) });
  mkdirSync(join(dir, '.nvmrc'));
  const run = () => spawnSync(process.execPath, [join(import.meta.dirname, 'fill.mjs'), '--config', join(dir, 'a11y.config.json')], { encoding: 'utf8' });
  const bad = run();
  assert.equal(bad.status, 0);
  assert.equal(bad.stderr, '');
  assert.match(bad.stdout, /node-version-file: \.nvmrc/);
  const dir2 = tmp({ 'package.json': '{}', 'package-lock.json': '{}', '.node-version': 'lts/iron\n', 'a11y.config.json': JSON.stringify(onDisk({ kit: { commit: COMMIT } })) });
  const r = spawnSync(process.execPath, [join(import.meta.dirname, 'fill.mjs'), '--config', join(dir2, 'a11y.config.json')], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^a11y ci: \.node-version says Node 20; .*Raise \.node-version to 24/);
});

// The minimum Node is written once, in package.json engines.node; the template is filled from it and the kit's own CI is tied to it by this test.
const enginesMajor = Number(/^>=(\d+)$/.exec(JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'package.json'), 'utf8')).engines.node)?.[1]);

test('the Node minimum comes from package.json engines.node', () => {
  assert.ok(Number.isInteger(enginesMajor));
  assert.equal(KIT_NODE_MAJOR, enginesMajor);
  assert.match(template, /node-version: <NODE_MAJOR>/);
  assert.doesNotMatch(template, /node-version: \d/);
});

test("the kit's own CI uses the Node minimum from engines.node", () => {
  const ci = parse(readFileSync(join(import.meta.dirname, '..', '..', '..', '.github', 'workflows', 'test.yml'), 'utf8'));
  const versions = Object.values(ci.jobs).flatMap((j) => j.steps ?? []).filter((s) => s.uses?.startsWith('actions/setup-node')).map((s) => s.with['node-version']);
  assert.ok(versions.length > 0);
  for (const v of versions) assert.equal(v, enginesMajor);
});

test('nodeMajorFromEngines accepts only ">=N"', () => {
  assert.equal(nodeMajorFromEngines('>=24'), 24);
  for (const bad of ['^24', '>=24.1', '>= 24', undefined]) {
    assert.throws(() => nodeMajorFromEngines(bad), (e) => e.message.includes(`engines.node is ${JSON.stringify(bad)}`), String(bad));
  }
});

// Prose that states the current minimum, tied to engines.node. docs/decisions.md is a dated log and is left out on purpose: a bump gets a new entry.
test('every current-state Node minimum in the docs and skill names the engines major', () => {
  const root = join(import.meta.dirname, '..', '..', '..');
  const patterns = [/\bNode (\d+)\b/g, /node-version: (\d+)/g, /Node is below (\d+)/g, /major below (\d+)/g];
  const files = ['README.md', 'scripts/gate/README.md', 'skills/a11y/SKILL.md', 'skills/a11y/modes/setup.md', 'skills/a11y/modes/gate.md'];
  for (const f of files) {
    const text = readFileSync(join(root, f), 'utf8');
    const found = patterns.flatMap((re) => [...text.matchAll(re)].map((m) => Number(m[1])));
    assert.ok(found.length > 0, `${f} states no Node minimum: drop it from this list`);
    for (const n of found) assert.equal(n, enginesMajor, `${f} says ${n}, engines.node says ${enginesMajor}`);
  }
});

// The env block follows the gate: when walking, the main flows, the setup flows they run after, and stack.app.secretEnv; never stack.app.env.
test('workflow env block: main flows + their setup chain + secretEnv; not other flows, not app.env values', () => {
  const step = (valueEnv) => ({ fill: { label: 'x' }, valueEnv });
  const cfg = { ...reactPw, stack: { ...reactPw.stack, app: { ...reactPw.stack.app, env: { PLAIN: 'value' }, secretEnv: ['APP_SECRET'] } }, flows: [
    { id: 'login', priority: 'secondary', steps: [step('SETUP_USER')] },
    { id: 'main-flow', priority: 'main', after: 'login', steps: [step('MAIN_PASSWORD')] },
    { id: 'other', priority: 'secondary', steps: [step('OTHER_SECRET')] },
  ] };
  const env = parse(fillTemplate(template, cfg, { project: { nodeVersionFile: null, packageManager: 'npm' } })).jobs.gate.env;
  assert.deepEqual(env, { A11Y_COMMIT: COMMIT, APP_SECRET: '${{ secrets.APP_SECRET }}', MAIN_PASSWORD: '${{ secrets.MAIN_PASSWORD }}', SETUP_USER: '${{ secrets.SETUP_USER }}' });
});

test('workflow env block: a lint-only gate (no flows to walk, or Light) lists no secrets, not even secretEnv', () => {
  const withFlows = { ...reactPw, stack: { ...reactPw.stack, app: { ...reactPw.stack.app, secretEnv: ['APP_SECRET'] } }, triage: { track: 'Light' } };
  const env = parse(fillTemplate(template, withFlows, { project: { nodeVersionFile: null, packageManager: 'npm' } })).jobs.gate.env;
  assert.deepEqual(env, { A11Y_COMMIT: COMMIT });
});

test('workflow env block: secretEnv alone (flows with no fill steps) still lists the app secrets', () => {
  const cfg = { ...plainHtml, stack: { ...plainHtml.stack, app: { ...plainHtml.stack.app, secretEnv: ['APP_SECRET'] } } };
  assert.deepEqual(parse(fillTemplate(template, cfg, { project: { nodeVersionFile: null, packageManager: null } })).jobs.gate.env, { A11Y_COMMIT: COMMIT, APP_SECRET: '${{ secrets.APP_SECRET }}' });
});
