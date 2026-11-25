#!/usr/bin/env node
// Fills scripts/gate/ci/github-actions.yml from a11y.config.json and deletes the blocks the project does not use.
// Usage: node fill.mjs --config a11y.config.json [--skill-path tools/a11y] [--no-nvmrc] [--no-project-install] [--out .github/workflows/a11y.yml]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const TEMPLATE = resolve(dirname(fileURLToPath(import.meta.url)), 'github-actions.yml');
const MARK = /^\s*# a11y:(block (\S+)|else|end)\s*$/;

/** Parse the template lines into a tree: plain lines and { name, yes, no } blocks (`no` = after `# a11y:else`). */
export function parseBlocks(text) {
  const root = [];
  const stack = [{ nodes: root }];
  for (const line of text.split('\n')) {
    const m = MARK.exec(line);
    const top = stack[stack.length - 1];
    if (!m) { top.nodes.push(line); continue; }
    if (m[2]) {
      const block = { name: m[2], yes: [], no: [] };
      top.nodes.push(block);
      stack.push({ block, nodes: block.yes });
    } else if (m[1] === 'else') {
      if (stack.length < 2) throw new Error('`# a11y:else` outside a block');
      top.nodes = top.block.no;
    } else {
      if (stack.length < 2) throw new Error('`# a11y:end` without a block');
      stack.pop();
    }
  }
  if (stack.length > 1) throw new Error(`block "${stack[stack.length - 1].block.name}" is never closed`);
  return root;
}

/** Keep the blocks named in `used`; a deleted block leaves its `else` part. */
export function render(nodes, used) {
  return nodes.flatMap((n) => (typeof n === 'string' ? [n] : render(used.has(n.name) ? n.yes : n.no, used)));
}

const unique = (xs) => [...new Set(xs)];

/** Where the lint command writes its report: `-o file`, `--output-file file` or `> file`; else a default name. */
export function lintReportPath(command = '') {
  const m = /(?:\s-o|\s--output-file)[ =]+(\S+)/.exec(command) ?? /\s>\s*(\S+)/.exec(command);
  return m ? m[1] : 'a11y-lint-report.json';
}

/** Environment variable names the flows need: the `valueEnv` of fill steps (also in setup flows). */
export function envNames(config) {
  return unique((config.flows ?? []).flatMap((f) => f.steps.map((s) => s.valueEnv).filter(Boolean))).sort();
}

/**
 * Fill the template. `options`: skillPath (where the kit folder is committed), nvmrc, projectInstall (default: true,
 * except for a plain-HTML project, which has no package.json). Throws when something the used blocks need is missing.
 */
export function fillTemplate(template, config, { skillPath = 'tools/a11y', nvmrc, projectInstall } = {}) {
  const html = config.stack?.framework === 'html';
  const lint = config.stack?.lint ?? {};
  const hasLint = !!lint.tool && lint.tool !== 'none' && !!lint.command;
  const hasWalk = (config.flows ?? []).length > 0;
  if (lint.tool && lint.tool !== 'none' && !lint.command) throw new Error('stack.lint.command is missing: it is what CI runs to produce the lint report');
  if (!hasLint && !hasWalk) throw new Error('nothing to gate: the config has no flows and no lint command');
  const app = config.stack?.app ?? {};
  if (hasWalk && (!app.start || !app.baseUrl)) throw new Error('stack.app.start and stack.app.baseUrl are needed to walk the flows in CI');
  const mock = config.stack?.mockBackend?.start;
  const env = envNames(config);
  const used = new Set();
  if (nvmrc ?? !html) used.add('node-from-nvmrc');
  if (projectInstall ?? !html) used.add('project-install');
  if (mock && hasWalk) used.add('mock-backend');
  if (env.length) used.add('env');
  if (hasLint) used.add('lint');
  if (hasWalk) used.add('walk');
  const body = template.slice(template.indexOf('\nname: a11y') + 1);
  const report = hasLint ? lintReportPath(lint.command) : '';
  const map = {
    '<PATH_TO_SKILL>': skillPath, '<LINT_COMMAND>': (lint.command ?? '').replace(/\n/g, '\n          '), '<APP_START>': app.start,
    '<BASE_URL>': app.baseUrl, '<MOCK_BACKEND_START>': mock, '<LINT_ARGS>': report ? `--lint ${report}` : '', '<LINT_REPORT>': report,
  };
  const lines = render(parseBlocks(body), used).flatMap((line) => {
    if (line.includes('<ENV_NAMES>')) return env.map((n) => line.replace('<ENV_NAMES>', `${n}: \${{ secrets.${n} }}`));
    if (line.includes('<LINT_REPORT>') && !report) return [];
    return [line.replace(/<[A-Z_]+>/g, (p) => map[p] ?? p).replace(/ +$/, '')];
  });
  const out = `# Generated from the a11y kit's github-actions.yml by fill.mjs. Edit freely.\n${lines.join('\n').replace(/\n{3,}/g, '\n\n')}`;
  const left = out.match(/<[A-Z_]+>/g);
  if (left) throw new Error(`placeholders left unfilled: ${unique(left).join(', ')}`);
  return out;
}

export function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: {
    config: { type: 'string', default: 'a11y.config.json' }, 'skill-path': { type: 'string', default: 'tools/a11y' },
    out: { type: 'string', default: '.github/workflows/a11y.yml' }, 'no-nvmrc': { type: 'boolean', default: false }, 'no-project-install': { type: 'boolean', default: false },
  } });
  const config = JSON.parse(readFileSync(values.config, 'utf8'));
  const text = fillTemplate(readFileSync(TEMPLATE, 'utf8'), config, { skillPath: values['skill-path'], nvmrc: values['no-nvmrc'] ? false : undefined, projectInstall: values['no-project-install'] ? false : undefined });
  mkdirSync(dirname(resolve(values.out)), { recursive: true });
  writeFileSync(values.out, text);
  console.log(`Wrote ${values.out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (e) { console.error(`Could not fill the CI template: ${e.message}`); process.exit(1); }
}
