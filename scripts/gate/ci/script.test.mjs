import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync, chmodSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fillScript as fillWith, fillTemplate, parseBlocks, render, KIT_NODE_MAJOR } from './fill.mjs';
import { exampleConfig } from '../../config.test-helper.mjs';

// A git hook exports GIT_* variables that would point the temporary repos these tests create at the outer repo.
for (const k of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_PREFIX']) delete process.env[k];

const COMMIT = 'c'.repeat(40);
const A11Y = 'npx -y github:jpsantospm/a11y#$A11Y_COMMIT a11y';
const fillScript = (c, o = {}) => fillWith(readFileSync(join(import.meta.dirname, 'a11y-gate.sh'), 'utf8'), c, { commit: COMMIT, ...o });
const workflowTemplate = readFileSync(join(import.meta.dirname, 'github-actions.yml'), 'utf8');
const A11Y_RE = A11Y.replace(/[$]/g, '\\$');
const npm = { nodeVersionFile: null, packageManager: 'npm' };

const walkConfig = {
  stack: { framework: 'react', lint: { tool: 'eslint', command: 'npx eslint -f json -o .a11y/eslint-report.json .' }, app: { start: 'npm run dev', baseUrl: 'http://localhost:5173' } },
  flows: [{ id: 'sign-in', priority: 'main', steps: [{ goto: '/login' }, { fill: { label: 'Email' }, valueEnv: 'A11Y_USER' }, { fill: { label: 'Password' }, valueEnv: 'A11Y_PASSWORD' }, { scan: 'home' }] }],
};
const lintOnlyConfig = { stack: { lint: { tool: 'eslint', command: 'npx eslint -f json -o r.json .' } }, flows: [] };

test('walk + lint + env: every step, in order, filled from the workflow values', () => {
  const text = fillScript(walkConfig, { project: npm });
  assert.match(text, /^#!\/usr\/bin\/env bash\n/);
  assert.doesNotMatch(text, /<[A-Z0-9_]+>|a11y:(block|end|else)/);
  assert.match(text, /^A11Y_COMMIT=c{40}$/m);
  assert.equal(text.split(COMMIT).length - 1, 1);
  assert.match(text, /^set -euo pipefail$/m);
  assert.match(text, /for name in A11Y_PASSWORD A11Y_USER; do/);
  assert.doesNotMatch(text, /\beval\b/);
  const at = (re) => { const i = text.search(re); assert.notEqual(i, -1, `${re} missing`); return i; };
  const order = [/cd "\$\(dirname/, /node_major=/, /for name in/, /^npm ci$/m, /npx eslint -f json/, new RegExp(`^${A11Y_RE} install-browser --with-deps$`, 'm'), /git check-ref-format/, /git fetch --depth=1 origin/, / gate --config a11y\.config\.json --flows main --lint \.a11y\/eslint-report\.json \$\{base_ref:\+--base-ref "\$base_ref"\}$/m].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.doesNotMatch(text, /corepack/);
  assert.ok(text.includes(`Node ${KIT_NODE_MAJOR}`));
});

test('lint-only: no browser, no env check, --lint-only', () => {
  const text = fillScript(lintOnlyConfig, { project: npm });
  assert.doesNotMatch(text, /install-browser|for name in/);
  assert.match(text, new RegExp(`^${A11Y_RE} gate --config a11y\\.config\\.json --lint-only --lint r\\.json `, 'm'));
});

test('pnpm and yarn: corepack, then the same install commands as the workflow; no package.json: no install', () => {
  assert.match(fillScript(walkConfig, { project: { nodeVersionFile: null, packageManager: 'pnpm' } }), /^corepack enable\npnpm install --frozen-lockfile$/m);
  assert.match(fillScript(walkConfig, { project: { nodeVersionFile: null, packageManager: 'yarn' } }), /^corepack enable\nyarn install --immutable$/m);
  const classic = fillScript(walkConfig, { project: { nodeVersionFile: null, packageManager: 'yarn-classic' } });
  assert.match(classic, /^yarn install --frozen-lockfile$/m);
  assert.doesNotMatch(classic, /corepack/);
  assert.doesNotMatch(fillScript(walkConfig, { project: { nodeVersionFile: null, packageManager: null } }), /npm ci|corepack|install --/);
});

test('a subfolder project gets the same script: it changes into its own directory', () => {
  assert.equal(fillScript(walkConfig, { project: npm, projectPath: 'apps/web' }), fillScript(walkConfig, { project: npm }));
});

test('same errors as the workflow; <a11y> in the lint command and the kit source are expanded', () => {
  assert.throws(() => fillScript(walkConfig, { commit: 'abc' }), /full 40-character sha/);
  assert.throws(() => fillScript({ stack: { lint: { tool: 'none' } }, flows: [] }), /nothing to gate/);
  assert.throws(() => fillScript({ ...walkConfig, stack: { ...walkConfig.stack, app: {} } }), /stack\.app\.start and stack\.app\.baseUrl/);
  const cfg = { kit: { source: 'git+https://git.example.com/team/a11y.git' }, stack: { lint: { tool: 'html-validate', command: '<a11y> html-validate -f json=r.json .' } }, flows: [] };
  const text = fillScript(cfg, { project: npm });
  assert.match(text, /^npx -y git\+https:\/\/git\.example\.com\/team\/a11y\.git#\$A11Y_COMMIT a11y html-validate -f json=r\.json \.$/m);
});

test('the GitHub Actions output does not change when the script exists', () => {
  const before = fillTemplate(workflowTemplate, walkConfig, { commit: COMMIT, project: npm });
  assert.match(before, /^name: a11y$/m);
  assert.doesNotMatch(before, /A11Y_BASE_REF|CHANGE_TARGET/);
});

const onDisk = () => ({ ...exampleConfig(COMMIT), stack: { ...exampleConfig(COMMIT).stack, ...walkConfig.stack }, flows: walkConfig.flows.map((f) => ({ story: 's', priority: 'main', ...f })) });
const tmp = () => mkdtempSync(join(tmpdir(), 'a11y-script-'));
const fill = join(import.meta.dirname, 'fill.mjs');

test('CLI --script prints; --write saves a11y-gate.sh next to the config (0755); an existing file needs --force; --out overrides', () => {
  const dir = tmp();
  writeFileSync(join(dir, 'a11y.config.json'), JSON.stringify(onDisk()));
  const run = (...a) => spawnSync(process.execPath, [fill, '--config', join(dir, 'a11y.config.json'), '--script', ...a], { encoding: 'utf8' });
  const shown = run();
  assert.equal(shown.status, 0);
  assert.match(shown.stdout, /^#!\/usr\/bin\/env bash/);
  assert.equal(existsSync(join(dir, 'a11y-gate.sh')), false);
  assert.equal(run('--write').status, 0);
  const file = join(dir, 'a11y-gate.sh');
  assert.equal(statSync(file).mode & 0o777, 0o755);
  assert.equal(readFileSync(file, 'utf8'), shown.stdout);
  const again = run('--write');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /--force/);
  assert.equal(run('--write', '--force').status, 0);
  const out = join(dir, 'gate.sh');
  assert.equal(run('--write', '--out', out).status, 0);
  assert.equal(statSync(out).mode & 0o777, 0o755);
});

test('CLI --script in a monorepo subfolder saves next to the config, not in .github', () => {
  const root = tmp();
  spawnSync('git', ['init', '-q', root]);
  const proj = join(root, 'apps', 'web');
  mkdirSync(proj, { recursive: true });
  writeFileSync(join(proj, 'a11y.config.json'), JSON.stringify(onDisk()));
  const r = spawnSync(process.execPath, [fill, '--config', join(proj, 'a11y.config.json'), '--script', '--write'], { encoding: 'utf8', cwd: root });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(proj, 'a11y-gate.sh')), true);
  assert.equal(existsSync(join(root, '.github')), false);
});

// Behaviour: run the generated script with bash against stubs that record their argv.
const REAL_GIT = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
const stub = (dir, name, body) => { const f = join(dir, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); };

function sandbox(config = walkConfig, options = { project: npm }, omit = []) {
  const dir = tmp();
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const log = join(dir, 'calls.log');
  const rec = `echo "$(basename "$0") $*" >> "${log}"`;
  if (!omit.includes('node')) stub(bin, 'node', `${rec}\ncase "$1" in -p) echo "\${FAKE_NODE_MAJOR:-${KIT_NODE_MAJOR}}";; -v) echo "v\${FAKE_NODE_MAJOR:-${KIT_NODE_MAJOR}}.0.0";; esac`);
  stub(bin, 'npx', `${rec}\ncase " $*" in *" gate "*) exit "\${FAKE_GATE_EXIT:-0}";; *" eslint "*) exit "\${FAKE_LINT_EXIT:-0}";; esac`);
  for (const n of ['npm', 'pnpm', 'yarn', 'corepack']) if (!omit.includes(n)) stub(bin, n, rec);
  stub(bin, 'git', `${rec}\ncase "$1" in check-ref-format) exec "${REAL_GIT}" "$@";; fetch) exit "\${FAKE_FETCH_EXIT:-0}";; esac`);
  const script = join(dir, 'a11y-gate.sh');
  writeFileSync(script, fillScript(config, options));
  chmodSync(script, 0o755);
  const run = (env = {}, cwd = dir) => {
    writeFileSync(log, '');
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(A11Y_|CHANGE_TARGET|BITBUCKET_|CI_MERGE_|FAKE_)/.test(k)));
    const r = spawnSync('bash', [script], { cwd, encoding: 'utf8', env: { ...clean, PATH: `${bin}:/usr/bin:/bin`, A11Y_USER: 'u', A11Y_PASSWORD: 'p', ...env } });
    return { ...r, calls: readFileSync(log, 'utf8').split('\n').filter(Boolean) };
  };
  return { run, dir };
}

