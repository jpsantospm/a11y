// @ts-check
// The kit's source, its pin and how a command names the CLI. One place for all three.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './json.mjs';

/** A full, lower-case git commit sha: the only form `kit.commit` accepts. */
export const FULL_SHA = /^[0-9a-f]{40}$/;

/** The public mirror: the kit's source when a project's `kit.source` is not set. */
export const KIT_REPO = 'github:premium-minds/a11y';
/** `owner/repo` of the mirror. */
export const KIT_SLUG = KIT_REPO.replace(/^github:/, '');
/** The mirror as a URL `git ls-remote` takes. */
export const DEFAULT_SOURCE = `https://github.com/${KIT_SLUG}.git`;

/** The forms `kit.source` accepts (the ones npm can pin with `#<commit>`); the schema's pattern is the same. It keeps `-`, whitespace, `#` and shell characters out, because the value reaches `npx` and `git ls-remote`. */
export const KIT_SOURCE = new RegExp(String.raw`^(?!.*\.\.)(?:github:[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+|git\+ssh://(?!-)[A-Za-z0-9_.-]+@(?!-)[A-Za-z0-9.-]+(?::[0-9]+)?/[A-Za-z0-9_./-]+|git\+https://(?!-)[A-Za-z0-9.-]+(?::[0-9]+)?/[A-Za-z0-9_./-]+)$`);

/** The source of a loaded config: `kit.source`, else the mirror.
 * @param {{ kit?: { source?: string } } | null | undefined} config */
export const kitSource = (config) => config?.kit?.source ?? KIT_REPO;

/** The CLI command: pinned (`npx -y <source>#<commit> a11y`), or without a commit the unpinned bootstrap. `source` is `kit.source`, default the mirror.
 * @param {string | null | undefined} commit @param {string} [source] */
export const kitCommand = (commit, source = KIT_REPO) => `npx -y ${source}${commit ? `#${commit}` : ''} a11y`;

/** Replaces the `<a11y>` placeholder in a config command with the pinned CLI command.
 * @param {string | null | undefined} command @param {string | null | undefined} commit @param {string} [source] */
export const expandKit = (command, commit, source = KIT_REPO) => (command ?? '').replaceAll('<a11y>', kitCommand(commit, source));

/** The scp-like SSH form `user@host:path` that `skills add <git url>` writes to a lock. No port, no `::`, no leading `-` or `/`, no `..`. Not valid for kit.source, which keeps `git+ssh://`. */
const LOCK_SCP = /^(?!-)[A-Za-z0-9_.-]+@(?!-)[A-Za-z0-9.-]+:(?![-/])(?!.*\.\.)[A-Za-z0-9_./-]+$/;

/** The accepted source forms of KIT_SOURCE, plus what a skills lock holds (`owner/repo`, a plain https URL, the scp form) → the URL to ls-remote and the GitHub `owner/repo` slug for the compare link (null on other hosts). Empty → the mirror. Anything else (`ext::`, `file:`, a leading `-`) → null.
 * @param {string | null | undefined} source
 * @returns {{ url: string, slug: string | null } | null} */
export function repoFromSource(source) {
  if (!source) return { url: DEFAULT_SOURCE, slug: KIT_SLUG };
  if (KIT_SOURCE.test(source)) source = source.replace(/^git\+/, '');
  else if (!/^\w[\w.-]*\/[\w.-]+$/.test(source) && !/^https:\/\/\w[\w.-]*(:\d+)?\/[\w./-]+$/.test(source) && !LOCK_SCP.test(source)) return null;
  if (source.startsWith('github:')) source = source.slice(7);
  if (/^[\w.-]+\/[\w.-]+$/.test(source)) return { url: `https://github.com/${source}.git`, slug: source };
  const m = source.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/);
  return { url: source, slug: m?.[1] ?? null };
}

