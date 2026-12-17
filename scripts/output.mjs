// Terminal output: colour roles and a progress reporter. Colour never carries meaning alone: callers keep the words and ✓/✗.
import { ciRefusal } from './walk/snapshot.mjs';
const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const CLEAR_LINE = '\r\x1b[2K';

/** "1 problem", "2 problems"; pass the plural form when it isn't word + s. */
export const plural = (n, word, pluralWord = `${word}s`) => `${n} ${n === 1 ? word : pluralWord}`;

/** The output levels. */
export const LEVEL = Object.freeze({ QUIET: 'quiet', DEFAULT: 'default', VERBOSE: 'verbose' });

/** The --quiet / --verbose options, and the level they ask for (a LEVEL value; null when both are given). */
export const LEVEL_OPTIONS = { quiet: { type: 'boolean', default: false }, verbose: { type: 'boolean', default: false } };
export const levelOf = ({ quiet, verbose }) => (quiet && verbose ? null : quiet ? LEVEL.QUIET : verbose ? LEVEL.VERBOSE : LEVEL.DEFAULT);

/** Whether to colour `stream`: FORCE_COLOR (non-empty, not "0") wins, then NO_COLOR (non-empty), then whether the stream is a TTY. */
export function useColor(stream, env = process.env) {
  if (env.FORCE_COLOR) return env.FORCE_COLOR !== '0';
  if (env.NO_COLOR) return false;
  return Boolean(stream.isTTY);
}

/** Role functions (pass, fail, warn, dim, bold) that wrap text in 16-colour ANSI when `on`, else return it unchanged. */
export function styler(on) {
  const wrap = (open, close) => (text) => (on ? `\x1b[${open}m${text}\x1b[${close}m` : text);
  return { pass: wrap(32, 39), fail: wrap(31, 39), warn: wrap(33, 39), dim: wrap(2, 22), bold: wrap(1, 22) };
}

/** The role of a result line, set where the line is built. Colour only adds to the words and marks the text already has. */
export const ROLES = Object.freeze({ PASS: 'pass', FAIL: 'fail', WARN: 'warn', HEADING: 'bold', DIM: 'dim', PLAIN: 'plain' });

/**
 * A result line tagged with its role (text may span lines). Options: `gap` puts a blank line before it (not at the start);
 * `view` 'full' shows it only in the full detail (--verbose, result.txt), 'brief' only in the default detail.
 */
export const resultLine = (role, text, opts) => ({ role, text, ...opts });

/** The lines of one section of a result: a blank line goes before the first. */
export const section = (lines) => (lines.length ? [{ ...lines[0], gap: true }, ...lines.slice(1)] : []);

/** The physical lines of the result lines in `view` ('full' or 'brief'), with the blank lines between sections, each line passed through `fmt`. */
const rendered = (lines, view, fmt) => lines.filter((l) => !l.view || l.view === view)
  .flatMap((l, i) => [...(l.gap && i ? [''] : []), ...l.text.split('\n').map((t) => fmt(l, t))]).join('\n') + '\n';

/** The plain text of result lines in `view`: what result.txt (full) and a piped stdout hold. */
export const linesText = (lines, view = 'full') => rendered(lines, view, (_, t) => t);

/** The result lines in `view` as text, each physical line styled by its role with a `style` from styler(). A plain `style` gives linesText. */
export const colorLines = (lines, style, view = 'full') => rendered(lines, view, ({ role }, t) => (role === ROLES.PLAIN ? t : style[role](t)));

/**
 * Progress reporter. `step(text)` returns { pass(text?), fail(text?), detail(line), verbose(line) }: a spinner on a TTY, plain lines otherwise.
 * Also info(line) and verbose(line). Level (LEVEL): quiet prints nothing, default, verbose (also prints verbose lines). `proc` is for tests.
 */
export function reporter({ stream = process.stderr, env = process.env, level = LEVEL.DEFAULT, interval = 80, proc = process } = {}) {
  const levels = Object.values(LEVEL);
  if (!levels.includes(level)) throw new Error(`level "${level}" is not one of ${levels.join(', ')}`);
  const style = styler(useColor(stream, env));
  const live = Boolean(stream.isTTY);
  const show = level !== LEVEL.QUIET;
  const line = (text) => show && stream.write(`${text}\n`);
  const verbose = (text) => level === LEVEL.VERBOSE && line(style.dim(`  ${text}`));

  const step = (text) => {
    let timer;
    let done = false;
    let frame = 0;
    const draw = () => stream.write(`${CLEAR_LINE}${style.dim(FRAMES[frame++ % FRAMES.length])} ${text}`);
    if (show && live) {
      draw();
      timer = setInterval(draw, interval);
      timer.unref();
    }
    // A process that exits with the step open (a signal handler calling process.exit) must not leave the spinner line half drawn.
    const onExit = () => stream.write(CLEAR_LINE);
    if (timer) proc.on('exit', onExit);
    // Print above the spinner line, then redraw it.
    const above = (out) => {
      if (done || !show) return;
      if (timer) stream.write(CLEAR_LINE);
      out();
      if (timer) draw();
    };
    const resolve = (mark, label) => (end) => {
      if (done) return;
      clearInterval(timer);
      proc.off('exit', onExit);
      if (timer) stream.write(CLEAR_LINE);
      done = true;
      line(`${mark} ${end ?? label}`);
    };
    return {
      detail: (t) => above(() => line(style.dim(`  ${t}`))),
      verbose: (t) => above(() => verbose(t)),
      pass: resolve(style.pass('✓'), text),
      fail: resolve(style.fail('✗'), text),
    };
  };

  return { step, info: line, verbose, style };
}

/**
 * What every CLI main sets up: from the parsed `values` and `{ stdout, stderr, env }`, either `{ refusal }` (--quiet with --verbose,
 * --prune-snapshots without --update-snapshots, --update-snapshots under CI: the message, without a prefix) or `{ level, view, report, print }`.
 * `print(lines, view = 'full')` writes the result lines to stdout, coloured when stdout allows it; `view` is the one the level asks for ('full' for --verbose, else 'brief').
 */
export function openOutput(values, { stdout, stderr, env }) {
  const level = levelOf(values);
  if (!level) return { refusal: '--quiet and --verbose cannot be used together' };
  const refusal = values['update-snapshots'] ? ciRefusal(env) : values['prune-snapshots'] ? '--prune-snapshots needs --update-snapshots' : null;
  if (refusal) return { refusal };
  const style = styler(useColor(stdout, env));
  return { level, view: level === LEVEL.VERBOSE ? 'full' : 'brief', report: reporter({ stream: stderr, env, level }), print: (lines, view = 'full') => stdout.write(colorLines(lines, style, view)) };
}
