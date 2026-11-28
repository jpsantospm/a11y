#!/usr/bin/env node
// Fills scripts/gate/ci/github-actions.yml from a11y.config.json and deletes the blocks the project does not use.
// It reads the project next to the config: Node version file, lockfile (npm, pnpm or yarn), where the kit folder sits.
// Usage: node fill.mjs --config a11y.config.json [--skill-path <kit folder>] [--write [--force] [--out <file>]]
// It prints the workflow to stdout. --write saves it (to .github/workflows/a11y.yml; in a subfolder of a git repository, to <git root>/.github/workflows/a11y-<folder>.yml, with the working directory set); it refuses to replace an existing file unless --force.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve, relative, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';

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

/** Where the lint command writes its report: `-o file`, `--output-file file`, html-validate's `-f json=file` or `> file`; else a default name. */
export function lintReportPath(command = '') {
  const val = '((?:[^\\s"\']|"[^"]*"|\'[^\']*\')+)';
  const unquote = (v) => v.replace(/["']/g, '');
  const out = new RegExp(`(?:\\s-o|\\s--output-file)[ =]+${val}`).exec(command) ?? new RegExp(`\\s>\\s*${val}`).exec(command);
  if (out) return unquote(out[1]);
  // `-f json=file`, `--formatter json=file`, `-f text,json=file`: the formatter list is comma separated; the one with `=` names a file.
  const fm = new RegExp(`\\s(?:-f|--formatter)[ =]+${val}`).exec(command);
  const files = fm ? unquote(fm[1]).split(',').filter((e) => e.includes('=')).map((e) => e.split('=')) : [];
  const pick = files.find(([name]) => name === 'json') ?? files[0];
  return pick ? pick.slice(1).join('=') : 'a11y-lint-report.json';
}

/** Environment variable names the flows need: the `valueEnv` of fill steps (also in setup flows). */
export function envNames(config) {
  return unique((config.flows ?? []).flatMap((f) => f.steps.map((s) => s.valueEnv).filter(Boolean))).sort();
}

const LOCKFILES = [['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm'], ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn']];
const INSTALL = { npm: 'npm ci', pnpm: 'pnpm install --frozen-lockfile', yarn: 'yarn install --immutable', 'yarn-classic': 'yarn install --frozen-lockfile' };

/** What the CI job needs to know about the project folder: Node version file and package manager (null = no package.json). */
export function detectProject(dir) {
  const nodeVersionFile = ['.nvmrc', '.node-version'].find((f) => existsSync(join(dir, f))) ?? null;
  if (!existsSync(join(dir, 'package.json'))) return { nodeVersionFile, packageManager: null };
  const lock = LOCKFILES.find(([f]) => existsSync(join(dir, f)));
  if (!lock) throw new Error(`${join(dir, 'package.json')} has no lockfile (package-lock.json, pnpm-lock.yaml or yarn.lock): commit one, CI installs from it`);
  // `--immutable` exists only on Yarn 2+ (Berry), which has a .yarnrc.yml; a yarn.lock without one is Yarn 1 (classic).
  const yarnClassic = lock[1] === 'yarn' && !existsSync(join(dir, '.yarnrc.yml'));
  return { nodeVersionFile, packageManager: yarnClassic ? 'yarn-classic' : lock[1] };
}

/** The kit folder as a path relative to the config's folder (fill.mjs sits at <kit>/scripts/gate/ci). */
export function defaultSkillPath(configDir, kitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')) {
  const rel = relative(resolve(configDir), kitRoot);
  if (rel.startsWith('..')) throw new Error(`the kit folder (${kitRoot}) is not inside ${resolve(configDir)}: pass --skill-path`);
  return rel.split(sep).join('/') || '.';
}

/**
 * Fill the template. `options`: skillPath (kit folder relative to the repo root) and `project` ({ nodeVersionFile,
 * packageManager }, from detectProject) and projectPath (the project folder relative to the git root; '' when it is the root).
 * Throws when something the used blocks need is missing.
 */
export function fillTemplate(template, config, { skillPath = '.agents/skills/a11y', project = { nodeVersionFile: null, packageManager: null }, projectPath = '' } = {}) {
  const lint = config.stack?.lint ?? {};
  const hasLint = !!lint.tool && lint.tool !== 'none' && !!lint.command;
  // Light is lint-only, unless the person chose the walk gate on a PHP project (gate.lightOnPhp: "walk").
  const walkAllowed = config.triage?.track !== 'Light' || config.gate?.lightOnPhp === 'walk';
  const hasWalk = (config.flows ?? []).length > 0 && walkAllowed;
  if (lint.tool && lint.tool !== 'none' && !lint.command) throw new Error('stack.lint.command is missing: it is what CI runs to produce the lint report');
  if (!hasLint && !hasWalk) throw new Error('nothing to gate: the config has no lint command, and no flows to walk (Light only walks when gate.lightOnPhp is "walk")');
  const app = config.stack?.app ?? {};
  if (hasWalk && (!app.start || !app.baseUrl)) throw new Error('stack.app.start and stack.app.baseUrl are needed to walk the flows in CI');
  const mock = config.stack?.mockBackend?.start;
  const appSetup = hasWalk ? (app.setup ?? []) : [];
  const env = envNames(config);
  const pmName = project.packageManager;
  const used = new Set();
  if (project.nodeVersionFile) used.add('node-from-nvmrc');
  if (pmName) used.add('project-install');
  if (pmName === 'pnpm' || pmName === 'yarn') used.add(pmName);
  if (appSetup.length) used.add('app-setup');
  if (mock && hasWalk) used.add('mock-backend');
  if (env.length) used.add('env');
  if (hasLint) used.add('lint');
  // The kit's packages are needed by the walk, and by a lint command that runs from the kit folder (`--prefix <skill>`).
  if (hasWalk || (hasLint && /--prefix[ =]/.test(lint.command))) used.add('kit-install');
  if (hasWalk) used.add('walk');
  if (projectPath) used.add('subfolder');
  const body = template.slice(template.indexOf('\nname: a11y') + 1);
  const report = hasLint ? lintReportPath(lint.command) : '';
  const lockfile = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock', 'yarn-classic': 'yarn.lock' }[pmName];
  const map = {
    '<PROJECT_PATH>': projectPath, '<PROJECT_PREFIX>': projectPath ? `${projectPath}/` : '', '<LOCKFILE>': lockfile,
    '<PATH_TO_SKILL>': skillPath, '<LINT_COMMAND>': (lint.command ?? '').replace(/\n/g, '\n          '), '<APP_START>': app.start,
    '<BASE_URL>': app.baseUrl, '<MOCK_BACKEND_START>': mock, '<LINT_ARGS>': report ? `--lint ${/\s/.test(report) ? `"${report}"` : report}` : '', '<LINT_REPORT>': report,
    '<NODE_VERSION_FILE>': project.nodeVersionFile, '<PM_CACHE>': pmName === 'yarn-classic' ? 'yarn' : pmName, '<INSTALL_COMMAND>': INSTALL[pmName],
  };
  const lines = render(parseBlocks(body), used).flatMap((line) => {
    if (line.includes('<ENV_NAMES>')) return env.map((n) => line.replace('<ENV_NAMES>', `${n}: \${{ secrets.${n} }}`));
    if (line.includes('<APP_SETUP>')) return appSetup.map((c) => line.replace('<APP_SETUP>', c));
    if (line.includes('<LINT_REPORT>') && !report) return [];
    return [line.replace(/<[A-Z_]+>/g, (p) => map[p] ?? p).replace(/ +$/, '')];
  });
  const out = `# Generated from the a11y kit's github-actions.yml by fill.mjs. Edit freely.\n${lines.join('\n').replace(/\n{3,}/g, '\n\n')}`;
  const left = out.match(/<[A-Z_]+>/g);
  if (left) throw new Error(`placeholders left unfilled: ${unique(left).join(', ')}`);
  return out;
}

/** The project folder's path from the git root (posix, '' when it is the root or there is no git), and the root itself. */
export function gitLocation(dir) {
  const r = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout.trim()) return { root: resolve(dir), projectPath: '' };
  const root = realpathSync(r.stdout.trim());
  const rel = relative(root, realpathSync(dir));
  return { root, projectPath: rel.split(sep).join('/') };
}

export function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: {
    config: { type: 'string', default: 'a11y.config.json' }, 'skill-path': { type: 'string' },
    out: { type: 'string' }, write: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
  } });
  const config = JSON.parse(readFileSync(values.config, 'utf8'));
  const dir = dirname(resolve(values.config));
  const { root, projectPath } = gitLocation(dir);
  const text = fillTemplate(readFileSync(TEMPLATE, 'utf8'), config, { skillPath: values['skill-path'] ?? defaultSkillPath(dir), project: detectProject(dir), projectPath });
  // A subfolder of a repository: GitHub only reads <git root>/.github/workflows, and two apps must not share a file name.
  const out = values.out ?? (projectPath ? join(root, '.github', 'workflows', `a11y-${projectPath.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.yml`) : '.github/workflows/a11y.yml');
  if (!values.write) { process.stdout.write(text.endsWith('\n') ? text : `${text}\n`); return; }
  if (existsSync(out) && !values.force) throw new Error(`${out} exists: use --force to replace it`);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, text);
  console.log(`Wrote ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (e) { console.error(`Could not fill the CI template: ${e.message}`); process.exit(1); }
}
