import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { symlinkSync, mkdtempSync, mkdirSync, writeFileSync, cpSync, readFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { detectStack, META_FRAMEWORKS } from './detect-stack.mjs';

const fx = (n) => fileURLToPath(new URL(`./__fixtures__/${n}`, import.meta.url));

test('react + playwright + eslint + github actions', () => {
  const detected = detectStack(fx('react-pw-gha'));
  const { stack, unknown } = detected;
  assert.equal(stack.framework, 'react');
  assert.deepEqual(stack.e2e, { runner: 'playwright', config: 'playwright.config.ts' });
  assert.deepEqual(stack.lint, { tool: 'eslint' }); // stack.lint.config is the gate-only config; setup writes it
  assert.equal(detected.lint.mainConfig, 'eslint.config.js');
  assert.equal(stack.ci, 'github-actions');
  assert.equal(stack.app.start, 'npm run dev');
  assert.deepEqual(unknown, ['app.baseUrl']);
});

test('vue + cypress + gitlab, no lint', () => {
  const { stack, unknown } = detectStack(fx('vue-cypress'));
  assert.equal(stack.framework, 'vue');
  assert.equal(stack.e2e.runner, 'cypress');
  assert.equal(stack.e2e.config, 'cypress.config.js');
  assert.deepEqual(stack.lint, { tool: 'none' });
  assert.equal(stack.ci, 'gitlab');
  assert.equal(stack.app.start, 'npm run serve');
  assert.ok(unknown.includes('app.baseUrl'));
});

test('plain html with nothing detected', () => {
  // Copied out of the repo: detection walks up, and this repo has its own CI workflow.
  const dir = mkdtempSync(join(tmpdir(), 'plain-html-'));
  cpSync(fx('plain-html'), dir, { recursive: true });
  const { stack, unknown } = detectStack(dir);
  assert.equal(stack.framework, 'html');
  assert.deepEqual(stack.e2e, { runner: 'none' });
  assert.equal(stack.ci, 'none');
  assert.equal(stack.app, undefined);
  assert.deepEqual(unknown.sort(), ['app.baseUrl', 'app.start']);
});

test('missing dir has framework unknown', () => {
  const { unknown } = detectStack(fx('nope'));
  assert.ok(unknown.includes('framework'));
});

test('angular: eslint without the template a11y rules -> recommend angular', () => {
  const { stack, recommend, present } = detectStack(fx('angular'));
  assert.equal(stack.framework, 'angular');
  assert.equal(stack.lint.tool, 'eslint');
  assert.deepEqual(recommend, ['angular']);
  assert.deepEqual(present, []);
});

test('svelte: plugin installed but valid-compile not on -> recommend', () => {
  const { stack, recommend, present } = detectStack(fx('svelte'));
  assert.equal(stack.framework, 'svelte');
  assert.deepEqual(recommend, ['svelte']);
  assert.deepEqual(present, []);
});

test('php (laravel + pest): php recommended, hints reported', () => {
  const { stack, recommend, php } = detectStack(fx('php-laravel'));
  assert.equal(stack.framework, 'other');
  assert.deepEqual(recommend, ['php']);
  assert.deepEqual(php, { framework: 'laravel', pest: true });
});

test('vue with the vuejs-accessibility package only -> recommend (installed is not turned on)', () => {
  const { recommend, present, hints } = detectStack(fx('vue-a11y'));
  assert.deepEqual(recommend, ['vue']);
  assert.deepEqual(present, []);
  assert.deepEqual(hints.vue, { state: 'recommend', installed: true });
});

test('react without jsx-a11y recommends react; plain html recommends vanilla', () => {
  assert.deepEqual(detectStack(fx('react-pw-gha')).recommend, ['react']);
  assert.deepEqual(detectStack(fx('plain-html')).recommend, ['vanilla']);
  assert.deepEqual(detectStack(fx('vue-cypress')).recommend, ['vue']);
});

test('html-validate in package.json is detected as the lint tool when eslint is absent', () => {
  const { stack, present, lint } = detectStack(fx('html-validate'));
  assert.equal(stack.lint.tool, 'html-validate');
  assert.equal(stack.lint.config, undefined);
  assert.equal(lint.mainConfig, '.htmlvalidate.json');
  assert.deepEqual(present, ['vanilla']);
});

// --- helpers: build a throwaway project ---
function project(files) {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-detect-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}
const pkgJson = (deps, extra = {}) => JSON.stringify({ devDependencies: { eslint: '^9.0.0', ...deps }, ...extra });

// --- item 12: plain HTML one folder down ---
test('html at the root -> html, htmlDir "."', () => {
  const d = detectStack(project({ 'index.html': '<html></html>' }));
  assert.equal(d.stack.framework, 'html');
  assert.equal(d.htmlDir, '.');
});
test('html only in public/ -> html, htmlDir "public"', () => {
  const d = detectStack(project({ 'public/index.html': '<html></html>' }));
  assert.equal(d.stack.framework, 'html');
  assert.equal(d.htmlDir, 'public');
});
test('html only in node_modules, dist, build, vendor or a dot-folder -> not html', () => {
  const dir = project({ 'node_modules/x/a.html': '', 'dist/index.html': '', 'build/index.html': '', 'vendor/a.html': '', '.cache/a.html': '' });
  const d = detectStack(dir);
  assert.notEqual(d.stack.framework, 'html');
  assert.equal(d.htmlDir, undefined);
});
test('html two folders down is not looked at', () => {
  assert.notEqual(detectStack(project({ 'a/b/index.html': '' })).stack.framework, 'html');
});
test('composer.json + public/*.html -> never html', () => {
  const d = detectStack(project({ 'composer.json': '{"require":{}}', 'public/index.html': '' }));
  assert.notEqual(d.stack.framework, 'html');
  assert.equal(d.htmlDir, undefined);
});

// --- item 13: PHP never takes its start from package.json ---
test('php: package.json dev script is not offered as app.start; app.start is asked', () => {
  const d = detectStack(fx('php-laravel'));
  assert.equal(d.stack.app, undefined);
  assert.ok(d.unknown.includes('app.start'));
});

// --- item 14: installed is not the same as turned on ---
const flat = (head, body) => `${head}\nexport default [${body}];\n`;
const state = (dir, id) => detectStack(dir).hints[id];

test('react: jsx-a11y preset named -> present', () => {
  const d = project({
    'package.json': pkgJson({ react: '^18', 'eslint-plugin-jsx-a11y': '^6' }),
    'eslint.config.js': flat("import jsxA11y from 'eslint-plugin-jsx-a11y';", 'jsxA11y.flatConfigs.recommended'),
  });
  assert.deepEqual(state(d, 'react'), { state: 'present', installed: true, preset: 'recommended' });
  assert.deepEqual(detectStack(d).present, ['react']);
});
test('react: legacy plugin:jsx-a11y/recommended -> present', () => {
  const d = project({
    'package.json': pkgJson({ react: '^18', 'eslint-plugin-jsx-a11y': '^6' }),
    '.eslintrc.json': '{"extends":["plugin:jsx-a11y/recommended"]}',
  });
  assert.equal(state(d, 'react').state, 'present');
});
test('react: package only, plugin imported but no preset -> recommend', () => {
  const d = project({
    'package.json': pkgJson({ react: '^18', 'eslint-plugin-jsx-a11y': '^6' }),
    'eslint.config.js': flat("import jsxA11y from 'eslint-plugin-jsx-a11y';", '{ plugins: { "jsx-a11y": jsxA11y } }'),
  });
  assert.deepEqual(state(d, 'react'), { state: 'recommend', installed: true });
  assert.deepEqual(detectStack(d).recommend, ['react']);
});
test('react: neither -> recommend, not installed', () => {
  const d = project({ 'package.json': pkgJson({ react: '^18' }), 'eslint.config.js': 'export default [];' });
  assert.deepEqual(state(d, 'react'), { state: 'recommend', installed: false });
});

test('vue: vuejs-accessibility flat/recommended -> present', () => {
  const d = project({
    'package.json': pkgJson({ vue: '^3', 'eslint-plugin-vuejs-accessibility': '^2' }),
    'eslint.config.js': flat("import pluginVueA11y from 'eslint-plugin-vuejs-accessibility';", '...pluginVueA11y.configs["flat/recommended"]'),
  });
  assert.equal(state(d, 'vue').state, 'present');
});
test('vue: eslint-plugin-vue flat/recommended alone is not the a11y preset', () => {
  const d = project({
    'package.json': pkgJson({ vue: '^3', 'eslint-plugin-vue': '^9', 'eslint-plugin-vuejs-accessibility': '^2' }),
    'eslint.config.js': flat("import pluginVue from 'eslint-plugin-vue';\nimport pluginVueA11y from 'eslint-plugin-vuejs-accessibility';", "...pluginVue.configs['flat/recommended']"),
  });
  assert.deepEqual(state(d, 'vue'), { state: 'recommend', installed: true });
});
test('vue: legacy plugin:vuejs-accessibility/recommended -> present', () => {
  const d = project({
    'package.json': pkgJson({ vue: '^3', 'eslint-plugin-vuejs-accessibility': '^2' }),
    '.eslintrc.json': '{"extends":["plugin:vuejs-accessibility/recommended"]}',
  });
  assert.equal(state(d, 'vue').state, 'present');
});

test('svelte: valid-compile turned on -> present', () => {
  const d = project({
    'package.json': pkgJson({ svelte: '^5', 'eslint-plugin-svelte': '^3' }),
    'eslint.config.js': flat("import svelte from 'eslint-plugin-svelte';", "...svelte.configs.recommended, { rules: { 'svelte/valid-compile': 'error' } }"),
  });
  assert.equal(state(d, 'svelte').state, 'present');
});
test('svelte: valid-compile set to off, or only the recommended preset -> recommend', () => {
  const off = project({
    'package.json': pkgJson({ svelte: '^5', 'eslint-plugin-svelte': '^3' }),
    'eslint.config.js': flat("import svelte from 'eslint-plugin-svelte';", "{ rules: { 'svelte/valid-compile': 'off' } }"),
  });
  assert.equal(state(off, 'svelte').state, 'recommend');
  const preset = project({
    'package.json': pkgJson({ svelte: '^5', 'eslint-plugin-svelte': '^3' }),
    'eslint.config.js': flat("import svelte from 'eslint-plugin-svelte';", '...svelte.configs.recommended'),
  });
  assert.equal(state(preset, 'svelte').state, 'recommend');
});

test('angular: templateAccessibility with angular-eslint -> present', () => {
  const d = project({
    'package.json': pkgJson({ '@angular/core': '^19', 'angular-eslint': '^19' }),
    'eslint.config.js': flat("import angular from 'angular-eslint';", '{ files: ["**/*.html"], extends: [...angular.configs.templateAccessibility] }'),
  });
  assert.deepEqual(state(d, 'angular'), { state: 'present', installed: true });
});
test('angular: old package name + legacy accessibility preset -> present', () => {
  const d = project({
    'package.json': pkgJson({ '@angular/core': '^14', '@angular-eslint/eslint-plugin-template': '^14' }),
    '.eslintrc.json': '{"overrides":[{"files":["*.html"],"extends":["plugin:@angular-eslint/template/accessibility"]}]}',
  });
  assert.equal(state(d, 'angular').state, 'present');
});
test('angular: template-accessibility file name in the config counts', () => {
  const d = project({
    'package.json': pkgJson({ '@angular/core': '^19', 'angular-eslint': '^19' }),
    'eslint.config.js': "// uses template-accessibility\nexport default [];",
  });
  assert.equal(state(d, 'angular').state, 'present');
});
test('angular: angular-eslint only (recommended, no accessibility) -> recommend', () => {
  const d = project({
    'package.json': pkgJson({ '@angular/core': '^19', 'angular-eslint': '^19' }),
    'eslint.config.js': flat("import angular from 'angular-eslint';", '...angular.configs.templateRecommended'),
  });
  assert.deepEqual(state(d, 'angular'), { state: 'recommend', installed: true });
});
test('angular: neither -> recommend, not installed', () => {
  assert.deepEqual(state(fx('angular'), 'angular'), { state: 'recommend', installed: false });
});

const tmp = () => mkdtempSync(join(tmpdir(), 'detect-'));
const put = (root, rel, text = '') => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); };

