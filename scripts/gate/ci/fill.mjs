#!/usr/bin/env node
// Fills scripts/gate/ci/github-actions.yml from a11y.config.json and deletes the blocks the project does not use.
// It reads the project next to the config: Node version file, lockfile (npm, pnpm or yarn). The workflow runs the CLI with npx, pinned to kit.commit.
// The commit is written once, as the job env A11Y_COMMIT; `<a11y>` in stack.lint.command becomes the pinned npx command.
// Usage: node fill.mjs --config a11y.config.json [--write [--force] [--out <file>]]
// It prints the workflow to stdout. --write saves it (to .github/workflows/a11y.yml; in a subfolder of a git repository, to <git root>/.github/workflows/a11y-<folder>.yml, with the working directory set); it refuses to replace an existing file unless --force.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve, relative, join, sep } from 'node:path';
import { runIfMain } from '../../cli.mjs';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { FULL_SHA, kitCommand, expandKit, kitSource } from '../../kit.mjs';
import { loadConfig, envNames, lintEnabled } from '../../config.mjs';

const TEMPLATE = resolve(import.meta.dirname, 'github-actions.yml');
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

// The CLI as the workflow runs it: the commit comes from the job's A11Y_COMMIT env, so it is written in one place.
const COMMIT_VAR = '$A11Y_COMMIT';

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

/** The Node major from an `engines.node` range; only `>=N` is accepted, anything else throws naming the value. */
export function nodeMajorFromEngines(range) {
  const m = /^>=(\d+)$/.exec(range ?? '');
  if (!m) throw new Error(`package.json engines.node is ${JSON.stringify(range)}: expected ">=N" (the Node minimum the CI workflow is filled from)`);
  return Number(m[1]);
}

// The kit's minimum Node major, read from its own package.json (it ships with the package).
export const KIT_NODE_MAJOR = nodeMajorFromEngines(JSON.parse(readFileSync(resolve(import.meta.dirname, '..', '..', '..', 'package.json'), 'utf8')).engines?.node);

// The Node major each old LTS codename stands for (`lts/iron` in .nvmrc); newer or unknown codenames and `lts/*` are not checked.
const LTS_MAJOR = Object.freeze({ argon: 4, boron: 6, carbon: 8, dubnium: 10, erbium: 12, fermium: 14, gallium: 16, hydrogen: 18, iron: 20, jod: 22 });

/** A warning line when a Node version file states a major below the kit's minimum (`20`, `v22.11.0`, `22.x`, `^20`, `~20.11`, `lts/iron`); aliases such as `lts/*` and anything unparseable give null. */
export function nodeVersionWarning(file, text) {
  const line = text.split(/\r?\n/).map((l) => l.replace(/^\ufeff/, '').trim()).find((l) => l && !l.startsWith('#')) ?? '';
  const version = /^[\^~]?v?(\d+)(?:\.(?:\d+|x|\*)){0,2}$/i.exec(line);
  const major = version ? Number(version[1]) : LTS_MAJOR[/^lts\/([a-z]+)$/i.exec(line)?.[1].toLowerCase()];
  if (major === undefined || major >= KIT_NODE_MAJOR) return null;
  return `${file} says Node ${major}; the kit needs Node ${KIT_NODE_MAJOR} or later, so the a11y job will run it below its minimum. Raise ${file} to ${KIT_NODE_MAJOR}, or change the setup-node step in the generated workflow.`;
}

/** The warning for the project's Node version file, or null when there is none or it cannot be read: the file never stops `a11y ci`. */
export function projectNodeWarning(dir, file) {
  if (!file) return null;
  try { return nodeVersionWarning(file, readFileSync(join(dir, file), 'utf8')); } catch { return null; }
}

/**
 * Fill the template from a loaded config (see config.mjs). `options`: commit (the kit commit the workflow is pinned to, 40 hex chars) and `project` ({ nodeVersionFile,
 * packageManager }, from detectProject) and projectPath (the project folder relative to the git root; '' when it is the root).
 * Throws when something the used blocks need is missing.
 */
