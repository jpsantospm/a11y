#!/usr/bin/env node
// Fills scripts/gate/ci/github-actions.yml from a11y.config.json and deletes the blocks the project does not use.
// It reads the project next to the config: Node version file, lockfile (npm, pnpm or yarn). The workflow runs the CLI with npx, pinned to kit.commit.
// The commit is written once, as the job env A11Y_COMMIT; `<a11y>` in stack.lint.command becomes the pinned npx command.
// Usage: node fill.mjs --config a11y.config.json [--script] [--write [--force] [--out <file>]]
// With --script it fills a11y-gate.sh instead, a shell script any other CI system calls (same values, same blocks; saved next to the config, mode 0755).
// It prints the workflow to stdout. --write saves it (to .github/workflows/a11y.yml; in a subfolder of a git repository, to <git root>/.github/workflows/a11y-<folder>.yml, with the working directory set); it refuses to replace an existing file unless --force.
import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync } from 'node:fs';
import { dirname, resolve, relative, join, sep } from 'node:path';
import { runIfMain } from '../../cli.mjs';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { FULL_SHA, kitCommand, expandKit, kitSource } from '../../kit.mjs';
import { loadConfig, requiredEnv, lintEnabled, selectFlows, walkedFlows } from '../../config.mjs';

const TEMPLATE = resolve(import.meta.dirname, 'github-actions.yml');
const SCRIPT_TEMPLATE = resolve(import.meta.dirname, 'a11y-gate.sh');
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

const SCRIPT_BODY = '# a11y:output-starts-here';
/** The first line of both generated files. */
const generatedHeader = (template) => `# Generated from the a11y kit's ${template} by fill.mjs.\n# Re-running \`ci --write --force\` overwrites this file: keep changes in a11y.config.json, or edit here and do not regenerate.`;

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
 * Fill the workflow template from a loaded config (see config.mjs). `options`: commit, project (see ciValues) and projectPath (the project folder
 * relative to the git root; '' when it is the root). Throws when something the used blocks need is missing.
 */
export function fillTemplate(template, config, options = {}) {
  const v = ciValues(config, options);
  const { commit, projectPath = '' } = options;
  const { env, pmName, project, report } = v;
  const used = v.used;
  if (project.nodeVersionFile) used.add('node-from-nvmrc');
  if (pmName === 'pnpm' || pmName === 'yarn') used.add(pmName);
  if (env.length) used.add('env');
  if (projectPath) used.add('subfolder');
  const body = template.slice(template.indexOf('\nname: a11y') + 1);
  const lockfile = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock', 'yarn-classic': 'yarn.lock' }[pmName];
  const map = {
    '<PROJECT_PATH>': projectPath, '<PROJECT_PREFIX>': projectPath ? `${projectPath}/` : '', '<LOCKFILE>': lockfile,
    '<A11Y>': v.a11y, '<COMMIT>': commit, '<LINT_COMMAND>': v.lintCommand.replace(/\n/g, '\n          '), '<LINT_ARGS>': v.lintArgs, '<LINT_REPORT>': report,
    '<NODE_VERSION_FILE>': project.nodeVersionFile, '<NODE_MAJOR>': String(KIT_NODE_MAJOR), '<PM_CACHE>': pmName === 'yarn-classic' ? 'yarn' : pmName, '<INSTALL_COMMAND>': INSTALL[pmName],
  };
  const lines = render(parseBlocks(body), used).flatMap((line) => {
    if (line.includes('<ENV_NAMES>')) return env.map((n) => line.replace('<ENV_NAMES>', `${n}: \${{ secrets.${n} }}`));
    if (line.includes('<LINT_REPORT>') && !report) return [];
    return [line.replace(/<[A-Z0-9_]+>/g, (p) => map[p] ?? p).replace(/ +$/, '')];
  });
  return finish(`${generatedHeader('github-actions.yml')}\n${lines.join('\n').replace(/\n{3,}/g, '\n\n')}`);
}

/** Fill the shell script template (a11y-gate.sh) from the same values as the workflow. `options` as for fillTemplate; the script changes into its own directory, so projectPath is not used. */
export function fillScript(template, config, options = {}) {
  const v = ciValues(config, options);
  const { env, pmName, report } = v;
  const used = v.used;
  if (pmName === 'pnpm' || pmName === 'yarn') used.add('corepack');
  if (env.length) used.add('env');
  const map = {
    '<A11Y>': v.a11y, '<COMMIT>': options.commit, '<LINT_COMMAND>': v.lintCommand, '<LINT_ARGS>': v.lintArgs, '<LINT_REPORT_NOTE>': report ? ` and the lint report (${report})` : '',
    '<NODE_MAJOR>': String(KIT_NODE_MAJOR), '<INSTALL_COMMAND>': INSTALL[pmName], '<ENV_NAMES>': env.join(' '),
  };
  // The template's own comments explain the blocks; the output is the shebang, the generated header and what follows the marker line.
  const body = `${template.slice(0, template.indexOf('\n'))}\n${generatedHeader('a11y-gate.sh')}\n${template.slice(template.indexOf(SCRIPT_BODY) + SCRIPT_BODY.length + 1)}`;
  const lines = render(parseBlocks(body), used).map((line) => line.replace(/<[A-Z0-9_]+>/g, (p) => map[p] ?? p).replace(/ +$/, ''));
  return finish(lines.join('\n').replace(/\n{3,}/g, '\n\n'));
}