test('monorepo: CI workflows at the git root are found from a subfolder', () => {
  const root = tmp();
  mkdirSync(join(root, '.git'));
  put(root, '.github/workflows/ci.yml', 'on: push');
  put(root, 'apps/web/package.json', '{"dependencies":{"react":"1"}}');
  assert.equal(detectStack(join(root, 'apps/web')).stack.ci, 'github-actions');
});

test('monorepo: nearest CI wins, and the walk stops at the git root', () => {
  const outer = tmp();
  put(outer, '.gitlab-ci.yml', '');
  const root = join(outer, 'repo');
  mkdirSync(join(root, '.git'), { recursive: true });
  put(root, 'web/package.json', '{}');
  assert.equal(detectStack(join(root, 'web')).stack.ci, 'none');
});

test('no git: CI is only looked for in the folder itself', () => {
  const outer = tmp();
  put(outer, '.github/workflows/ci.yml', '');
  put(outer, 'web/package.json', '{}');
  // tmpdir has no .git above it in practice; the folder alone is searched when none is found
  assert.equal(detectStack(join(outer, 'web')).stack.ci, 'none');
});

test('baseUrlHint from .env.example: BASE_URL wins, PORT alone gives localhost, .env is never read', () => {
  const a = tmp();
  put(a, 'package.json', '{}');
  put(a, '.env.example', 'PORT=3000\nBASE_URL="http://localhost:3002"\n');
  const d = detectStack(a);
  assert.deepEqual(d.baseUrlHint, { value: 'http://localhost:3002', from: '.env.example' });
  assert.ok(d.unknown.includes('app.baseUrl'));

  const b = tmp();
  put(b, 'package.json', '{}');
  put(b, '.env.sample', '# c\nPORT=4000 # dev\n');
  assert.deepEqual(detectStack(b).baseUrlHint, { value: 'http://localhost:4000', from: '.env.sample' });

  const c = tmp();
  put(c, 'package.json', '{}');
  put(c, '.env', 'PORT=9999\n');
  assert.equal(detectStack(c).baseUrlHint, undefined);
});

