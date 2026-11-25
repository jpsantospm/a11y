# Keyboard matrix and "announced as"

**Do this:** for each component type, press the keys below and confirm the result; then listen to how a screen reader announces it. Every function must work by keyboard alone (WCAG 2.1.1), with no trap (2.1.2), in a logical order (2.4.3), with a visible focus (2.4.7).

**If you don't:** people who cannot use a pointer are blocked at that component.

Patterns follow the W3C ARIA Authoring Practices Guide (APG); check it for details.

## Keys per component

| Component | Keys |
|---|---|
| Link | Enter follows |
| Button | Enter or Space activates |
| Checkbox | Space toggles |
| Radio group | Tab enters the group once; arrows move and select; Shift+Tab leaves |
| Text field | Typing; Tab leaves; Esc does not clear unexpectedly |
| Select / listbox | Arrows move; Home/End; type-ahead; Enter or Space picks; Esc closes |
| Combobox | Arrows open and move; Enter picks; Esc closes, then clears |
| Tabs | Tab to the tab list; arrows move between tabs; Tab moves into the panel |
| Menu / menu button | Enter/Space/Down opens; arrows move; Esc closes and returns focus to the button |
| Disclosure / accordion | Enter or Space toggles |
| Dialog (modal) | Focus moves in on open; Tab cycles inside; Esc closes; focus returns to the opener; page behind is inert |
| Tooltip | Appears on focus as well as hover; Esc dismisses (1.4.13) |
| Slider | Arrows step; Home/End; PageUp/PageDown larger steps |
| Date picker | Arrows move days; PageUp/Down months; Esc closes; typing is possible too (2.5.7 needs a non-drag alternative) |
| Carousel | Pause control reachable; previous/next buttons |
| Toast | Not focus-stealing; announced by `status`/`alert`; dismissable |

## Global checks

- Tab through the whole page forwards and backwards; the order matches the visual order.
- Focus is always visible and never hidden behind sticky headers (2.4.11).
- A skip link or landmarks let you bypass repeated blocks (2.4.1).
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