/** The error for a placeholder that was not filled; otherwise the text. */
function finish(out) {
  const left = out.match(/<[A-Z0-9_]+>/g);
  if (left) throw new Error(`placeholders left unfilled: ${unique(left).join(', ')}`);
  return out;
}

/** The env names CI must provide, for both outputs: only when walking, the names the `main` flows and the setup flows they run `after` fill in (`valueEnv`), plus `stack.app.secretEnv` (the gate starts the app itself). Names only. */
export const ciEnvNames = (config, hasWalk) => (hasWalk ? requiredEnv(config, walkedFlows(config, selectFlows(config, 'main')), { secrets: true }) : []);

/**
 * The values both outputs are filled from; throws when something the used blocks need is missing.
 * `options`: commit (the kit commit the output is pinned to, 40 hex chars) and `project` ({ nodeVersionFile, packageManager }, from detectProject).
 */
function ciValues(config, { commit, project = { nodeVersionFile: null, packageManager: null } } = {}) {
  if (!FULL_SHA.test(commit ?? '')) throw new Error('the kit commit is missing or not a full 40-character sha: set kit.commit in a11y.config.json');
  const lint = config.stack?.lint ?? {};
  const hasLint = lintEnabled(config);
  // Light is lint-only, unless the person chose the walk gate on a PHP project (gate.lightOnPhp: "walk").
  const walkAllowed = config.triage?.track !== 'Light' || config.gate?.lightOnPhp === 'walk';
  const hasWalk = (config.flows ?? []).length > 0 && walkAllowed;
  if (!hasLint && !hasWalk) throw new Error('nothing to gate: the config has no lint command, and no flows to walk (Light only walks when gate.lightOnPhp is "walk")');
  const app = config.stack?.app ?? {};
  if (hasWalk && (!app.start || !app.baseUrl)) throw new Error('stack.app.start and stack.app.baseUrl are needed to walk the flows in CI: the gate starts the app (and the mock) itself');
  const report = hasLint ? lintReportPath(lint.command) : '';
  const source = kitSource(config);
  // The blocks both outputs keep; each adds its own (the workflow: node, pnpm/yarn, env, subfolder; the script: corepack, env).
  const used = new Set();
  if (project.packageManager) used.add('project-install');
  if (hasLint) used.add('lint');
  if (hasWalk) used.add('walk');
  // The start comment follows the project: a mock (a start command or data states) and the app, the app only, or nothing when there is no app to start.
  const mock = config.stack?.mockBackend;
  if (hasWalk && (mock?.start || Object.keys(mock?.states ?? {}).length)) used.add('mock');
  if (hasWalk && app.start) used.add('app');
  return {
    used, hasLint, hasWalk, project, report, pmName: project.packageManager, env: ciEnvNames(config, hasWalk),
    a11y: kitCommand(COMMIT_VAR, source), lintCommand: expandKit(lint.command, COMMIT_VAR, source),
    lintArgs: report ? `--lint ${/\s/.test(report) ? `"${report}"` : report}` : '',
  };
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
    config: { type: 'string', default: 'a11y.config.json' },     out: { type: 'string' }, write: { type: 'boolean', default: false }, force: { type: 'boolean', default: false }, script: { type: 'boolean', default: false },
  } });
  const config = loadConfig(values.config);
  const dir = dirname(resolve(values.config));
  const { root, projectPath } = gitLocation(dir);
  const project = detectProject(dir);
  const options = { commit: config.kit?.commit, project, projectPath };
  // --script: one shell script any CI calls, saved next to the config; the Node warning below is about the workflow's setup-node step, the script checks Node itself.
  const text = values.script ? fillScript(readFileSync(SCRIPT_TEMPLATE, 'utf8'), config, options) : fillTemplate(readFileSync(TEMPLATE, 'utf8'), config, options);
  const warning = values.script ? null : projectNodeWarning(dir, project.nodeVersionFile);
  if (warning) console.error(`a11y ci: ${warning}`);
  // A subfolder of a repository: GitHub only reads <git root>/.github/workflows, and two apps must not share a file name.
  const workflowOut = projectPath ? join(root, '.github', 'workflows', `a11y-${projectPath.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.yml`) : '.github/workflows/a11y.yml';
  if (values.script && values.out && resolve(dirname(resolve(values.out))) !== resolve(dir)) throw new Error(`--out ${values.out} is outside ${dir}: the script changes into its own folder, so it must sit next to ${values.config}`);
  const out = values.out ?? (values.script ? join(dir, 'a11y-gate.sh') : workflowOut);
  if (!values.write) { process.stdout.write(text.endsWith('\n') ? text : `${text}\n`); return 0; }
  if (existsSync(out) && !values.force) throw new Error(`${out} exists: use --force to replace it`);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, text);
  if (values.script) chmodSync(out, 0o755);
  console.log(`Wrote ${out}`);
  return 0;
}

runIfMain(import.meta.url, main, { prefix: 'a11y ci: ' });
