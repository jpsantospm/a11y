import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { fillTemplate, parseBlocks, render, lintReportPath, envNames, detectProject, defaultSkillPath } from './fill.mjs';

const template = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'github-actions.yml'), 'utf8');

// Minimal configs for the two fixtures of scripts/static/__fixtures__: a React app with Playwright, ESLint and a mock backend;
// and plain HTML with no lint.
const reactPw = {
  stack: { framework: 'react', lint: { tool: 'eslint', config: 'eslint.config.js', command: 'npx eslint -f json -o .a11y/eslint-report.json . || [ $? -eq 1 ]' }, app: { start: 'npm run dev', baseUrl: 'http://localhost:5173' }, mockBackend: { start: 'npm run mock' } },
  flows: [{ id: 'sign-in', steps: [{ goto: '/login' }, { fill: { label: 'Email' }, valueEnv: 'A11Y_USER' }, { fill: { label: 'Password' }, valueEnv: 'A11Y_PASSWORD' }, { scan: 'home' }] }],
};
const plainHtml = {
  stack: { framework: 'html', lint: { tool: 'none' }, app: { start: 'npx --yes serve . -l 4173', baseUrl: 'http://localhost:4173' } },
  flows: [{ id: 'home', steps: [{ goto: '/index.html' }, { scan: 'home' }] }],
};

const stepsOf = (text) => parse(text).jobs.gate.steps;
const runs = (text) => stepsOf(text).map((s) => s.run ?? '').join('\n');

test('React + Playwright fixture: valid YAML, no placeholder left, everything kept', () => {
  const text = fillTemplate(template, reactPw, { project: { nodeVersionFile: '.nvmrc', packageManager: 'npm' } });
  const doc = parse(text);
  assert.doesNotMatch(text, /<[A-Z_]+>/);
  assert.doesNotMatch(text, /a11y:(block|end|else)/);
  assert.deepEqual(doc.jobs.gate.env, { A11Y_PASSWORD: '${{ secrets.A11Y_PASSWORD }}', A11Y_USER: '${{ secrets.A11Y_USER }}' });
  const setup = stepsOf(text)[1];
  assert.equal(setup.with['node-version-file'], '.nvmrc');
  assert.equal(setup.with.cache, 'npm');
  const r = runs(text);
  assert.match(r, /npm ci\b/);
  assert.match(r, /npx --prefix \.agents\/skills\/a11y playwright install --with-deps chromium/);
  assert.match(r, /npm run mock/);
  assert.match(r, /wait-on@8 --timeout 120000 http:\/\/localhost:5173/);
  assert.match(r, /gate\.mjs --config a11y\.config\.json --flows main --lint \.a11y\/eslint-report\.json/);
  assert.doesNotMatch(r, /\|\| true/);
  assert.match(r, /-ge 2/);
});

