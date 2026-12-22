#!/usr/bin/env node
// The a11y CLI: one bin, subcommands dispatch to the scripts. Run with `npx -y <source>#<commit> a11y <command>`.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realPath } from '../scripts/cli.mjs'; // node built-ins only: lint-only runs need no dependencies
import { KIT_REPO } from '../scripts/kit.mjs';
import { HANDLED_SIGNALS, signalExitCode } from '../scripts/signals.mjs';

const root = join(import.meta.dirname, '..');
const require = createRequire(import.meta.url);

/** `script` runs with node; `file` is printed (the second entry with --light); `tool` is a package bin resolved from this package's own dependencies. */
export const COMMANDS = {
  walk: { script: 'scripts/walk/run.mjs', help: 'Walk the config flows in a real browser (--config, --flow [a flow id also walks its locales; <id>@<locale> only that one], --widths, --url, --stack, --quiet, --verbose)' },
  gate: { script: 'scripts/gate/gate.mjs', help: 'The CI gate: walk + lint against the known failures (--lint, --flows, --no-stack, --quiet, --verbose)' },
  cards: { script: 'scripts/cards.mjs', help: 'Print tracker card drafts (Markdown) from a walk run and/or lint reports: cards [--config, --run <date folder YYYY-MM-DD, not a path; exit 2 if it has no walk output>, --flow, --dir <run folder>, --lint <report>..., --json]; with no walk output it uses the configured lint report' },
  detect: { script: 'scripts/static/detect-stack.mjs', help: 'Detect the project stack: detect [project-dir]' },
  validate: { script: 'scripts/static/validate.mjs', help: 'Validate a11y.config.json: validate [path] | validate --config <path>' },
  triage: { script: 'scripts/static/triage.mjs', help: 'Work out the track from the triage answers' },
  ci: { script: 'scripts/gate/ci/fill.mjs', help: 'Fill the GitHub Actions workflow, or with --script a shell script for any other CI, from the config (--write to save)' },
  'env-names': { script: 'scripts/env-names.mjs', help: 'Say which .env* files in the app folder set the mock\'s variables (names only, never values): env-names [--config, --dir, --names A,B, --json]' },
  start: { script: 'scripts/proc/start.mjs', help: 'Start the app or mock in its own process group' },
  stop: { script: 'scripts/proc/stop.mjs', help: 'Stop what `start` started' },
  'update-check': { script: 'scripts/update-check.mjs', help: 'Say whether a newer kit exists; --commit prints kit.commit, else the lock commit, else the public repo\'s current commit' },
  example: { file: ['schema/a11y.config.example.json', 'schema/a11y.config.light.example.json'], help: 'Print the example config (--light for the Light track)' },
  'html-validate': { tool: 'html-validate', help: 'The kit\'s html-validate, passed through' },
  'install-browser': { tool: '@playwright/test', args: ['install', 'chromium'], help: 'Install the Playwright Chromium the walk needs (--with-deps in CI)' },
};

/** The run line, for the whole CLI or one command. */
const runLine = (cmd) => `Run: npx -y ${KIT_REPO}#<commit> a11y ${cmd}`;

const HELP = `a11y <command> [args]\n\n${runLine('<cmd>')}\nA project can run its own fork: set kit.source in a11y.config.json.\n\n${Object.entries(COMMANDS).map(([n, c]) => `  ${n.padEnd(16)}${c.help}`).join('\n')}\n`;

/** The bin file of a dependency, read from its package.json (`exports` hides the bin path). */
const binOf = (pkg) => {
  const file = require.resolve(`${pkg}/package.json`);
  const { bin } = JSON.parse(readFileSync(file, 'utf8'));
  return join(dirname(file), typeof bin === 'string' ? bin : Object.values(bin)[0]);
};

/** Runs a node script as a child and waits for it. SIGINT/SIGTERM/SIGHUP sent to us are forwarded, so the child (the gate) can stop what it started; we exit with the child's code. */
const spawnNode = (file, args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [file, ...args], { stdio: 'inherit' });
  const handlers = HANDLED_SIGNALS.map((sig) => [sig, () => { if (child.exitCode === null && child.signalCode === null) child.kill(sig); }]);
  for (const [sig, h] of handlers) process.on(sig, h);
  child.once('error', () => resolve(1));
  child.once('close', (code, sig) => {
    for (const [s, h] of handlers) process.off(s, h);
    resolve(code ?? (sig ? signalExitCode(sig) : 1));
  });
});

export async function main(argv = process.argv.slice(2)) {
  // `npx <pkg> a11y detect` passes the package name through as the first argument: accept it.
  const [name, ...rest] = argv[0] === 'a11y' ? argv.slice(1) : argv;
  if (!name || name === '--help' || name === '-h' || name === 'help') { process.stdout.write(HELP); return 0; }
  const cmd = COMMANDS[name];
  if (!cmd) { process.stderr.write(`Unknown command "${name}".\n\n${HELP}`); return 2; }
  // Any `--help`/`-h` among the kit command's own args (before any `--`, which starts a command `start` runs) prints its help and does not run it (even as a value: `--url -h`). Passthrough tools keep their own help.
  if (!cmd.tool && rest.slice(0, rest.indexOf('--') < 0 ? rest.length : rest.indexOf('--')).some((a) => a === '--help' || a === '-h')) { process.stdout.write(`a11y ${name}: ${cmd.help}\n\n${runLine(name)}\n`); return 0; }
  if (cmd.file) { process.stdout.write(readFileSync(join(root, cmd.file[rest.includes('--light') ? 1 : 0]))); return 0; }
  if (cmd.tool) return spawnNode(binOf(cmd.tool), [...(cmd.args ?? []), ...rest]);
  return spawnNode(join(root, cmd.script), rest);
}

// npx runs the bin through a symlink: compare real paths.
if (process.argv[1] && realPath(process.argv[1]) === realPath(fileURLToPath(import.meta.url))) process.exit(await main());