const hintOf = (envText) => {
  const d = tmp();
  put(d, 'package.json', '{}');
  put(d, '.env.example', envText);
  return detectStack(d).baseUrlHint;
};

test('baseUrlHint: an empty placeholder does not borrow the next line', () => {
  assert.equal(hintOf('BASE_URL=\nAPI_KEY=x\n'), undefined);
  assert.deepEqual(hintOf('BASE_URL=\nPORT=5000\n'), { value: 'http://localhost:5000', from: '.env.example' });
});

test('baseUrlHint: commented lines are ignored, quotes stripped', () => {
  assert.equal(hintOf('# BASE_URL=http://x.test\n'), undefined);
  assert.deepEqual(hintOf("APP_URL='http://app.test'\n"), { value: 'http://app.test', from: '.env.example' });
});

test('baseUrlHint: only http(s) URLs count; a path falls through to PORT', () => {
  assert.deepEqual(hintOf('BASE_URL=/app/\nPORT=3000\n'), { value: 'http://localhost:3000', from: '.env.example' });
  assert.equal(hintOf('VITE_BASE_URL=/api\n'), undefined);
  assert.deepEqual(hintOf('VITE_BASE_URL=https://x.test\n'), { value: 'https://x.test', from: '.env.example' });
});

test('CI walk-up stops at the home folder', () => {
  const home = tmp();
  put(home, '.github/workflows/ci.yml', '');
  mkdirSync(join(home, '.git'));
  put(home, 'proj/web/package.json', '{}');
  const old = process.env.HOME;
  process.env.HOME = home;
  try {
    assert.equal(homedir(), home);
    assert.equal(detectStack(join(home, 'proj/web')).stack.ci, 'none');
  } finally { process.env.HOME = old; }
});

