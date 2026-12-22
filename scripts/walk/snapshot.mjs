// ARIA snapshot steps: pin the accessibility tree of a region in a committed file, compare on every walk.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { SEVERITY, SOURCE, makeFinding } from '../findings.mjs';

export const SNAPSHOT_RULES = Object.freeze({ CHANGED: 'aria-snapshot-changed' });
/** What a comparison or a walk did with one file. `pruned` is an orphan deleted with --prune-snapshots; `skipped` a missing file the gate does not compare (no snapshot exists yet). */
export const SNAPSHOT_STATUS = Object.freeze({ SAME: 'same', CREATED: 'created', UPDATED: 'updated', CHANGED: 'changed', MISSING: 'missing', PRUNED: 'pruned', SKIPPED: 'skipped' });
/** The statuses that get a per-file line in a walk's or the gate's output; `missing` is one note per run (missingSnapshotsNote), `same` and `skipped` say nothing. */
export const LISTED_SNAPSHOT_STATUSES = Object.freeze(/** @type {string[]} */ ([SNAPSHOT_STATUS.CREATED, SNAPSHOT_STATUS.UPDATED, SNAPSHOT_STATUS.CHANGED, SNAPSHOT_STATUS.PRUNED]));
/** @typedef {{ file: string, status: string }} SnapshotResult  One snapshot file a walk matched or wrote; `status` is a SNAPSHOT_STATUS. */
export const SNAPSHOT_WCAG = Object.freeze(['1.3.1', '4.1.2']);

export const isSnapshotFinding = (f) => Object.values(SNAPSHOT_RULES).includes(f?.rule);

/** `<dir>/<flow>/<name>.aria.yml`; with `width` (step has `widths`): `<name>-<width>.aria.yml`. */
export const snapshotPath = (dir, flow, name, width) => join(dir, flow, `${name}${width == null ? '' : `-${width}`}.aria.yml`);

/** Whether any `*.aria.yml` snapshot file exists under `dir`. */
export const hasSnapshotFiles = (dir) => existsSync(dir) && readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith('.aria.yml'));

/** Refusal reason when --update-snapshots is asked for in CI (it would rewrite the baseline of the run it should judge), else null. */
const ciRefusal = (env = process.env) => (env.CI ? '--update-snapshots is refused when CI is set: update snapshots locally and commit the files' : null);

/** Refusal reason for a bad --update-snapshots / --prune-snapshots combination in the parsed `values` (CI refusal first), else null. */
export const snapshotFlagsRefusal = (values, env = process.env) => (values['update-snapshots'] ? ciRefusal(env) : values['prune-snapshots'] ? '--prune-snapshots needs --update-snapshots' : null);

/** Absolute paths of the files the flow's `ariaSnapshot` steps write (one per width when the step has `widths`). */
export function expectedSnapshotFiles(dir, flow) {
  return flow.steps.filter((s) => s.ariaSnapshot !== undefined).flatMap((s) => (s.widths ? s.widths.map((w) => snapshotPath(dir, flow.id, s.name, w)) : [snapshotPath(dir, flow.id, s.name)]));
}

/** `*.aria.yml` files in the flow's snapshot folder that no step produces: left behind by a rename or a removed step. */
export function orphanSnapshots(dir, flow) {
  const folder = join(dir, flow.id);
  if (!existsSync(folder)) return [];
  const expected = new Set(expectedSnapshotFiles(dir, flow));
  return readdirSync(folder).filter((f) => f.endsWith('.aria.yml')).map((f) => join(folder, f)).filter((f) => !expected.has(f)).sort();
}

/** `1 created, 2 updated, 5 unchanged` for the snapshot results of an update run. */
export function snapshotSummary(snapshots) {
  const n = (status) => snapshots.filter((s) => s.status === status).length;
  return `Snapshots: ${n(SNAPSHOT_STATUS.CREATED)} created, ${n(SNAPSHOT_STATUS.UPDATED)} updated, ${n(SNAPSHOT_STATUS.PRUNED)} pruned, ${n(SNAPSHOT_STATUS.SAME)} unchanged.`;
}

const normalise = (s) => String(s).replace(/\r\n/g, '\n').replace(/\s+$/, '');

/** Short unified-style diff: `-` expected only, `+` actual only, context 1 line, at most `max` lines. */
export function diffLines(expected, actual, max = 20) {
  const a = normalise(expected).split('\n'), b = normalise(actual).split('\n');
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { ops.push([' ', a[i]]); i++; j++; }
    else if (i < a.length && (j === b.length || dp[i + 1][j] >= dp[i][j + 1])) { ops.push(['-', a[i]]); i++; }
    else { ops.push(['+', b[j]]); j++; }
  }
  const keep = ops.map(([k], n) => k !== ' ' || ops[n - 1]?.[0] === '+' || ops[n - 1]?.[0] === '-' || ops[n + 1]?.[0] === '+' || ops[n + 1]?.[0] === '-');
  const out = [];
  ops.forEach(([k, text], n) => { if (keep[n]) out.push(`${k} ${text}`); else if (out.at(-1) !== '  …') out.push('  …'); });
  return out.length > max ? [...out.slice(0, max), `  … (${out.length - max} more lines)`] : out;
}

/**
 * Compare `actual` with the file. `update` writes it instead. status: see SNAPSHOT_STATUS.
 * `diff` only on changed.
 */
export function compareSnapshot(file, actual, { update = false } = {}) {
  const have = existsSync(file) ? readFileSync(file, 'utf8') : null;
  const same = have !== null && normalise(have) === normalise(actual);
  if (same) return { status: SNAPSHOT_STATUS.SAME };
  if (update) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, normalise(actual) + '\n');
    return { status: have === null ? SNAPSHOT_STATUS.CREATED : SNAPSHOT_STATUS.UPDATED };
  }
  return have === null ? { status: SNAPSHOT_STATUS.MISSING } : { status: SNAPSHOT_STATUS.CHANGED, diff: diffLines(have, actual).join('\n') };
}

/** The one info line for snapshot files with no baseline yet (a missing baseline is not a finding), or null when none is missing. */
export function missingSnapshotsNote(snapshots) {
  const n = snapshots.filter((s) => s.status === SNAPSHOT_STATUS.MISSING).length;
  return n ? `${n} ARIA ${n === 1 ? 'snapshot has' : 'snapshots have'} no baseline: run with --update-snapshots to create ${n === 1 ? 'it' : 'them'}.` : null;
}

/**
 * The finding for a changed snapshot. The id is flow + checkpoint (the file's name, width included) + rule: what was
 * seen is not in it, so a page that differs from the file in both walks of the gate is one finding, whatever it showed.
 */
export function snapshotFinding(ctx, { name, target, file: abs, diff }) {
  const file = relative(process.cwd(), abs) || abs;
  return makeFinding(ctx, {
    source: SOURCE.STRUCTURE, rule: SNAPSHOT_RULES.CHANGED, wcag: [...SNAPSHOT_WCAG], severity: SEVERITY.REQUIRED, target,
    message: `ARIA snapshot "${name}" differs from ${file}. If the change is intended, run with --update-snapshots and review the file in the PR.\n${diff}`,
  });
}
