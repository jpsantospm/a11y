#!/usr/bin/env node
// Detects the `stack` part of a11y.config.json by reading files only. Never runs project code.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const first = (dir, names) => names.find((n) => existsSync(join(dir, n)));
const hasFile = (dir, re) => { try { return readdirSync(dir).some((f) => re.test(f)); } catch { return false; } };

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
  else if (hasFile(dir, /\.html?$/)) framework = 'html';
  if (!framework) unknown.push('framework');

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
  if (esl || has('eslint')) lint = { tool: 'eslint', ...(esl && { config: esl }) };

  if (lint.tool === 'none' && (has('html-validate') || first(dir, ['.htmlvalidate.json', '.htmlvalidate.js', '.htmlvalidate.cjs']))) {
    lint = { tool: 'html-validate', ...(first(dir, ['.htmlvalidate.json', '.htmlvalidate.js', '.htmlvalidate.cjs']) && { config: first(dir, ['.htmlvalidate.json', '.htmlvalidate.js', '.htmlvalidate.cjs']) }) };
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

  // Which a11y linters are already in place, which stacks setup should propose one for.
  const eslintText = esl ? (() => { try { return readFileSync(join(dir, esl), 'utf8'); } catch { return ''; } })() : '';
  const installed = (...names) => has(...names) || names.some((n) => eslintText.includes(n));
  const stackIds = [];
  if (framework === 'react') stackIds.push(['react', installed('eslint-plugin-jsx-a11y')]);
  if (framework === 'vue') stackIds.push(['vue', installed('eslint-plugin-vuejs-accessibility')]);
  if (framework === 'angular') stackIds.push(['angular', installed('@angular-eslint/eslint-plugin-template', 'html-validate-angular')]);
  if (framework === 'svelte') stackIds.push(['svelte', installed('eslint-plugin-svelte')]);
  if ((framework === 'html' || framework === 'other') && !php) stackIds.push(['vanilla', installed('html-validate')]);
  if (php) stackIds.push(['php', false]); // server-rendered: the walk lints the rendered HTML, never "installed" here
  const recommend = stackIds.filter(([, ok]) => !ok).map(([id]) => id);
  const present = stackIds.filter(([, ok]) => ok).map(([id]) => id);

  let ci = 'none';
  if (existsSync(join(dir, '.github/workflows'))) ci = 'github-actions';
  else if (existsSync(join(dir, '.gitlab-ci.yml'))) ci = 'gitlab';
  else if (first(dir, ['.circleci', 'Jenkinsfile', 'azure-pipelines.yml', 'bitbucket-pipelines.yml'])) ci = 'other';

  const scripts = pkg?.scripts ?? {};
  const name = ['dev', 'start', 'serve'].find((s) => s in scripts);
  const stack = { framework: framework ?? 'other', e2e, lint, ci };
  if (name) stack.app = { start: name === 'start' ? 'npm start' : `npm run ${name}` };
  else unknown.push('app.start');
  unknown.push('app.baseUrl'); // a port in a script is a guess; setup always asks
  return { stack, unknown, recommend, present, ...(php && { php }) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  console.log(JSON.stringify(detectStack(process.argv[2] ?? process.cwd()), null, 2));
}
