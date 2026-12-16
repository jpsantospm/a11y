#!/usr/bin/env node
// Start a command in its own process group, detached, output appended to a log.
// Usage: start.mjs --log <file> [--cwd <dir>] [--env K=V ...] -- '<command>' (one quoted argument)
// Prints the group id (= child pid) and exits 0. Stop it with stop.mjs <id>. macOS and Linux only.
import { startProc } from './proc.mjs';
import { runIfMain } from '../cli.mjs';

/** A usage error: printed as `start: <message>`, exit code 2. */
class UsageError extends Error {}

export async function main(argv = process.argv.slice(2)) {
  try {
    const sep = argv.indexOf('--');
    const opts = sep < 0 ? argv : argv.slice(0, sep);
    const rest = sep < 0 ? [] : argv.slice(sep + 1);
    const fail = (m) => { throw new UsageError(m); };
    if (rest.length > 1) fail('pass the command as one quoted argument after --');
    const command = rest[0] ?? '';
    const value = (i) => { const v = opts[i]; if (v === undefined || v.startsWith('--')) fail(`${opts[i - 1]} needs a value`); return v; };

    let log, cwd = process.cwd();
    const env = {};
    for (let i = 0; i < opts.length; i++) {
      const a = opts[i];
      if (a === '--log') log = value(++i);
      else if (a === '--cwd') cwd = value(++i);
      else if (a === '--env') {
        const kv = value(++i);
        const eq = kv.indexOf('=');
        if (eq < 1) fail(`--env needs K=V, got "${kv}"`);
        env[kv.slice(0, eq)] = kv.slice(eq + 1);
      } else fail(`unknown option ${a}`);
    }
    console.log(await startProc({ command, log, cwd, env }));
    return 0;
  } catch (e) {
    console.error(`start: ${e.message}`);
    return 2;
  }
}

runIfMain(import.meta.url, main, { failCode: 2, prefix: 'start: ' });
