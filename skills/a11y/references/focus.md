# Focus

**Do this:** keep focus visible, in a logical order, and under control when content changes: move it to new content, return it when that content closes.

**If you don't:** keyboard and screen-reader users lose their place and have to start from the top.

- **Visible** (2.4.7): style `:focus-visible`; ring at least 3:1 against its surround (1.4.11); never `outline:none` without a replacement. On dark or photo backgrounds, check both light and dark parts.
- **Not obscured** (2.4.11, AA in 2.2): sticky headers and cookie banners must not hide the focused element.
- **Order** (2.4.3): follows reading order; avoid positive `tabindex`.
- **Dialogs:** a dialog needs `role="dialog"` (or `<dialog>`) and an accessible name; without either it fails 4.1.2. Move focus in on open (to the first control or the title) and return it to the opener on close; a modal that does neither fails 2.4.3 ([Understanding 2.4.3](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html), example 2; F85), so it is `required`. Keep focus inside, close on Esc (APG practice, not a WCAG failure when a keyboard-reachable close control exists). Make the page behind inert (`aria-modal` and an inert page are APG practice; a 2.4.3 failure only if focus actually leaves the open modal).
- **Content swaps** (route, step, panel): move focus to the new heading or main control; announce with a live region if focus can't move.
- **Deleted focused element:** send focus somewhere sensible (next item, list heading).
- **No traps** (2.1.2); no focus change on focus or input alone (3.2.1, 3.2.2).
- **`tabindex="-1"`** only for scripted focus targets; `tabindex="0"` only on real widgets.

Sources: [Understanding 2.4.7](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) · [Understanding 2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) · [APG dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)

Last checked: 2026-11-25
