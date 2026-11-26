import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { fillTemplate, parseBlocks, render, lintReportPath, envNames, detectProject, defaultSkillPath } from './fill.mjs';

const template = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'github-actions.yml'), 'utf8');

// Minimal configs for the two fixtures of scripts/static/__fixtures__: a React app with Playwright, ESLint and a mock backend;
// and plain HTML with no lint.
const reactPw = {
  stack: { framework: 'react', lint: { tool: 'eslint', config: 'eslint.config.js', command: 'npx eslint -f json -o eslint-report.json . || [ $? -eq 1 ]' }, app: { start: 'npm run dev', baseUrl: 'http://localhost:5173' }, mockBackend: { start: 'npm run mock' } },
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
  assert.match(r, /gate\.mjs --config a11y\.config\.json --flows main --lint eslint-report\.json/);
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
