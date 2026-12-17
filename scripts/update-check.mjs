#!/usr/bin/env node
// Says whether a newer kit exists. Run at the start of any `a11y` call; never updates anything, always exits 0.
// Not for the gate or CI scripts. Usage: a11y update-check [--force] [--project <dir>] | --commit (prints kit.commit, else the lock commit, else the public repo's current commit)
import { readFileSync, writeFileSync, existsSync, realpathSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runIfMain } from './cli.mjs';
import { FULL_SHA, KIT_SLUG, KIT_SOURCE } from './kit.mjs';

export const DEFAULT_SOURCE = `https://github.com/${KIT_SLUG}.git`;
const SKILL = 'a11y';
const DAY = 24 * 3600 * 1000;
const FAILED = "Couldn't check for kit updates (offline or no access).";
const run = promisify(execFile);

/** The scp-like SSH form `user@host:path` that `skills add <git url>` writes to a lock. No port, no `::`, no leading `-` or `/`, no `..`. Not valid for kit.source, which keeps `git+ssh://`. */
const LOCK_SCP = /^(?!-)[A-Za-z0-9_.-]+@(?!-)[A-Za-z0-9.-]+:(?![-/])(?!.*\.\.)[A-Za-z0-9_./-]+$/;

/** The accepted source forms of kit.mjs, plus what a skills lock holds (`owner/repo`, a plain https URL, the scp form) → the URL to ls-remote and the GitHub `owner/repo` slug for the compare link (null on other hosts). Anything else (`ext::`, `file:`, a leading `-`) → null. */
export function repoFromSource(source) {
  if (!source) return { url: DEFAULT_SOURCE, slug: KIT_SLUG };
  if (KIT_SOURCE.test(source)) source = source.replace(/^git\+/, '');
  else if (!/^\w[\w.-]*\/[\w.-]+$/.test(source) && !/^https:\/\/\w[\w.-]*(:\d+)?\/[\w./-]+$/.test(source) && !LOCK_SCP.test(source)) return null;
  if (source.startsWith('github:')) source = source.slice(7);
  if (/^[\w.-]+\/[\w.-]+$/.test(source)) return { url: `https://github.com/${source}.git`, slug: source };
  const m = source.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/);
  return { url: source, slug: m?.[1] ?? null };
}

const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

/** The `skills` CLI lock entry for this kit: keyed by name, or installed under another name (`skillName`). */
function lockEntry(projectDir) {
  const skills = readJson(join(projectDir, 'skills-lock.json'))?.skills;
  if (!skills) return null;
  return skills[SKILL] ?? Object.values(skills).find((e) => e?.skillName === SKILL) ?? null;
}

/** A lock entry for a skill installed from a folder on this machine (no remote to compare with). */
const isLocalSource = (e) => !!e && (e.sourceType === 'local' || /^(\/|\.{1,2}\/|~)/.test(e.source ?? ''));

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim();

/** The kit folder's own git HEAD. A copy inside someone else's repo (its toplevel is not the kit folder) has no version of its own. */
const gitHeadOf = (dir) => {
  try {
    if (realpathSync(git(dir, 'rev-parse', '--show-toplevel')) !== realpathSync(dir)) return null;
    return git(dir, 'rev-parse', 'HEAD') || null;
  } catch { return null; }
};

/** The project root: the first folder, walking up from `start` (the working folder, never the kit's own folder: under npx that is a cache), that has a skills-lock.json with an entry for this kit. */
export function findProjectDir(start) {
  for (let d = resolve(start); ; d = dirname(d)) {
    if (lockEntry(d)) return d;
    if (dirname(d) === d) return null;
  }
}

/** The commit the kit's skill was installed at (skills-lock.json of the project, found walking up from `start`), or null. The CLI is pinned to it. */
export function installedCommit(start = process.cwd()) {
  const dir = findProjectDir(start);
  return dir ? lockEntry(dir)?.commit ?? null : null;
}

/** `kit.commit` of the project's a11y.config.json (only in `dir` itself), or null. */
export function configuredCommit(dir = process.cwd()) {
  const c = readJson(join(dir, 'a11y.config.json'))?.kit?.commit;
  return FULL_SHA.test(c ?? '') ? c : null;
}

/** `kit.source` of the project's a11y.config.json (only in `dir` itself) as written, or null when it is not set. */
export function configuredSource(dir = process.cwd()) {
  const s = readJson(join(dir, 'a11y.config.json'))?.kit?.source;
  return s === undefined ? null : String(s);
}

/** The commit to pin: the project's `kit.commit`, else the skill's lock commit, else the current commit of `kit.source` (default: the public repo; a global install has no lock). */
export async function commitToPin({ cwd = process.cwd(), lsRemote = lsRemoteHead } = {}) {
  const known = configuredCommit(cwd) ?? installedCommit(cwd);
  if (known) return { commit: known, note: null };
  const raw = configuredSource(cwd);
  const repo = raw && repoFromSource(raw);
  const named = repo ? raw : null; // an invalid kit.source falls back to the mirror
  let head; try { head = await lsRemote((repo ?? repoFromSource(null)).url); } catch { head = null; }
  if (!FULL_SHA.test(head ?? '')) return { commit: null, note: null };
  return { commit: head, note: `Pinned to ${named ? `the current commit of ${named}` : "the public repo's current commit"} (global install or local-path source: no commit in a lock).${raw && !repo ? ' kit.source is not a valid source; using the default.' : ''}` };
}