const reactWith = (cfg) => {
  const d = tmp();
  put(d, 'package.json', '{"dependencies":{"react":"1"},"devDependencies":{"eslint":"9","eslint-plugin-jsx-a11y":"6"}}');
  put(d, 'eslint.config.js', cfg);
  return detectStack(d).hints.react;
};

test('react preset: strict, recommended, rules', () => {
  const imp = "import jsxA11y from 'eslint-plugin-jsx-a11y';\n";
  assert.equal(reactWith(imp + 'export default [jsxA11y.flatConfigs.strict];').preset, 'strict');
  assert.equal(reactWith(imp + 'export default [jsxA11y.flatConfigs.recommended];').preset, 'recommended');
  assert.equal(reactWith("export default [{extends:['plugin:jsx-a11y/strict']}];").preset, 'strict');
  const rules = reactWith("export default [{rules:{'jsx-a11y/alt-text':'error'}}];");
  assert.equal(rules.preset, 'rules');
  assert.equal(rules.state, 'present');
  assert.equal(reactWith('export default [];').preset, undefined);
});

const withPkg = (pkg, extra = {}) => {
  const d = tmp();
  put(d, 'package.json', JSON.stringify(pkg));
  for (const [f, t] of Object.entries(extra)) put(d, f, t);
  return detectStack(d);
};

