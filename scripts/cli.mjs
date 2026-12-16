// The entry contract of every command script: export main(argv) → exit code, end with runIfMain.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const realPath = (p) => { try { return realpathSync(p); } catch { return p; } };

/**
 * Runs `main(argv)` when the file is the process entry (real paths, so symlinked installs and `npx` count), else does nothing.
 * The exit code is set, not exited with, so piped stdout flushes. A thrown error prints once as `prefix + message` and sets `failCode`.
 * Returns the running promise, or undefined when the file was only imported. `argv1` and `proc` are for tests.
 */
export function runIfMain(metaUrl, main, { failCode = 1, prefix = '', argv1 = process.argv[1], proc = process } = {}) {
  if (!argv1 || realPath(argv1) !== realPath(fileURLToPath(metaUrl))) return undefined;
  return (async () => {
    try { proc.exitCode = await main(proc.argv.slice(2)) ?? 0; }
    catch (e) { proc.stderr.write(`${prefix}${e?.message ?? e}\n`); proc.exitCode = failCode; }
  })();
}