/** True when two raw sources (any form `repoFromSource` takes) name the same repo: the same URL, ignoring a `.git` suffix and a trailing slash. A source that is not valid is never the same.
 * @param {string | null | undefined} a @param {string | null | undefined} b */
export function sameRepo(a, b) {
  const urlOf = (/** @type {string | null | undefined} */ raw) => (raw ? repoFromSource(raw)?.url.replace(/\/$/, '').replace(/\.git$/, '') ?? null : null);
  const [x, y] = [urlOf(a), urlOf(b)];
  return !!x && x === y;
}

/** Where a raw source came from → the note said when it is not valid. */
export const SOURCE_FROM = Object.freeze(/** @type {const} */ ({
  config: ' kit.source is not a valid source; using the default.',
  lock: " The source in the skill's lock entry is not a valid source; using the default.",
}));

/** A raw source and its origin (`SOURCE_FROM` key) → `{ url, slug, source, note }`. From the config only the forms `kit.source` accepts count (`KIT_SOURCE`); the lock-only forms are valid for the lock alone. An empty or invalid source falls back to the mirror (never let an unchecked value reach git): `source` is null then, and `note` says so when it was invalid.
 * @param {string | null | undefined} raw @param {keyof typeof SOURCE_FROM} from */
export function resolveSource(raw, from) {
  if (!Object.hasOwn(SOURCE_FROM, from)) throw new Error(`resolveSource: unknown origin ${from}`);
  const repo = raw && (from !== 'config' || KIT_SOURCE.test(raw)) ? repoFromSource(raw) : null;
  if (repo) return { ...repo, source: raw, note: '' };
  return { ...repoFromSource(null), source: null, note: raw ? SOURCE_FROM[from] : '' };
}

/** The source to compare with: the config's (`pinSource`, as `kitPin` reads it; an empty one means the mirror), else the lock's, else the mirror. A lock's `ref` belongs to the lock's own valid source, so it is set only then.
 * @param {string | null} pinSource @param {{ source?: string, ref?: string }} lockVersion */
export function resolveKitSource(pinSource, lockVersion) {
  const resolved = resolveSource(pinSource ?? lockVersion.source, pinSource === null ? 'lock' : 'config');
  const ref = pinSource === null && lockVersion.source && !resolved.note ? lockVersion.ref : undefined;
  return { ...resolved, ref };
}

/** The pin in `<dir>/a11y.config.json` (only in `dir` itself): `kit.commit` (a full sha, else null) and `kit.source` as written (null when not set). Tolerant: a missing or broken config gives nulls, never an error. It stays apart from config.mjs so update-check works on a broken config. */
export function kitPin(dir = process.cwd()) {
  const kit = readJson(join(dir, 'a11y.config.json'))?.kit;
  return { commit: FULL_SHA.test(kit?.commit ?? '') ? kit.commit : null, source: kit?.source === undefined ? null : String(kit.source) };
}

/** The record a walk leaves in each flow folder: the kit commit it ran with. A sidecar, because `findings.json` is a bare array that gate, ratchet, cards and summary read. */
export const FLOW_KIT_FILE = 'kit.json';

/** @param {string} dir a flow folder @param {string | null | undefined} commit `kit.commit` of the config the walk ran with (anything but a full sha is recorded as null) */
export function writeFlowKit(dir, commit) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, FLOW_KIT_FILE), JSON.stringify({ commit: FULL_SHA.test(commit ?? '') ? commit : null }, null, 2) + '\n');
}

/** What a card says about the kit a flow folder was walked with: its sha, "commit not pinned" (the walk's config had none), or "commit not recorded" (no record: an older walk). Never the current pin. */
export function flowKitText(/** @type {string} */ dir) {
  const rec = readJson(join(dir, FLOW_KIT_FILE));
  if (!rec || typeof rec !== 'object' || !('commit' in rec)) return 'commit not recorded';
  return typeof rec.commit === 'string' && rec.commit ? rec.commit : 'commit not pinned';
}