const gateCall = (calls) => calls.find((c) => c.startsWith('npx') && c.includes(' gate '));

test('script: missing env lists all names, exits 2, installs nothing', () => {
  const { run } = sandbox();
  const r = run({ A11Y_USER: '', A11Y_PASSWORD: '' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /A11Y_PASSWORD A11Y_USER|A11Y_USER A11Y_PASSWORD/);
  assert.equal(r.calls.some((c) => c.startsWith('npm ')), false);
  const ok = run({ A11Y_USER: 'secret-value' });
  assert.doesNotMatch(ok.stderr + ok.stdout, /secret-value/);
});

test('script: runs from another directory (cds to its own)', () => {
  const { run } = sandbox();
  assert.equal(run({}, tmpdir()).status, 0);
});

test('script: Node below the kit minimum exits 2 with a message', () => {
  const { run } = sandbox();
  const r = run({ FAKE_NODE_MAJOR: String(KIT_NODE_MAJOR - 1) });
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`Node ${KIT_NODE_MAJOR} or later`));
  assert.equal(r.calls.some((c) => c.startsWith('npm ')), false);
});

test('script: happy path calls npm ci, lint, install-browser, then the gate; no base ref without a PR variable', () => {
  const { run } = sandbox();
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  const names = r.calls.map((c) => c.split(' ').slice(0, 3).join(' '));
  assert.ok(names.indexOf('npm ci') < names.findIndex((c) => c.includes('eslint')));
  assert.ok(r.calls.some((c) => c.includes('install-browser --with-deps')));
  assert.match(gateCall(r.calls), /gate --config a11y\.config\.json --flows main --lint \.a11y\/eslint-report\.json$/);
  assert.equal(r.calls.some((c) => c.startsWith('git fetch')), false);
});