test('metaFramework: next, nuxt and sveltekit sit next to the unchanged base framework', () => {
  const next = withPkg({ dependencies: { next: '15', react: '19' } });
  assert.equal(next.stack.metaFramework, 'next');
  assert.equal(next.stack.framework, 'react');
  assert.ok(next.hints.react);
  const nuxt = withPkg({ dependencies: { nuxt: '4', vue: '3' } });
  assert.deepEqual([nuxt.stack.metaFramework, nuxt.stack.framework], ['nuxt', 'vue']);
  const kit = withPkg({ devDependencies: { '@sveltejs/kit': '2', svelte: '5' } });
  assert.deepEqual([kit.stack.metaFramework, kit.stack.framework], ['sveltekit', 'svelte']);
});

test('metaFramework: react-router (framework mode) is told apart by @react-router/dev', () => {
  const dev = withPkg({ dependencies: { react: '19', 'react-router': '7' }, devDependencies: { '@react-router/dev': '7' } });
  assert.deepEqual([dev.stack.metaFramework, dev.stack.framework], ['react-router', 'react']);
  const dep = withPkg({ dependencies: { react: '19', '@react-router/dev': '7' } });
  assert.equal(dep.stack.metaFramework, 'react-router');
});

test('metaFramework: react-router and react-router-dom alone (library mode) are not a meta framework', () => {
  for (const dep of ['react-router', 'react-router-dom']) {
    const { stack } = withPkg({ dependencies: { react: '19', [dep]: '7' } });
    assert.ok(!('metaFramework' in stack), dep);
  }
});

test('baseUrlHint from scripts.dev: react-router dev', () => {
  assert.deepEqual(devHint('react-router dev'), local(5173));
  assert.deepEqual(devHint('react-router dev --port 4002'), local(4002));
  assert.equal(devHint('react-router build'), undefined);
});

test('metaFramework: omitted for plain react, vue, svelte and no package.json', () => {
  for (const dep of ['react', 'vue', 'svelte']) {
    const { stack } = withPkg({ dependencies: { [dep]: '1' } });
    assert.ok(!('metaFramework' in stack), dep);
  }
  assert.ok(!('metaFramework' in detectStack(fx('nope')).stack));
});

test('META_FRAMEWORKS is the frozen closed set', () => {
  assert.deepEqual([...META_FRAMEWORKS], ['next', 'nuxt', 'sveltekit', 'react-router']);
  assert.ok(Object.isFrozen(META_FRAMEWORKS));
});

const devHint = (dev, extra) => withPkg({ scripts: { dev } }, extra).baseUrlHint;
const local = (port) => ({ value: `http://localhost:${port}`, from: 'package.json scripts.dev' });

test('baseUrlHint from scripts.dev: next dev, default and the three port forms', () => {
  assert.deepEqual(devHint('next dev'), local(3000));
  assert.deepEqual(devHint('next dev -p 4000'), local(4000));
  assert.deepEqual(devHint('next dev --port 4001'), local(4001));
  assert.deepEqual(devHint('next dev --port=4002'), local(4002));
  assert.deepEqual(devHint('next dev --turbopack -p 4003'), local(4003));
});

test('baseUrlHint from scripts.dev: nuxt dev and nuxi dev', () => {
  assert.deepEqual(devHint('nuxt dev'), local(3000));
  assert.deepEqual(devHint('nuxi dev'), local(3000));
  assert.deepEqual(devHint('nuxt dev --port 4000'), local(4000));
  assert.deepEqual(devHint('nuxi dev -p 4001'), local(4001));
  assert.deepEqual(devHint('nuxt dev --port=4002'), local(4002));
});

test('baseUrlHint from scripts.dev: vite and vite dev', () => {
  assert.deepEqual(devHint('vite'), local(5173));
  assert.deepEqual(devHint('vite dev'), local(5173));
  assert.deepEqual(devHint('vite --port 4000'), local(4000));
  assert.deepEqual(devHint('vite dev --port=4001'), local(4001));
});