/** { local, source, ref? }: the lock's commit, else the kit folder's own git HEAD, else null. */
export function localVersion({ projectDir, skillDir, gitHead = gitHeadOf }) {
  const entry = lockEntry(projectDir);
  const source = entry?.sourceUrl ?? entry?.source;
  if (entry?.commit) return { local: entry.commit, source, ...(entry.ref ? { ref: entry.ref } : {}) };
  return { local: gitHead(skillDir), source };
}

/** The commit at the remote's HEAD, or at `ref` (a branch or tag the kit was installed from; an annotated tag's own commit). */
export const lsRemoteArgs = (url, ref) => ['ls-remote', '--', url, ...(ref ? [`refs/heads/${ref}`, `refs/tags/${ref}`, `refs/tags/${ref}^{}`] : ['HEAD'])];

async function lsRemoteHead(url, ref) {
  const { stdout } = await run('git', lsRemoteArgs(url, ref), { timeout: 3000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  const lines = stdout.split('\n').filter(Boolean).map((l) => l.split(/\s+/));
  return (lines.find(([, name]) => name?.endsWith('^{}')) ?? lines[0])?.[0];
}

/** `update-check.json` in the working folder's `.a11y/` (`<projectDir>/.a11y/`) when that folder exists, else a per-project file in the temp folder (never shared across projects). */
const cachePath = (projectDir, tmp) => {
  if (existsSync(join(projectDir, '.a11y'))) return join(projectDir, '.a11y', 'update-check.json');
  return join(tmp, `a11y-update-check-${createHash('sha256').update(resolve(projectDir)).digest('hex').slice(0, 12)}.json`);
};

function message(local, pin, remote, slug) {
  const behind = [['the installed skill', local], ['the pin (`kit.commit`)', pin]].filter(([, c]) => c && c !== remote);
  if (!behind.length) return 'Kit is up to date.';
  const from = local ?? pin;
  const compare = !from ? '' : slug ? ` See what changed: https://github.com/${slug}/compare/${from}...${remote}` : ` Installed ${from}, latest ${remote}.`;
  return `A newer kit is available (${behind.map(([n]) => n).join(' and ')} behind): update the skill with \`npx skills update a11y\` and re-pin: change \`kit.commit\` in a11y.config.json, then run \`<a11y> ci --write --force\`.${compare}`;
}

/** Returns the one line to print, or null for no output (CI). Never throws. */
export async function updateCheck({ projectDir = process.cwd(), skillDir = resolve(dirname(fileURLToPath(import.meta.url)), '..'), env = process.env, now = Date.now(), force = false, tmp = tmpdir(), gitHead = gitHeadOf, lsRemote = lsRemoteHead } = {}) {
  try {
    if (env.CI) return null;
    // The lock is searched walking up from the working folder only (never from the kit's own folder: under npx that is a cache, and a lock found there would be unrelated).
    const lockDir = findProjectDir(projectDir) ?? projectDir;
    const lockVersion = localVersion({ projectDir: lockDir, skillDir, gitHead });
    const { local } = lockVersion;
    const configSource = configuredSource(projectDir);
    // The source to compare with: the config's, then the lock's, then the mirror. A lock's ref belongs to the lock's source.
    let source = configSource ?? lockVersion.source;
    let ref = configSource ? undefined : lockVersion.ref;
    let note = '';
    if (source && !repoFromSource(source)) { // never let an unchecked value reach git
      note = configSource ? ' kit.source is not a valid source; using the default.' : " The skill's source in skills-lock.json is not a valid source; using the default.";
      source = null; ref = undefined;
    }
    const say = (line) => (line && note ? line + note : line);
    const pin = configuredCommit(projectDir);
    if (!local && !pin && isLocalSource(lockEntry(lockDir))) return say("The skill was installed from a local folder, so there is no remote to compare it with; no update check.");
    if (!local && !pin) return say(`Can't tell which kit version is installed (no commit in skills-lock.json). Reinstall the skill with \`npx skills add ${KIT_SLUG}\` to get update checks.`);
    const { url, slug } = repoFromSource(source);
    const file = cachePath(projectDir, tmp);
    let cached = readJson(file);
    if (cached?.url !== url) cached = null; // the source changed
    if (!force && cached && cached.local === local && (cached.pin ?? null) === pin && now - cached.checkedAt < DAY && cached.remote) return say(message(local, pin, cached.remote, slug));
    if (!force && cached?.failed && cached.local === local && (cached.pin ?? null) === pin && now - cached.checkedAt < DAY) return null; // already said so today
    const save = (entry) => { try { writeFileSync(file, JSON.stringify(entry) + '\n'); } catch { /* cache is optional */ } };
    let remote;
    try { remote = await lsRemote(url, ref); } catch { remote = null; }
    if (!FULL_SHA.test(remote ?? '')) { save({ checkedAt: now, local, url, ...(pin ? { pin } : {}), remote: null, failed: true }); return say(FAILED); }
    save({ checkedAt: now, local, url, ...(pin ? { pin } : {}), remote });
    return say(message(local, pin, remote, slug));
  } catch {
    return FAILED;
  }
}

export async function main(argv = process.argv.slice(2)) {
  if (argv.includes('--commit')) {
    const { commit, note } = await commitToPin();
    if (note) console.error(note);
    if (commit) console.log(commit);
    return commit ? 0 : 1;
  }
  const i = argv.indexOf('--project');
  const line = await updateCheck({ force: argv.includes('--force'), ...(i >= 0 ? { projectDir: resolve(argv[i + 1]) } : {}) });
  if (line) console.log(line);
  return 0;
}

runIfMain(import.meta.url, main, { prefix: 'a11y update-check: ' });
