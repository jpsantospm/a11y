#!/usr/bin/env node
// Says whether a newer kit exists. Run at the start of any `a11y` call; never updates anything. Exits 0, or 3 when the line starts with `STOP:` (the installed skill is older than the pin, or it can't be told).
// Not for the gate or CI scripts. Usage: a11y update-check [--force] [--project <dir>] | --commit (prints kit.commit, else the lock commit, else the public repo's current commit)
import { writeFileSync, existsSync, realpathSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { runIfMain } from './cli.mjs';
import { readJson } from './json.mjs';
import { FULL_SHA, kitCommand, KIT_SLUG, resolveSource, resolveKitSource, kitPin, sameRepo } from './kit.mjs';

const SKILL = 'a11y';
const DAY = 24 * 3600 * 1000;
const FAILED = "Couldn't check for kit updates (offline or no access).";
const run = promisify(execFile);

/** Fixed start of the line that tells a mode to stop before its first step; `main` exits with `STOP_EXIT` for it. */
export const STOP = 'STOP:';
export const STOP_EXIT = 3;

/** The parsed JSON of a GitHub API `path`, or null when it can't be had (3 s timeout). */
async function githubJson(path) {
  const res = await fetch(`https://api.github.com/repos/${path}`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(3000) });
  return res.ok ? res.json() : null;
}

/** GitHub's compare status of `base...head` in `slug` (`ahead`: head is ahead of base), or null when it can't be had. */
async function githubCompare(slug, base, head) {
  return (await githubJson(`${slug}/compare/${base}...${head}`))?.status ?? null;
}

/** The folder of a lock entry's `skillPath` as a path inside the repo, or null when it is not a plain relative subfolder (the repo root, an absolute path, a `..` segment): such a skill is never matched by tree sha, so the STOP stays. */
export function skillFolder(skillPath) {
  if (typeof skillPath !== 'string') return null;
  const folder = dirname(skillPath);
  if (folder === '.' || folder === '' || folder.startsWith('/') || folder.split('/').includes('..')) return null;
  return folder;
}

/** The API path of the git tree of `folder` at `ref`: each segment of `folder` is URL-encoded. */
export const treePath = (slug, ref, folder) => `${slug}/git/trees/${ref}:${folder.split('/').map(encodeURIComponent).join('/')}`;

/** The git tree sha of `folder` at `ref` in `slug` (what the `skills` CLI records as `skillFolderHash`), or null when it can't be had. */
async function githubTreeSha(slug, ref, folder) {
  return (await githubJson(treePath(slug, ref, folder)))?.sha ?? null;
}

/** An entry of the `skills` CLI's lock for this kit. `commit` is always a full sha or null (see `kitLock`).
 * @typedef {{ source?: string, sourceType?: string, sourceUrl?: string, skillName?: string, ref?: string, commit?: string | null, skillFolderHash?: string, skillPath?: string }} LockEntry */

/** The `skills` CLI lock entry for this kit in a lock's `skills` map: keyed by name, or installed under another name (`skillName`).
 * @returns {LockEntry | null} */
const entryIn = (lock) => {
  const skills = lock?.skills;
  if (!skills || typeof skills !== 'object') return null;
  return skills[SKILL] ?? Object.values(skills).find((e) => e?.skillName === SKILL) ?? null;
};

const projectEntry = (projectDir) => entryIn(readJson(join(projectDir, 'skills-lock.json')));

/** Where a kit lock entry came from. */
export const LOCK_PLACE = Object.freeze(/** @type {const} */ ({ project: 'project', global: 'global' }));

/** The skills CLI's global lock (`skills add -g`): `$XDG_STATE_HOME/skills/.skill-lock.json` when set, else `~/.agents/.skill-lock.json`. Read at call time. */
export const globalLockPath = ({ env = process.env, home = homedir() } = {}) =>
  env.XDG_STATE_HOME ? join(env.XDG_STATE_HOME, 'skills', '.skill-lock.json') : join(home, '.agents', '.skill-lock.json');

/** The one place that finds the kit's lock entry: the project's skills-lock.json (found walking up from `start`), else the skills CLI's global lock (only read when no project lock has the kit; a missing or unreadable one is just no entry). The global lock is shared by all of a developer's projects, so its entry counts only when `source` (the project's `kit.source`, null when not set) is unset or names the same repo as the entry. A commit that is not a full sha counts as no commit.
 * @param {string} start
 * @param {{ env?: NodeJS.ProcessEnv, home?: string, source?: string | null }} [where]
 * @returns {{ entry: LockEntry, place: (typeof LOCK_PLACE)[keyof typeof LOCK_PLACE] } | null} */
export function kitLock(start, { source = null, ...where } = {}) {
  const dir = findProjectDir(start);
  const place = dir ? LOCK_PLACE.project : LOCK_PLACE.global;
  const raw = dir ? projectEntry(dir) : entryIn(readJson(globalLockPath(where)));
  if (!raw) return null;
  if (!dir && source !== null && !sameRepo(source, raw.sourceUrl ?? raw.source)) return null;
  return { entry: { ...raw, commit: FULL_SHA.test(raw.commit ?? '') ? raw.commit : null }, place };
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
    if (projectEntry(d)) return d;
    if (dirname(d) === d) return null;
  }
}