test('baseUrlHint from scripts.dev: a port flag after another command does not leak', () => {
  assert.deepEqual(devHint('NODE_ENV=development next dev && echo -p 9'), local(3000));
});

test('baseUrlHint: .env.example wins over scripts.dev', () => {
  const d = withPkg({ scripts: { dev: 'next dev -p 4000' } }, { '.env.example': 'PORT=3002\n' });
  assert.deepEqual(d.baseUrlHint, { value: 'http://localhost:3002', from: '.env.example' });
});

test('baseUrlHint: other dev scripts and other subcommands give no hint, and app.baseUrl stays unknown', () => {
  for (const dev of ['node server.js', 'vite build', 'vite preview', 'next build', 'next start -p 4000', 'webpack serve', 'astro dev']) {
    assert.equal(devHint(dev), undefined, dev);
  }
  assert.equal(withPkg({ scripts: { start: 'next dev' } }).baseUrlHint, undefined);
  assert.ok(withPkg({ scripts: { dev: 'next dev' } }).unknown.includes('app.baseUrl'));
});

test('baseUrlHint from scripts.dev: a port set before the command, and quoted values', () => {
  const cases = [
    ['PORT=4000 next dev', 4000],
    ['cross-env PORT=4000 next dev', 4000],
    ['set PORT=4000&&next dev', 4000],
    ['set PORT=4000 && next dev', 4000],
    ['PORT="4000" next dev', 4000],
    ['NUXT_PORT=4001 nuxt dev', 4001],
    ['NITRO_PORT=4002 nuxi dev', 4002],
    ['PORT=4003 nuxt dev', 4003],
    ['NUXT_PORT=4001 PORT=4003 nuxt dev', 4001],
    ['PORT=4000 next dev -p 4100', 4100], // a flag wins over the variable (both tools' docs)
    ['PORT=4000 nuxt dev --port 4100', 4100],
    ['next dev -p "4000"', 4000],
    ["next dev --port='4000'", 4000],
    ['nuxt dev --port="4000"', 4000],
    ['PORT=4000 vite', 5173], // Vite does not read PORT
  ];
  for (const [dev, port] of cases) assert.deepEqual(devHint(dev), local(port), dev);
});

test('baseUrlHint from scripts.dev: a port set in a way that cannot be read gives no hint, not the default', () => {
  for (const dev of ['PORT=$PORT next dev', 'next dev -p $X', 'next dev --port=$X', 'nuxt dev -p ${PORT}', 'next dev -p', 'vite --port $X', 'NUXT_PORT=$P nuxt dev', 'set PORT=%PORT%&&next dev']) {
    assert.equal(devHint(dev), undefined, dev);
  }
});

test('baseUrlHint from scripts.dev: a bare next is next dev; build, start and lint are not', () => {
  assert.deepEqual(devHint('next'), local(3000));
  assert.deepEqual(devHint('next -p 4000'), local(4000));
  assert.deepEqual(devHint('next --port=4001'), local(4001));
  for (const dev of ['next build', 'next start', 'next lint', 'next start -p 4000']) assert.equal(devHint(dev), undefined, dev);
});

test('baseUrlHint: no dev-script hint for PHP, whose package.json scripts only build assets', () => {
  const d = withPkg({ scripts: { dev: 'vite' } }, { 'composer.json': '{"require":{"laravel/framework":"^11"}}' });
  assert.equal(d.baseUrlHint, undefined);
  assert.equal(d.php.framework, 'laravel');
  const e = withPkg({ scripts: { dev: 'vite' } }, { 'composer.json': '{"require":{}}', '.env.example': 'APP_URL=http://localhost:8000\n' });
  assert.deepEqual(e.baseUrlHint, { value: 'http://localhost:8000', from: '.env.example' });
});

test('the schema enum for stack.metaFramework is the detect set', () => {
  const schema = JSON.parse(readFileSync(new URL('../../schema/a11y.config.schema.json', import.meta.url), 'utf8'));
  assert.deepEqual(schema.properties.stack.properties.metaFramework.enum, [...META_FRAMEWORKS]);
});

