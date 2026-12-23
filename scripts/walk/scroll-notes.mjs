// @ts-check
// What the scroll before a scan could not do, as lines: one per kind for a whole run, not one per scan. No imports, so the gate's text can use it without loading a browser.

/** The kinds of note, in the order their lines are printed. */
export const SCROLL_NOTE = Object.freeze({ modal: 'modal', popup: 'popup', opened: 'opened', end: 'end', loading: 'loading', hidden: 'hidden', clipped: 'clipped' });

/** @typedef {{ kind: keyof typeof SCROLL_NOTE, checkpoint: string, width?: number, count?: number }} ScrollNote  One thing one scan's scroll could not do; `count` is the elements of a `hidden` note. */

const TEXT = Object.freeze({
  modal: 'not scrolled, a modal dialog is open; content shown only on scroll is not scanned',
  popup: 'not scrolled, a menu or popover is open; content shown only on scroll is not scanned',
  opened: 'scrolling opened a dialog, menu or popover; it was left open and the scan includes it, and may miss what is behind it',
  end: 'not scrolled to the end; content further down that appears only on scroll is not scanned',
  loading: 'requests started by the scroll were still pending after 2 s; what they load may not be scanned',
  hidden: 'elements with text were hidden again, or never shown (opacity 0 or visibility), after being scrolled past; they are not fully scanned',
  clipped: 'content below the fold is clipped (overflow hidden) around the scroll container; axe skips contrast and label-in-name there',
});

/** How many checkpoints a line names before `+N more`. */
const LISTED = 8;

/**
 * @param {{ flow: string, notes?: ScrollNote[] }[]} results the walk's results
 * @returns {string[]} one line per kind that occurred: its text, the number of scans (and of elements, for `hidden`: the most in one scan) and the checkpoints with their widths
 */
export function scrollLines(results) {
  return Object.values(SCROLL_NOTE).flatMap((kind) => {
    const notes = results.flatMap((r) => (r.notes ?? []).filter((n) => n.kind === kind).map((n) => ({ ...n, at: `${r.flow} / ${n.checkpoint}` })));
    if (!notes.length) return [];
    const at = new Map();
    for (const n of notes) at.set(n.at, [...(at.get(n.at) ?? []), n.width]);
    const spots = [...at].map(([name, widths]) => `${name} (${[...new Set(widths.filter(Boolean))].join(', ')}px)`);
    const more = spots.length > LISTED ? `, +${spots.length - LISTED} more` : '';
    const most = kind === SCROLL_NOTE.hidden ? `, up to ${Math.max(...notes.map((n) => n.count ?? 0))} elements` : '';
    return [`scroll: ${TEXT[kind]} (${notes.length} ${notes.length === 1 ? 'scan' : 'scans'}${most}): ${spots.slice(0, LISTED).join(', ')}${more}`];
  });
}