test('script: lint exit 1 continues, lint exit 2 stops with its code', () => {
  const { run } = sandbox();
  const one = run({ FAKE_LINT_EXIT: '1' });
  assert.equal(one.status, 0);
  assert.ok(gateCall(one.calls));
  const two = run({ FAKE_LINT_EXIT: '2' });
  assert.equal(two.status, 2);
  assert.equal(gateCall(two.calls), undefined);
  assert.equal(run({ FAKE_LINT_EXIT: '3' }).status, 3);
});

test('script: base ref from A11Y_BASE_REF, else CHANGE_TARGET, BITBUCKET_PR_DESTINATION_BRANCH, CI_MERGE_REQUEST_TARGET_BRANCH_NAME, in that order', () => {
  const { run } = sandbox();
  const vars = { CHANGE_TARGET: 'jenkins', BITBUCKET_PR_DESTINATION_BRANCH: 'bitbucket', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'gitlab' };
  const baseOf = (env) => { const r = run(env); assert.equal(r.status, 0, r.stderr); return { fetch: r.calls.find((c) => c.startsWith('git fetch')), gate: gateCall(r.calls) }; };
  const first = baseOf({ A11Y_BASE_REF: 'explicit', ...vars });
  assert.equal(first.fetch, 'git fetch --depth=1 origin +refs/heads/explicit:refs/remotes/origin/explicit');
  assert.match(first.gate, / --base-ref origin\/explicit$/);
  assert.match(baseOf(vars).gate, / --base-ref origin\/jenkins$/);
  const { CHANGE_TARGET: _a, ...noJenkins } = vars;
  assert.match(baseOf(noJenkins).gate, / --base-ref origin\/bitbucket$/);
  assert.match(baseOf({ CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'release/1.x' }).gate, / --base-ref origin\/release\/1\.x$/);
  assert.match(baseOf({ CHANGE_TARGET: '', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'gitlab' }).gate, / --base-ref origin\/gitlab$/);
});