const proj = (files) => {
  const d = mkdtempSync(join(tmpdir(), 'detect-gate-'));
  for (const [f, c] of Object.entries(files)) { mkdirSync(join(d, f, '..'), { recursive: true }); writeFileSync(join(d, f), c); }
  writeFileSync(join(d, '.git'), ''); // stops the walk up
  return d;
};
const REACT = JSON.stringify({ dependencies: { react: '1' } });
const cfg = (config) => JSON.stringify({ stack: { lint: { tool: 'eslint', config } } });
const STRICT = "import jsxA11y from 'eslint-plugin-jsx-a11y';\nexport default [jsxA11y.flatConfigs.strict];\n";

test('ciFile: Jenkinsfile is ci other with its file', () => {
  const r = detectStack(proj({ 'package.json': REACT, Jenkinsfile: '' }));
  assert.equal(r.stack.ci, 'other');
  assert.equal(r.ciFile, 'Jenkinsfile');
});

test('ciFile: GitHub workflows', () => {
  const r = detectStack(proj({ 'package.json': REACT, '.github/workflows/ci.yml': '' }));
  assert.equal(r.ciFile, '.github/workflows');
});

test('ciFile: none, no key', () => {
  const r = detectStack(proj({ 'package.json': REACT }));
  assert.equal(r.stack.ci, 'none');
  assert.ok(!('ciFile' in r) && !('ciFile' in r.stack));
});

test('gate lint config: a gate config with the strict preset is reported next to the main state', () => {
  const r = detectStack(proj({
    'package.json': REACT, 'eslint.config.mjs': 'export default [];\n',
    'a11y.config.json': cfg('eslint.a11y.config.mjs'), 'eslint.a11y.config.mjs': STRICT,
  }));
  assert.equal(r.hints.react.state, 'recommend');
  assert.deepEqual(r.hints.react.gate, { file: 'eslint.a11y.config.mjs', state: 'present', preset: 'strict' });
});

test('gate lint config: missing file, invalid config or escaping path give no gate key', () => {
  const missing = detectStack(proj({ 'package.json': REACT, 'a11y.config.json': cfg('nope.mjs') }));
  assert.ok(!('gate' in missing.hints.react));
  const invalid = detectStack(proj({ 'package.json': REACT, 'a11y.config.json': '{ nope' }));
  assert.ok(!('gate' in invalid.hints.react));
  const outer = proj({ 'outside.mjs': STRICT });
  const d = proj({ 'package.json': REACT, 'a11y.config.json': cfg('../outside.mjs') });
  assert.ok(!('gate' in detectStack(d).hints.react));
  const abs = proj({ 'package.json': REACT, 'a11y.config.json': cfg(join(outer, 'outside.mjs')) });
  assert.ok(!('gate' in detectStack(abs).hints.react));
});

test('gate lint config: a symlink leading outside the project gives no gate key', () => {
  const outer = proj({ 'outside.mjs': STRICT });
  const d = proj({ 'package.json': REACT, 'a11y.config.json': cfg('link.mjs') });
  symlinkSync(join(outer, 'outside.mjs'), join(d, 'link.mjs'));
  assert.ok(!('gate' in detectStack(d).hints.react));
});

test('baseUrlHint from a11y.config.json stack.app.baseUrl: not unknown, wins over guesses', () => {
  const d = project({
    'package.json': JSON.stringify({ scripts: { dev: 'next dev' } }),
    '.env.example': 'PORT=3002\n',
    'a11y.config.json': JSON.stringify({ stack: { app: { start: 'npm run dev', baseUrl: 'http://localhost:3000' } } }),
  });
  const r = detectStack(d);
  assert.deepEqual(r.baseUrlHint, { value: 'http://localhost:3000', from: 'a11y.config.json' });
  assert.ok(!r.unknown.includes('app.baseUrl'));
});

test('baseUrlHint: no config, no field, a non-URL or bad JSON behave as before', () => {
  const cases = {
    none: undefined,
    nofield: JSON.stringify({ stack: { app: { start: 'x' } } }),
    nonurl: JSON.stringify({ stack: { app: { baseUrl: '/app' } } }),
    bad: '{ not json',
  };
  for (const [name, cfg] of Object.entries(cases)) {
    const d = project({
      'package.json': JSON.stringify({ scripts: { dev: 'next dev' } }),
      ...(cfg !== undefined && { 'a11y.config.json': cfg }),
    });
    const r = detectStack(d);
    assert.deepEqual(r.baseUrlHint, { value: 'http://localhost:3000', from: 'package.json scripts.dev' }, name);
    assert.ok(r.unknown.includes('app.baseUrl'), name);
  }
});