export function fillTemplate(template, config, { commit, project = { nodeVersionFile: null, packageManager: null }, projectPath = '' } = {}) {
  if (!FULL_SHA.test(commit ?? '')) throw new Error('the kit commit is missing or not a full 40-character sha: set kit.commit in a11y.config.json');
  const lint = config.stack?.lint ?? {};
  const hasLint = lintEnabled(config);
  // Light is lint-only, unless the person chose the walk gate on a PHP project (gate.lightOnPhp: "walk").
  const walkAllowed = config.triage?.track !== 'Light' || config.gate?.lightOnPhp === 'walk';
  const hasWalk = (config.flows ?? []).length > 0 && walkAllowed;
  if (!hasLint && !hasWalk) throw new Error('nothing to gate: the config has no lint command, and no flows to walk (Light only walks when gate.lightOnPhp is "walk")');
  const app = config.stack?.app ?? {};
  if (hasWalk && (!app.start || !app.baseUrl)) throw new Error('stack.app.start and stack.app.baseUrl are needed to walk the flows in CI: the gate starts the app (and the mock) itself');
  const env = envNames(config.flows);
  const pmName = project.packageManager;
  const used = new Set();
  if (project.nodeVersionFile) used.add('node-from-nvmrc');
  if (pmName) used.add('project-install');
  if (pmName === 'pnpm' || pmName === 'yarn') used.add(pmName);
  if (env.length) used.add('env');
  if (hasLint) used.add('lint');
  if (hasWalk) used.add('walk');
  if (projectPath) used.add('subfolder');
  const body = template.slice(template.indexOf('\nname: a11y') + 1);
  const report = hasLint ? lintReportPath(lint.command) : '';
  const lockfile = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock', 'yarn-classic': 'yarn.lock' }[pmName];
  const map = {
    '<PROJECT_PATH>': projectPath, '<PROJECT_PREFIX>': projectPath ? `${projectPath}/` : '', '<LOCKFILE>': lockfile,
    '<A11Y>': kitCommand(COMMIT_VAR, kitSource(config)), '<COMMIT>': commit, '<LINT_COMMAND>': expandKit(lint.command, COMMIT_VAR, kitSource(config)).replace(/\n/g, '\n          '), '<LINT_ARGS>': report ? `--lint ${/\s/.test(report) ? `"${report}"` : report}` : '', '<LINT_REPORT>': report,
    '<NODE_VERSION_FILE>': project.nodeVersionFile, '<NODE_MAJOR>': String(KIT_NODE_MAJOR), '<PM_CACHE>': pmName === 'yarn-classic' ? 'yarn' : pmName, '<INSTALL_COMMAND>': INSTALL[pmName],
  };
  const lines = render(parseBlocks(body), used).flatMap((line) => {
    if (line.includes('<ENV_NAMES>')) return env.map((n) => line.replace('<ENV_NAMES>', `${n}: \${{ secrets.${n} }}`));
    if (line.includes('<LINT_REPORT>') && !report) return [];
    return [line.replace(/<[A-Z0-9_]+>/g, (p) => map[p] ?? p).replace(/ +$/, '')];
  });
  const out = `# Generated from the a11y kit's github-actions.yml by fill.mjs. Edit freely.\n${lines.join('\n').replace(/\n{3,}/g, '\n\n')}`;
  const left = out.match(/<[A-Z0-9_]+>/g);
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
    config: { type: 'string', default: 'a11y.config.json' },     out: { type: 'string' }, write: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
  } });
  const config = loadConfig(values.config);
  const dir = dirname(resolve(values.config));
  const { root, projectPath } = gitLocation(dir);
  const project = detectProject(dir);
  const text = fillTemplate(readFileSync(TEMPLATE, 'utf8'), config, { commit: config.kit?.commit, project, projectPath });
  const warning = projectNodeWarning(dir, project.nodeVersionFile);
  if (warning) console.error(`a11y ci: ${warning}`);
  // A subfolder of a repository: GitHub only reads <git root>/.github/workflows, and two apps must not share a file name.
  const out = values.out ?? (projectPath ? join(root, '.github', 'workflows', `a11y-${projectPath.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.yml`) : '.github/workflows/a11y.yml');
  if (!values.write) { process.stdout.write(text.endsWith('\n') ? text : `${text}\n`); return 0; }
  if (existsSync(out) && !values.force) throw new Error(`${out} exists: use --force to replace it`);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, text);
  console.log(`Wrote ${out}`);
  return 0;
}

runIfMain(import.meta.url, main, { prefix: 'a11y ci: ' });
