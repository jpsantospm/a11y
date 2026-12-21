#!/usr/bin/env node
// Detects the `stack` part of a11y.config.json by reading files only. Never runs project code.
import { existsSync, readFileSync, realpathSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { runIfMain } from '../cli.mjs';

const first = (dir, names) => names.find((n) => existsSync(join(dir, n)));
const hasFile = (dir, re) => { try { return readdirSync(dir).some((f) => re.test(f)); } catch { return false; } };

const SKIP_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build']);
const PREFERRED_DIRS = ['public', 'src'];

/** Where the .html files are: "." (root), a first-level folder, or undefined. Looks no deeper. */
function findHtmlDir(dir) {
  if (hasFile(dir, /\.html?$/)) return '.';
  let folders = [];
  try {
    folders = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name))
      .map((e) => e.name);
  } catch { /* unreadable */ }
  folders.sort((a, b) => (PREFERRED_DIRS.indexOf(a) + 1 || 99) - (PREFERRED_DIRS.indexOf(b) + 1 || 99) || a.localeCompare(b));
  return folders.find((f) => hasFile(join(dir, f), /\.html?$/));
}

// Markers that an a11y preset or rule is turned on in the ESLint config text (read, never run).
// The imported name varies (jsxA11y, pluginVueA11y, angular), so find the import's binding first.
const bindingOf = (text, pkg) => {
  const re = new RegExp(`(?:import\\s+(?:\\*\\s+as\\s+)?([\\w$]+)\\s+from|(?:const|let|var)\\s+([\\w$]+)\\s*=\\s*require\\()\\s*['"]${pkg}['"]`);
  const m = text.match(re);
  return m?.[1] ?? m?.[2];
};
const usesConfigs = (text, pkg, key) => {
  const b = bindingOf(text, pkg);
  return !!b && new RegExp(`${b.replace(/\$/g, '\\$')}\\s*\\.\\s*${key}\\s*(?:\\.|\\[)`).test(text);
};
const ruleOn = (text, rule) => {
  const m = text.match(new RegExp(`['"]${rule}['"]\\s*:\\s*(\\[\\s*)?(['"]?)(\\w+)\\2`));
  return !!m && !['off', '0'].includes(m[3]);
};
const A11Y_ON = {
  react: (t) => usesConfigs(t, 'eslint-plugin-jsx-a11y', '(?:flatConfigs|configs)') || /jsx-a11y\//.test(t),
  vue: (t) => usesConfigs(t, 'eslint-plugin-vuejs-accessibility', 'configs') || /vuejs-accessibility\//.test(t),
  angular: (t) => /templateAccessibility|template-accessibility|@angular-eslint\/template\/accessibility/.test(t),
  svelte: (t) => ruleOn(t, 'svelte/valid-compile'), // not in the plugin's recommended preset
};

const reactPreset = (t) => {
  const b = bindingOf(t, 'eslint-plugin-jsx-a11y');
  const via = (name) => (b && new RegExp(`${b.replace(/\$/g, '\\$')}\\s*\\.\\s*(?:flatConfigs|configs)\\s*(?:\\.\\s*${name}\\b|\\[\\s*['"]${name}['"])`).test(t))
    || new RegExp(`jsx-a11y/${name}['"]`).test(t) && !new RegExp(`jsx-a11y/${name}['"]\\s*:`).test(t);
  if (via('strict')) return 'strict';
  if (via('recommended')) return 'recommended';
  return /jsx-a11y\//.test(t) ? 'rules' : undefined;
};

/** Directories to look for CI files in: the folder, then each parent up to the git root. Never the home folder or above; no git → the folder only. */
function ciDirs(dir) {
  const home = resolve(homedir());
  let cur = resolve(dir);
  const chain = [dir];
  while (!existsSync(join(cur, '.git'))) {
    const up = dirname(cur);
    if (up === cur || up === home) return [dir];
    cur = up;
    chain.push(cur);
  }
  return cur === home ? [dir] : chain;
}

/** Meta frameworks detect reports in `stack.metaFramework`, by the dependency that names each. The base `framework` is unchanged. */
const META_PACKAGES = Object.freeze({ next: 'next', nuxt: 'nuxt', sveltekit: '@sveltejs/kit', 'react-router': '@react-router/dev' });
export const META_FRAMEWORKS = Object.freeze(Object.keys(META_PACKAGES));