test('plain HTML fixture: no node file, no project install, no mock, no lint; still valid YAML', () => {
  const text = fillTemplate(template, plainHtml, { skillPath: '.agents/a11y', project: { nodeVersionFile: null, packageManager: null } });
  const doc = parse(text);
  assert.doesNotMatch(text, /<[A-Z_]+>/);
  assert.equal(doc.jobs.gate.env, undefined);
  const setup = stepsOf(text)[1];
  assert.deepEqual(setup.with, { 'node-version': 20 });
  const r = runs(text);
  assert.doesNotMatch(r, /npm ci\s*$/m);
  assert.match(r, /npm ci --prefix \.agents\/a11y/);
  assert.match(r, /npx --yes serve \. -l 4173/);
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
  assert.throws(() => fillTemplate(template, { stack: { lint: { tool: 'eslint' } }, flows: [] }), /lint\.command/);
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
  assert.deepEqual(envNames(reactPw), ['A11Y_PASSWORD', 'A11Y_USER']);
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

test('the kit path is derived from where the kit sits relative to the config folder', () => {
  assert.equal(defaultSkillPath('/p', '/p/.agents/skills/a11y'), '.agents/skills/a11y');
  assert.equal(defaultSkillPath('/p/app', '/p/app/tools/kit'), 'tools/kit');
  assert.throws(() => defaultSkillPath('/p', '/elsewhere/a11y'), /--skill-path/);
});

const pm = (packageManager, nodeVersionFile = null) => fillTemplate(template, reactPw, { project: { nodeVersionFile, packageManager } });

test('npm: setup-node cache npm and npm ci; .node-version is used as the node file', () => {
  const text = pm('npm', '.node-version');
  const setup = stepsOf(text).find((s) => s.uses?.startsWith('actions/setup-node'));
  assert.deepEqual(setup.with, { 'node-version-file': '.node-version', cache: 'npm' });
  assert.match(runs(text), /^npm ci$/m);
  assert.doesNotMatch(text, /pnpm|corepack/);
});

test('pnpm: action-setup before setup-node, frozen lockfile, cache pnpm, node 20 without a node file', () => {
  const text = pm('pnpm');
  const steps = stepsOf(text);
  const i = steps.findIndex((s) => s.uses?.startsWith('pnpm/action-setup'));
  assert.ok(i > 0 && i < steps.findIndex((s) => s.uses?.startsWith('actions/setup-node')));
  const setup = steps.find((s) => s.uses?.startsWith('actions/setup-node'));
  assert.deepEqual(setup.with, { 'node-version': 20, cache: 'pnpm' });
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
  assert.deepEqual(stepsOf(text).find((s) => s.uses?.startsWith('actions/setup-node')).with, { 'node-version': 20 });
  assert.doesNotMatch(runs(text), /^(npm ci|pnpm install --frozen-lockfile|yarn install --immutable)$/m);
});

test('PHP project (Laravel): app-setup commands run after the installs and before the app starts', () => {
  const laravel = {
    stack: { framework: 'laravel', lint: { tool: 'eslint', command: 'npx eslint -c eslint.a11y.config.mjs -f json -o r.json .' },
      app: { start: 'php artisan serve --port 8000', baseUrl: 'http://localhost:8000', setup: ['composer install --no-interaction', 'cp .env.example .env', 'php artisan key:generate', 'php artisan migrate --force', 'npm ci && npm run build'] } },
    flows: [{ id: 'home', steps: [{ goto: '/' }, { scan: 'home' }] }],
  };
  const text = fillTemplate(template, laravel, { project: { nodeVersionFile: null, packageManager: 'npm' } });
  assert.doesNotMatch(text, /<[A-Z_]+>/);
  const steps = stepsOf(text);
  const at = steps.findIndex((s) => /composer install/.test(s.run ?? ''));
  assert.ok(at > steps.findIndex((s) => s.run === 'npm ci'));
  assert.ok(at < steps.findIndex((s) => /php artisan serve/.test(s.run ?? '')));
  assert.deepEqual(steps[at].run.trim().split('\n'), laravel.stack.app.setup);
});

test('no stack.app.setup: the app-setup block is removed', () => {
  assert.doesNotMatch(fillTemplate(template, reactPw, { project: { nodeVersionFile: null, packageManager: 'npm' } }), /App setup/);
});

test('the artifact step uploads hidden files: `.a11y/` and the app log start with a dot and v4 skips them by default', () => {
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
  assert.match(runs(walk), /playwright install/);
  assert.match(runs(walk), /--flows main/);
  for (const choice of ['pest', 'none']) {
    const cfg = { ...light({}, { lightOnPhp: choice }), stack: { ...reactPw.stack, lint: { tool: 'none' } } };
    assert.throws(() => fillTemplate(template, cfg, { project: proj }), /nothing to gate/);
  }
});

test('the kit install runs before the lint step when the lint command uses --prefix, even with no walk', () => {
  const cfg = { stack: { framework: 'html', lint: { tool: 'html-validate', command: 'npx --prefix .agents/skills/a11y html-validate -c .htmlvalidate.a11y.json -f json . > hv.json' } }, flows: [] };
  const text = fillTemplate(template, cfg, { project: { nodeVersionFile: null, packageManager: null } });
  const steps = stepsOf(text);
  const kit = steps.findIndex((s) => /npm ci --prefix \.agents\/skills\/a11y/.test(s.run ?? ''));
  assert.ok(kit >= 0 && kit < steps.findIndex((s) => /html-validate/.test(s.run ?? '')));
  assert.equal(steps.filter((s) => /npm ci --prefix/.test(s.run ?? '')).length, 1);
  assert.doesNotMatch(runs(text), /playwright/);
  // ESLint in the project (no --prefix) and no walk: no kit install at all.
  const eslintOnly = fillTemplate(template, { stack: { lint: { tool: 'eslint', command: 'npx eslint -f json -o r.json .' } }, flows: [] }, { project: proj });
  assert.doesNotMatch(runs(eslintOnly), /npm ci --prefix/);
  // Walk case: still one kit install, before the lint step.
  const both = fillTemplate(template, { ...cfg, flows: plainHtml.flows, stack: { ...cfg.stack, app: plainHtml.stack.app } }, { project: proj });
  assert.equal(stepsOf(both).filter((s) => /npm ci --prefix/.test(s.run ?? '')).length, 1);
});

test('plain HTML fill: html-validate lint with the kit install first, then walk and gate', () => {
  const cfg = { ...plainHtml, stack: { ...plainHtml.stack, lint: { tool: 'html-validate', command: 'npx --prefix .agents/skills/a11y html-validate -c .htmlvalidate.a11y.json -f json=.a11y/html-validate-report.json public' } } };
  const text = fillTemplate(template, cfg, { skillPath: '.agents/skills/a11y', project: { nodeVersionFile: null, packageManager: null } });
  parse(text);
  assert.doesNotMatch(text, /<[A-Z_]+>/);
  assert.match(runs(text), /--lint \.a11y\/html-validate-report\.json/);
  assert.ok(text.indexOf('npm ci --prefix') < text.indexOf('html-validate -c'));
});

test('pull requests fetch the base branch and the gate gets --base-ref origin/<base>', () => {
  const text = fillTemplate(template, reactPw, { project: proj });
  const steps = stepsOf(text);
  const fetch = steps.find((s) => /git fetch --depth=1 origin/.test(s.run ?? ''));
  assert.equal(fetch.if, "github.event_name == 'pull_request'");
  assert.match(fetch.run, /github\.base_ref/);
  const gate = steps.find((s) => /gate\.mjs/.test(s.run ?? ''));
  assert.match(gate.env.BASE_REF, /origin\/\{0\}.*github\.base_ref/);
  assert.match(gate.run, /--base-ref "\$BASE_REF"/);
  assert.ok(steps.indexOf(fetch) < steps.indexOf(gate));
  const lintOnly = fillTemplate(template, { stack: { lint: { tool: 'eslint', command: 'npx eslint -f json -o r.json .' } }, flows: [] }, { project: proj });
  assert.match(runs(lintOnly), /--lint-only.*--base-ref/s);
});

test('CLI: prints by default, --write saves, an existing file needs --force', () => {
  const dir = tmp({ 'a11y.config.json': JSON.stringify(plainHtml) });
  const run = (...a) => spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'fill.mjs'), '--config', join(dir, 'a11y.config.json'), '--skill-path', '.agents/a11y', ...a], { encoding: 'utf8' });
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
  const text = fillTemplate(template, reactPw, { skillPath: '../.agents/a11y', project: monoProject, projectPath: 'apps/web' });
  const doc = parse(text);
  assert.deepEqual(doc.on.pull_request.paths, ['apps/web/**']);
  assert.equal(doc.defaults.run['working-directory'], 'apps/web');
  const steps = doc.jobs.gate.steps;
  const node = steps.find((s) => s.uses?.startsWith('actions/setup-node'));
  assert.equal(node.with['node-version-file'], 'apps/web/.nvmrc');
  assert.equal(node.with['cache-dependency-path'], 'apps/web/pnpm-lock.yaml');
  assert.equal(steps.find((s) => s.uses?.startsWith('pnpm/action-setup')).with.package_json_file, 'apps/web/package.json');
  const art = steps.find((s) => s.uses?.startsWith('actions/upload-artifact')).with.path.split('\n').filter(Boolean);
  assert.deepEqual(art, ['apps/web/.a11y/', 'apps/web/.a11y/eslint-report.json', 'apps/web/.a11y-app.log', 'apps/web/.a11y-mock.log']);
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
  writeFileSync(join(proj, 'a11y.config.json'), JSON.stringify(plainHtml));
  const fill = join(dirname(fileURLToPath(import.meta.url)), 'fill.mjs');
  const run = (cwd, ...a) => spawnSync(process.execPath, [fill, '--config', join(cwd, 'a11y.config.json'), '--skill-path', '.agents/a11y', '--write', ...a], { encoding: 'utf8', cwd });
  assert.equal(run(proj).status, 0);
  const file = join(root, '.github', 'workflows', 'a11y-apps-web.yml');
  assert.equal(parse(readFileSync(file, 'utf8')).defaults.run['working-directory'], 'apps/web');
  assert.equal(existsSync(join(proj, '.github')), false);
  writeFileSync(join(root, 'a11y.config.json'), JSON.stringify(plainHtml));
  assert.equal(run(root).status, 0);
  assert.equal(existsSync(join(root, '.github', 'workflows', 'a11y.yml')), true);
});