test('script: an invalid base branch name is refused with exit 2; nothing is fetched or run', () => {
  const { run } = sandbox();
  for (const bad of ['a..b', '-x', 'a b', 'x;y y', '$(touch pwned)']) {
    const r = run({ CHANGE_TARGET: bad });
    assert.equal(r.status, 2, bad);
    assert.equal(r.calls.some((c) => c.startsWith('git fetch')), false);
    assert.equal(gateCall(r.calls), undefined);
  }
});

test('script: the gate exit code is the script exit code', () => {
  const { run } = sandbox();
  assert.equal(run({ FAKE_GATE_EXIT: '1' }).status, 1);
  assert.equal(run({ FAKE_GATE_EXIT: '2' }).status, 2);
});

test('script: pnpm project runs corepack then pnpm; lint-only runs no browser', () => {
  const pn = sandbox(walkConfig, { project: { nodeVersionFile: null, packageManager: 'pnpm' } }).run();
  assert.deepEqual(pn.calls.filter((c) => /^(corepack|pnpm)/.test(c)), ['corepack enable', 'pnpm install --frozen-lockfile']);
  const lo = sandbox(lintOnlyConfig).run();
  assert.equal(lo.status, 0, lo.stderr);
  assert.equal(lo.calls.some((c) => c.includes('install-browser')), false);
  assert.match(gateCall(lo.calls), / gate --config a11y\.config\.json --lint-only --lint r\.json$/);
});

test('script: env check lists only the main flows and the setup flows they run after, and only when walking', () => {
  const step = (valueEnv) => ({ fill: { label: 'x' }, valueEnv });
  const config = { ...walkConfig, flows: [
    { id: 'login', priority: 'secondary', steps: [step('SETUP_USER')] },
    { id: 'main-flow', priority: 'main', after: 'login', steps: [step('MAIN_PASSWORD')] },
    { id: 'other', priority: 'secondary', steps: [step('OTHER_SECRET')] },
  ] };
  const withApp = { ...config, stack: { ...config.stack, app: { ...config.stack.app, env: { PLAIN: 'value' }, secretEnv: ['APP_SECRET'] } } };
  const text = fillScript(withApp, { project: npm });
  assert.match(text, /for name in APP_SECRET MAIN_PASSWORD SETUP_USER; do/);
  assert.doesNotMatch(text, /PLAIN/);
  assert.doesNotMatch(text, /OTHER_SECRET/);
  const light = { ...withApp, triage: { track: 'Light' } };
  assert.doesNotMatch(fillScript(light, { project: npm }), /for name in|OTHER_SECRET|SETUP_USER|APP_SECRET/);
  assert.doesNotMatch(fillScript(lintOnlyConfig, { project: npm }), /for name in/);
});

test('CLI --script refuses --out outside the config folder', () => {
  const dir = tmp();
  writeFileSync(join(dir, 'a11y.config.json'), JSON.stringify(onDisk()));
  const r = spawnSync(process.execPath, [fill, '--config', join(dir, 'a11y.config.json'), '--script', '--write', '--out', join(tmp(), 'gate.sh')], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /next to .*a11y\.config\.json/);
});

test('script: a failed base-branch fetch warns on stderr and runs the gate without --base-ref', () => {
  const { run } = sandbox();
  const r = run({ CHANGE_TARGET: 'main', FAKE_FETCH_EXIT: '128', FAKE_GATE_EXIT: '1' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /could not fetch origin\/main; running the gate without --base-ref/);
  assert.doesNotMatch(gateCall(r.calls), /--base-ref/);
});

test('script: node missing from PATH exits 2 with a message', () => {
  const r = sandbox(walkConfig, { project: npm }, ['node']).run();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /node is not on PATH/);
});

test('script: corepack missing exits 2 with a hint, only for a pnpm or yarn project', () => {
  const pn = { project: { nodeVersionFile: null, packageManager: 'pnpm' } };
  const r = sandbox(walkConfig, pn, ['corepack']).run();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /corepack is not installed.*Node 24/);
  assert.equal(r.calls.some((c) => c.startsWith('pnpm')), false);
  assert.equal(sandbox(walkConfig, { project: npm }, ['corepack']).run().status, 0);
});