// Dev-script commands read for an address hint. `starts` says whether the token after the command name makes it a dev
// server (a bare `next` is `next dev`); `env` lists the port variables the tool reads, first wins; a port flag beats them.
const NEXT_NUXT_FLAGS = Object.freeze(['-p', '--port']);
const DEV_COMMANDS = Object.freeze([
  Object.freeze({ names: ['next'], starts: (t) => t === undefined || t === 'dev' || t.startsWith('-'), port: 3000, flags: NEXT_NUXT_FLAGS, env: ['PORT'] }),
  Object.freeze({ names: ['nuxt', 'nuxi'], starts: (t) => t === 'dev', port: 3000, flags: NEXT_NUXT_FLAGS, env: ['NUXT_PORT', 'NITRO_PORT', 'PORT'] }),
  Object.freeze({ names: ['react-router'], starts: (t) => t === 'dev', port: 5173, flags: ['--port'], env: [] }),
  Object.freeze({ names: ['vite'], starts: (t) => t === undefined || t === 'dev' || t === 'serve' || t.startsWith('-'), port: 5173, flags: ['--port'], env: [] }),
]);

const unquote = (t) => t.replace(/^(["'])(.*)\1$/, '$2');
const PORT = /^\d+$/;

/** Last port flag in the args: a number, null when it is set but unreadable (`$X`, no value), undefined when absent. */
function flagPort(args, flags) {
  let found;
  args.forEach((raw, i) => {
    const t = unquote(raw);
    const eq = flags.find((f) => f.startsWith('--') && t.startsWith(`${f}=`));
    const value = eq ? unquote(t.slice(eq.length + 1)) : flags.includes(t) ? (args[i + 1] === undefined ? '' : unquote(args[i + 1])) : undefined;
    if (value !== undefined) found = PORT.test(value) ? value : null;
  });
  return found;
}

/** The port of a known dev command in package.json scripts.dev; undefined for any other script, and when the port is set in a way that can't be read. */
function devScriptHint(pkg) {
  const dev = pkg?.scripts?.dev;
  if (typeof dev !== 'string') return undefined;
  const env = {}; // NAME=value seen so far, also across `&&` (Windows `set PORT=4000&&next dev`)
  for (const segment of dev.split(/&&|\|\||[;|&]/)) {
    const tokens = segment.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
      const assign = unquote(tokens[i]).match(/^([A-Za-z_]\w*)=(.*)$/s);
      if (assign) { env[assign[1]] = unquote(assign[2]); continue; }
      const cmd = DEV_COMMANDS.find((c) => c.names.includes(tokens[i]) && c.starts(tokens[i + 1]));
      if (!cmd) continue;
      const flag = flagPort(tokens.slice(i + 1), cmd.flags);
      if (flag === null) return undefined;
      let port = flag;
      if (port === undefined) {
        const name = cmd.env.find((n) => n in env);
        if (name && !PORT.test(env[name])) return undefined;
        port = name ? env[name] : String(cmd.port);
      }
      return { value: `http://localhost:${port}`, from: 'package.json scripts.dev' };
    }
  }
}

/** BASE_URL / APP_URL / PORT from .env.example, then .env.sample. Never .env. */
function baseUrlHint(dir) {
  for (const f of ['.env.example', '.env.sample']) {
    let text;
    try { text = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
    const get = (k) => text.match(new RegExp(`^[ \\t]*(?:export[ \\t]+)?${k}[ \\t]*=[ \\t]*(?:"([^"\\n]*)"|'([^'\\n]*)'|([^\\s#]*))`, 'm'))?.slice(1).find((v) => v);
    const url = ['BASE_URL', 'APP_URL', 'VITE_BASE_URL'].map(get).find((v) => v && /^https?:\/\//.test(v));
    if (url) return { value: url, from: f };
    const port = get('PORT');
    if (port && /^\d+$/.test(port)) return { value: `http://localhost:${port}`, from: f };
  }
}

/** stack.app.baseUrl already set in a11y.config.json (an http(s) URL only). Never throws; unparseable or absent gives undefined. */
function configBaseUrl(dir) {
  try {
    const url = JSON.parse(readFileSync(join(dir, 'a11y.config.json'), 'utf8'))?.stack?.app?.baseUrl;
    if (typeof url === 'string' && /^https?:\/\/\S+$/.test(url)) return { value: url, from: 'a11y.config.json' };
  } catch { /* none, unreadable or invalid */ }
}

/** Text of the gate-only lint config named in a11y.config.json (stack.lint.config), only when it stays inside the project. Never throws. */
function readGateConfig(dir) {
  try {
    const file = JSON.parse(readFileSync(join(dir, 'a11y.config.json'), 'utf8'))?.stack?.lint?.config;
    if (typeof file !== 'string' || !file) return;
    const rel = relative(resolve(dir), resolve(dir, file));
    if (isAbsolute(file) || !rel || rel.startsWith('..') || isAbsolute(rel)) return;
    const real = relative(realpathSync(dir), realpathSync(join(dir, file))); // a symlink must not lead outside
    if (!real || real.startsWith('..') || isAbsolute(real)) return;
    return { file, text: readFileSync(join(dir, file), 'utf8') };
  } catch { /* none, unreadable or invalid */ }
}

export function detectStack(dir) {
  const unknown = [];
  let pkg = null;
  try { pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); } catch { /* none */ }
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const has = (...n) => n.some((x) => x in deps);

  let framework;
  if (has('react', 'next')) framework = 'react';
  else if (has('vue', 'nuxt')) framework = 'vue';
  else if (has('@angular/core')) framework = 'angular';
  else if (has('svelte', '@sveltejs/kit')) framework = 'svelte';
  else if (pkg) framework = 'other';
  const isPhp = existsSync(join(dir, 'composer.json'));
  let htmlDir;
  if (!framework && !isPhp) {
    htmlDir = findHtmlDir(dir);
    if (htmlDir) framework = 'html';
  }
  if (!framework && isPhp) framework = 'other';
  if (!framework) unknown.push('framework');
  const metaFramework = META_FRAMEWORKS.find((m) => has(META_PACKAGES[m]));

  let e2e = { runner: 'none' };
  const pw = first(dir, ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs']);
  const cy = first(dir, ['cypress.config.ts', 'cypress.config.js', 'cypress.config.mjs']);
  const wdio = first(dir, ['wdio.conf.ts', 'wdio.conf.js']);
  if (pw || has('@playwright/test')) e2e = { runner: 'playwright', ...(pw && { config: pw }) };
  else if (cy || has('cypress')) e2e = { runner: 'cypress', ...(cy && { config: cy }) };
  else if (wdio || has('webdriverio', '@wdio/cli')) e2e = { runner: 'webdriverio', ...(wdio && { config: wdio }) };

  let lint = { tool: 'none' };
  const esl = first(dir, ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts',
    '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.yml', '.eslintrc.yaml', '.eslintrc']);
  // The project's own config is detection output only. stack.lint.config is the gate-only config setup writes.
  let mainConfig;
  if (esl || has('eslint')) { lint = { tool: 'eslint' }; mainConfig = esl; }

  const hvConfig = first(dir, ['.htmlvalidate.json', '.htmlvalidate.js', '.htmlvalidate.cjs']);
  if (lint.tool === 'none' && (has('html-validate') || hvConfig)) {
    lint = { tool: 'html-validate' };
    mainConfig = hvConfig;
  }

  // PHP: composer.json, framework hints, Pest. Read only.
  let php;
  try {
    const composer = JSON.parse(readFileSync(join(dir, 'composer.json'), 'utf8'));
    const req = { ...composer.require, ...composer['require-dev'] };
    const hasReq = (re) => Object.keys(req).some((k) => re.test(k));
    const phpFramework = hasReq(/^laravel\/framework$/) ? 'laravel'
      : hasReq(/^symfony\/(framework-bundle|symfony)$/) ? 'symfony'
      : hasReq(/^drupal\/(core|core-recommended)$/) ? 'drupal'
      : (hasReq(/^johnpbloch\/wordpress/) || existsSync(join(dir, 'wp-config.php')) || existsSync(join(dir, 'wp-content'))) ? 'wordpress'
      : 'plain';
    php = { framework: phpFramework, pest: hasReq(/^pestphp\/pest/) };
  } catch { /* no composer.json */ }

  // Per stack: is the a11y preset turned on in the config (present), or not (recommend)?
  // "Installed" (package or import) is reported but never counts as turned on.
  const eslintText = esl ? (() => { try { return readFileSync(join(dir, esl), 'utf8'); } catch { return ''; } })() : '';
  const installed = (...names) => has(...names) || names.some((n) => eslintText.includes(n));
  const hints = {};
  const hint = (id, isInstalled, isOn) => { hints[id] = { state: isOn ? 'present' : 'recommend', installed: !!isInstalled }; };
  // The gate-only config named by stack.lint.config in a11y.config.json: same checks on its text, reported as hints.<id>.gate.
  const gate = readGateConfig(dir);
  const addGate = (id) => {
    if (!gate || !A11Y_ON[id]) return;
    const on = A11Y_ON[id](gate.text);
    const preset = id === 'react' && on ? reactPreset(gate.text) : undefined;
    hints[id].gate = { file: gate.file, state: on ? 'present' : 'recommend', ...(preset && { preset }) };
  };
  if (framework === 'react') {
    hint('react', installed('eslint-plugin-jsx-a11y'), A11Y_ON.react(eslintText));
    const preset = reactPreset(eslintText);
    if (hints.react.state === 'present' && preset) hints.react.preset = preset;
  }
  if (framework === 'vue') hint('vue', installed('eslint-plugin-vuejs-accessibility'), A11Y_ON.vue(eslintText));
  if (framework === 'angular') hint('angular', installed('angular-eslint', '@angular-eslint/eslint-plugin-template', 'html-validate-angular'), A11Y_ON.angular(eslintText));
  if (framework === 'svelte') hint('svelte', installed('eslint-plugin-svelte'), A11Y_ON.svelte(eslintText));
  if ((framework === 'html' || framework === 'other') && !php) hint('vanilla', installed('html-validate'), installed('html-validate'));
  if (php) hint('php', false, false); // server-rendered: the walk lints the rendered HTML, never "installed" here
  for (const id of ['react', 'vue', 'angular', 'svelte']) if (hints[id]) addGate(id);
  const recommend = Object.keys(hints).filter((id) => hints[id].state === 'recommend');
  const present = Object.keys(hints).filter((id) => hints[id].state === 'present');

  let ci = 'none';
  let ciFile;
  for (const d of ciDirs(dir)) {
    if (existsSync(join(d, '.github/workflows'))) { ci = 'github-actions'; ciFile = '.github/workflows'; }
    else if (existsSync(join(d, '.gitlab-ci.yml'))) { ci = 'gitlab'; ciFile = '.gitlab-ci.yml'; }
    else if ((ciFile = first(d, ['.circleci', 'Jenkinsfile', 'azure-pipelines.yml', 'bitbucket-pipelines.yml']))) ci = 'other';
    if (ci !== 'none') break;
  }

  const scripts = pkg?.scripts ?? {};
  const name = ['dev', 'start', 'serve'].find((s) => s in scripts);
  const stack = { framework: framework ?? 'other', ...(metaFramework && { metaFramework }), e2e, lint, ci };
  if (name && !php) stack.app = { start: name === 'start' ? 'npm start' : `npm run ${name}` };
  else unknown.push('app.start'); // with PHP the package.json scripts only build assets, so the start is always asked
  const configUrl = configBaseUrl(dir); // the config wins over every guess
  if (!configUrl) unknown.push('app.baseUrl'); // a port in a script is a guess; without a configured value setup asks
  const urlHint = configUrl ?? baseUrlHint(dir) ?? (php ? undefined : devScriptHint(pkg)); // with PHP, package.json scripts only build assets
  return {
    stack, unknown,
    ...(ciFile && { ciFile }), // detection output, not config
    ...(urlHint && { baseUrlHint: urlHint }), recommend, present, hints,
    lint: { ...(mainConfig && { mainConfig }) }, // detection output, not config
    ...(htmlDir && { htmlDir }),
    ...(php && { php }),
  };
}

export function main(argv = process.argv.slice(2)) {
  console.log(JSON.stringify(detectStack(argv[0] ?? process.cwd()), null, 2));
  return 0;
}

runIfMain(import.meta.url, main, { prefix: 'a11y detect: ' });
