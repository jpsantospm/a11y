# Keyboard matrix and "announced as"

**Do this:** for each component type, press the keys below and confirm the result; then listen to how a screen reader announces it. Every function must work by keyboard alone (WCAG 2.1.1), with no trap (2.1.2), in a logical order (2.4.3), with a visible focus (2.4.7).

**If you don't:** people who cannot use a pointer are blocked at that component.

Patterns follow the W3C ARIA Authoring Practices Guide (APG); check it for details. A key the APG expects but WCAG doesn't (such as Esc to close a dialog that has a keyboard-reachable close control) is APG practice, not a WCAG failure: report it as recommended, with "APG" instead of a criterion.

## Keys per component

| Component | Keys |
|---|---|
| Link | Enter follows |
| Button | Enter or Space activates |
| Checkbox | Space toggles |
| Radio group | Tab enters the group once; arrows move and select; Shift+Tab leaves |
| Text field | Typing; Tab leaves; Esc does not clear unexpectedly |
| Listbox | Arrows move; Home/End; type-ahead; Space changes the selection (multi-select) ([APG](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/)) |
| Select-only combobox | Closed: Enter, Space or Alt+Down opens; Down opens; Up, Home, End open and move to the first or last option; typing opens and jumps to a match. Open: Up/Down move (Home/End, PageUp/PageDown too); Enter or Space sets the value and closes; Tab sets the value, closes and moves on; Esc closes and keeps the value; Alt+Up sets the value and closes ([APG example](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/)) |
| Editable combobox | Down opens the list and moves into it; Up (optional) goes to the last option; Alt+Down opens without moving focus; Enter accepts the highlighted suggestion; Esc closes the list, and optionally clears the box if the list was already closed; Alt+Up closes it; Left/Right, Home/End and typing edit the text ([APG](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)) |
| Tabs | Tab to the tab list; arrows move between tabs; Tab moves into the panel |
| Menu / menu button | Enter, Space or Down opens (Down/Up optional in APG); arrows move; Esc closes and returns focus to the button |
| Disclosure / accordion | Enter or Space toggles |
| Dialog (modal) | `role="dialog"` (or `<dialog>`) and a name, else 4.1.2; focus moves in on open and returns to the opener on close, else 2.4.3; Tab cycles inside, Esc closes, page behind is inert (APG; 2.4.3 only if focus leaves the open modal) |
| Tooltip | Appears on focus as well as hover; Esc dismisses (1.4.13) |
| Slider | Arrows step; Home/End; PageUp/PageDown larger steps |
| Date picker | Arrows move days; PageUp/Down months; Esc closes; Enter or Space selects the date, closes the dialog and returns focus to the Choose Date button ([APG](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/datepicker-dialog/)); typing is possible too (2.5.7 needs a non-drag alternative) |
| Carousel | Pause control reachable; previous/next buttons |
| Toast | Not focus-stealing; announced by `status`/`alert`; dismissable |

## Global checks

- Tab through the whole page forwards and backwards; the order matches the visual order.
- Focus is always visible and never hidden behind sticky headers (2.4.11).
- Repeated blocks can be bypassed (2.4.1): a skip link (G1), landmarks (ARIA11) or headings (H69) each satisfy it. The walk reports a missing skip link as `no-skip-link`, `recommended` (it cites no criterion), which is the right level when landmarks are good. When the page also has no landmarks or headings, record a separate finding citing 2.4.1, `required`.
- No keystroke-only shortcuts that clash with assistive tech; single-character shortcuts can be turned off or remapped (2.1.4).

## Announced as

What a screen reader should say. Wording varies by reader; check roles, name and state are all present.

| Element | Should announce |
|---|---|
| Button | name, "button" (and "pressed"/"expanded" when set) |
| Link | name, "link" |
| Text field | label, "edit text", value, "required" or "invalid" if set, and any description |
| Checkbox / switch | name, role, "checked"/"on" or "not checked"/"off" |
| Radio | name, "radio button", "1 of 3", state |
| Heading | text, "heading", level |
| Landmark | "navigation", "main", with its label if there are several |
| Dialog | its name and "dialog" on open |
| Error | the message, once, when it appears |
| Status (toast, saved, count) | the message, without moving focus |
| Image | alt text, "image"; nothing if decorative |
| Current page / step | "current page", "step 2 of 4" |

Sources: [WAI-ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/) · [Keyboard compatibility (WCAG)](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Last checked: 2026-11-25