/** The commit to pin: the project's `kit.commit`, else the commit in the skill's lock entry (project, else global), else the current commit of `kit.source` (default: the public repo). */
export async function commitToPin({ cwd = process.cwd(), lsRemote = lsRemoteHead, ...where } = {}) {
  const pin = kitPin(cwd);
  if (pin.commit) return { commit: pin.commit, note: null };
  const found = kitLock(cwd, { ...where, source: pin.source });
  if (found?.entry?.commit) return { commit: found.entry.commit, note: found.place === LOCK_PLACE.global ? "Pinned to the commit of the global install (the skills CLI's global lock)." : null };
  const { url, source, note } = resolveSource(pin.source, 'config');
  let head; try { head = await lsRemote(url); } catch { head = null; }
  if (!FULL_SHA.test(head ?? '')) return { commit: null, note: null };
  return { commit: head, note: `Pinned to ${source ? `the current commit of ${source}` : "the public repo's current commit"} (no commit in a lock entry for the kit).${note}` };
}

/** { local, source, ref? }: the lock entry's commit, else the kit folder's own git HEAD, else null. */
export function localVersion({ entry, skillDir, gitHead = gitHeadOf }) {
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

/** The advice line. "Behind" is not claimed (a pin can be ahead of the remote head, a fork's commit): each part that differs from `remote` is named, and only those. `kitSource` is the project's valid `kit.source` for the pinned command, else undefined (the public repo).
 * @param {string | null} local (null: the installed skill is the pin's, not named) @param {string | null} pin @param {string} remote @param {string | null} slug @param {string | undefined} place @param {string | undefined} kitSource */
function message(local, pin, remote, slug, place, kitSource) {
  const skillDiffers = !!local && local !== remote;
  const pinDiffers = !!pin && pin !== remote;
  if (!skillDiffers && !pinDiffers) return 'Kit is up to date.';
  const from = skillDiffers ? local : pin;
  const verb = skillDiffers ? 'Installed' : 'Pinned';
  const compare = slug ? ` See what changed: https://github.com/${slug}/compare/${from}...${remote}` : ` ${verb} ${from}, latest ${remote}.`;
  const advice = [];
  if (skillDiffers) advice.push(`The installed skill differs from the latest: run \`${place === LOCK_PLACE.global ? 'npx skills update -g a11y' : 'npx skills update a11y'}\`.${auditNote(slug)}`);
  if (pinDiffers) advice.push(`The pin (\`kit.commit\`) differs from the latest: change it to ${remote}, then run \`${kitCommand(remote, kitSource)} ci --write --force\` (add \`--script\` if your CI uses the script). Also update the pinned commit in \`ACCESSIBILITY.md\` (commands and kit links). Steps: "Bump the kit" in the kit's README${slug ? `: https://github.com/${slug}#bump-the-kit` : '.'}`);
  return `The kit's latest commit is ${remote.slice(0, 7)}. ${advice.join(' ')}${compare}`;
}

/** The STOP line when the installed skill (`local`) is older than the pin, or can't be told (compare unreachable, unknown shas, no GitHub path, diverged); `stop` is null when it is the pin, newer, or there is nothing to compare. The `skills` CLI moved the lock's commit on an unpinned `skills update` when the skill folder had changed (observed); whether it does when the folder is unchanged is unverified, so before stopping the lock's `skillFolderHash` is compared with the folder's tree sha at the pin: equal means the installed skill is the pin's (`sameFolder`, no STOP). The compare result and a matching folder are cached in `file` with the day's other result; a failed compare or tree fetch is not cached. */
async function skillBehindPin({ local, pin, slug, place, file, now, force, compare, treeSha, entry }) {
  const none = { stop: null, sameFolder: false };
  if (!local || !pin || local === pin) return none;
  const update = place === LOCK_PLACE.global ? 'npx skills update -g a11y' : 'npx skills update a11y';
  const goOn = 'Continue only once the person OKs running with the old skill (no person in the loop: stop and report).';
  const l = local.slice(0, 7), p = pin.slice(0, 7);
  const hash = entry?.skillFolderHash ?? null;
  let status = null;
  const cached = readJson(file)?.order;
  const fresh = !force && cached && cached.local === local && cached.pin === pin && cached.slug === slug && now - cached.checkedAt < DAY;
  if (fresh && hash && cached.sameFolder === hash) return { stop: null, sameFolder: true };
  if (fresh) status = cached.status;
  else {
    try { status = slug ? await compare(slug, local, pin) : null; } catch { status = null; }
    if (status) { try { writeFileSync(file, JSON.stringify({ ...(readJson(file) ?? {}), order: { checkedAt: now, local, pin, slug, status } }) + '\n'); } catch { /* cache is optional */ } }
  }
  if (status === 'identical' || status === 'behind') return none;
  const folder = skillFolder(entry?.skillPath);
  if (slug && hash && folder) {
    let tree = null;
    try { tree = await treeSha(slug, pin, folder); } catch { tree = null; }
    if (tree === hash) {
      try { const o = readJson(file)?.order; if (o) writeFileSync(file, JSON.stringify({ ...readJson(file), order: { ...o, sameFolder: hash } }) + '\n'); } catch { /* cache is optional */ }
      return { stop: null, sameFolder: true };
    }
  }
  if (status === 'ahead') return { stop: `${STOP} the installed skill (${l}) is older than the pin (${p}): run \`${update}\`.${auditNote(slug)} ${goOn}`, sameFolder: false };
  return { stop: `${STOP} can't tell whether the installed skill (${l}) is older than the pin (${p}) (${slug ? 'compare unavailable or commits unknown' : 'no GitHub path to compare'}): run \`${update}\` to be safe.${auditNote(slug)} ${goOn}`, sameFolder: false };
}

/** The clause after any advice to run `skills update` or `skills add`: the skills CLI refuses them when skills.sh rates the skill high. */
const auditNote = (slug) => ` Refused by the skills.sh audits? See "Audits on skills.sh" in the kit's README${slug ? ` (https://github.com/${slug}#audits-on-skillssh)` : ''}.`;

/** Returns the one line to print, or null for no output (CI). Never throws. */
export async function updateCheck({ projectDir = process.cwd(), skillDir = resolve(import.meta.dirname, '..'), env = process.env, home = homedir(), now = Date.now(), force = false, tmp = tmpdir(), gitHead = gitHeadOf, lsRemote = lsRemoteHead, compare = githubCompare, treeSha = githubTreeSha } = {}) {
  try {
    if (env.CI) return null;
    // The project lock is searched walking up from the working folder only (never from the kit's own folder: under npx that is a cache, and a lock found there would be unrelated); then the global lock.
    const pin = kitPin(projectDir);
    const found = kitLock(projectDir, { env, home, source: pin.source });
    const place = found?.place;
    const lockVersion = localVersion({ entry: found?.entry, skillDir, gitHead });
    const { local } = lockVersion;
    const { url, slug, note, ref, source } = resolveKitSource(pin.source, lockVersion);
    const kitSource = pin.source === null ? undefined : source ?? undefined; // only the config's kit.source goes into the pinned command; a lock's own source form need not be one npx can pin
    const say = (line) => (line && note ? line + note : line);
    if (!local && !pin.commit && isLocalSource(found?.entry)) return say("The skill was installed from a local folder, so there is no remote to compare it with; no update check.");
    if (!local && !pin.commit) return say(`Can't tell which kit version is installed (${found ? "no commit in the kit's lock entry" : "no lock entry in the project's skills-lock.json or the global skills lock"}). Reinstall the skill with \`npx skills add ${KIT_SLUG}\` to get update checks.`);
    const sha = found?.entry?.ref;
    if (local && FULL_SHA.test(sha ?? '')) { // installed with `skills add <source>@<sha>`: pinned on purpose, `skills update` never moves it, and the sha is no branch or tag to ls-remote
      const src = found.entry.source ?? KIT_SLUG;
      if (pin.commit && pin.commit !== local) return say(`The skill is pinned at ${local.slice(0, 7)} but kit.commit is ${pin.commit.slice(0, 7)}: run \`npx skills add ${src}@${pin.commit} --skill a11y\` (add \`-g\` for a global install), or re-add without @ to follow the latest.${auditNote(slug)}`);
      return say(`The skill is pinned at ${local.slice(0, 7)} (installed with \`skills add ${src}@<sha>\`): \`skills update\` does not move it. No update check.`);
    }
    const file = cachePath(projectDir, tmp);
    const { stop, sameFolder } = await skillBehindPin({ local, pin: pin.commit, slug, place, file, now, force, compare, treeSha, entry: found?.entry });
    if (stop) return say(stop);
    const shown = sameFolder ? null : local; // the installed folder is the pin's: `skills update` would change nothing, so it is not advised
    let cached = readJson(file);
    if (cached?.url !== url) cached = null; // the source changed
    if (!force && cached && cached.local === local && (cached.pin ?? null) === pin.commit && now - cached.checkedAt < DAY && cached.remote) return say(message(shown, pin.commit, cached.remote, slug, place, kitSource));
    if (!force && cached?.failed && cached.local === local && (cached.pin ?? null) === pin.commit && now - cached.checkedAt < DAY) return null; // already said so today
    const save = (entry) => { try { writeFileSync(file, JSON.stringify({ ...(readJson(file)?.order ? { order: readJson(file).order } : {}), ...entry }) + '\n'); } catch { /* cache is optional */ } };
    let remote;
    try { remote = await lsRemote(url, ref); } catch { remote = null; }
    if (!FULL_SHA.test(remote ?? '')) { save({ checkedAt: now, local, url, ...(pin.commit ? { pin: pin.commit } : {}), remote: null, failed: true }); return say(FAILED); }
    save({ checkedAt: now, local, url, ...(pin.commit ? { pin: pin.commit } : {}), remote });
    return say(message(shown, pin.commit, remote, slug, place, kitSource));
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
  return line?.startsWith(STOP) ? STOP_EXIT : 0;
}

runIfMain(import.meta.url, main, { prefix: 'a11y update-check: ' });