test('localized flows: a main flow and its setup that list the same locale need the names of the localized copies, and nothing throws', () => {
  const step = (valueEnv, goto) => (valueEnv ? { fill: { label: 'x' }, valueEnv } : { goto });
  const config = { ...walkConfig, locales: { pt: { pathPrefix: '/pt' } }, flows: [
    { id: 'login', priority: 'secondary', locales: ['pt'], steps: [step('SETUP_USER')] },
    { id: 'home', priority: 'main', locales: ['pt'], after: 'login', steps: [step(null, '/'), step('HOME_CODE')] },
    { id: 'other', priority: 'secondary', steps: [step('OTHER_SECRET')] },
  ] };
  const text = fillScript(config, { project: npm });
  assert.match(text, /for name in HOME_CODE SETUP_USER; do/);
  assert.doesNotMatch(text, /OTHER_SECRET/);
});

test('walk script refuses Alpine (exit 2) before installing anything; a lint-only script has no guard', () => {
  const text = fillScript(walkConfig, { project: npm });
  const guard = text.indexOf('/etc/alpine-release');
  assert.notEqual(guard, -1);
  assert.ok(guard < text.search(/^npx .* install-browser --with-deps$/m));
  assert.match(text, /if \[ -e \/etc\/alpine-release \]; then\n  echo "a11y-gate: [^"]*Debian-based[^"]*node:24-bookworm-slim[^"]*mcr\.microsoft\.com\/playwright[^"]*not -alpine[^"]*" >&2\n  exit 2\nfi/);
  assert.doesNotMatch(fillScript(lintOnlyConfig, { project: npm }), /alpine/i);
  assert.doesNotMatch(fillTemplate(workflowTemplate, walkConfig, { commit: COMMIT, project: npm }), /alpine/i);
});

test('the start comment follows the project: mock and app, app only, or nothing', () => {
  const withMock = { ...walkConfig, stack: { ...walkConfig.stack, mockBackend: { start: 'npm run mock' } } };
  const wf = (c) => fillTemplate(workflowTemplate, c, { commit: COMMIT, project: npm });
  assert.match(fillScript(withMock, { project: npm }), /starts the mock and the app for each data state and stops them/);
  assert.match(wf(withMock), /starts the mock and the app for each data state/);
  const plain = fillScript(walkConfig, { project: npm });
  assert.match(plain, /The gate itself starts the app and stops it/);
  assert.doesNotMatch(plain, /mock/);
  assert.doesNotMatch(wf(walkConfig), /mock/);
  assert.match(wf(walkConfig), /starts the app \(stack\.app\.setup and stack\.app\.start in the config\) and stops it/);
  // No app to start (walking a URL): nothing about starting. Rendered from the blocks directly, as ci refuses this config today.
  const bare = render(parseBlocks(readFileSync(join(import.meta.dirname, 'a11y-gate.sh'), 'utf8')), new Set(['walk'])).join('\n');
  assert.doesNotMatch(bare, /starts the/);
  assert.match(bare, /install-browser/);
});

test('generated header does not claim "Edit freely"; the bump comments carry the full pinned command', () => {
  for (const out of [fillScript(walkConfig, { project: npm }), fillTemplate(workflowTemplate, walkConfig, { commit: COMMIT, project: npm })]) {
    assert.doesNotMatch(out, /Edit freely/);
    assert.match(out, /^# Generated from .*\n# Re-running `ci --write --force` overwrites this file: keep changes in a11y\.config\.json, or edit here and do not regenerate\./m);
    assert.match(out, /re-run `npx -y github:jpsantospm\/a11y#\$A11Y_COMMIT a11y ci /);
  }
});

test('no raw <a11y> and no unfilled <PLACEHOLDER> in either output, also with kit.source', () => {
  const withSource = { ...walkConfig, kit: { source: 'git+https://git.example.com/team/a11y.git' } };
  for (const c of [walkConfig, withSource, lintOnlyConfig]) {
    for (const out of [fillScript(c, { project: npm }), fillTemplate(workflowTemplate, c, { commit: COMMIT, project: npm })]) {
      assert.doesNotMatch(out, /<a11y>|<[A-Z0-9_]+>/);
    }
  }
  assert.match(fillScript(withSource, { project: npm }), /re-run `npx -y git\+https:\/\/git\.example\.com\/team\/a11y\.git#\$A11Y_COMMIT a11y ci --script --write --force`/);
});
