# HTML and CSS guidance

**Do this:** use the right HTML element first, add ARIA only where HTML cannot say it, make layout and type fluid, and respect the user's settings. This is guidance, not a gate; the checks that can be automated live in the scripts.

**If you don't:** you rebuild keyboard and screen-reader behaviour by hand, and it breaks in the states you did not test.

## HTML

- **Native first** (WCAG 4.1.2, 2.1.1): `button` for actions, `a href` for navigation, `input`/`select`/`textarea` with a `label` for fields, `dialog` or a tested library for dialogs. A `div` with a click handler gets none of this.
- **Structure** (1.3.1, 2.4.1, 2.4.6): one `main`, `nav`, `header`, `footer`; headings in order with one `h1`; real `ul`/`ol`/`table`.
- **ARIA only when needed.** No ARIA is better than wrong ARIA. Never put `role` on an element that already has it. Interactive roles need keyboard support and states (`aria-expanded`, `aria-pressed`, `aria-current`). `aria-label` is not allowed on role-less `div`/`span` (ARIA 1.2 prohibits naming the `generic` role: [spec](https://www.w3.org/TR/wai-aria-1.2/#generic)).
- **Names** (2.5.3): the accessible name starts with the visible text.
- **Language** (3.1.1, 3.1.2): `lang` on `html`, and on passages in another language.
- **Progressive enhancement:** links and forms work without JavaScript where feasible; script improves them.
- **Hiding correctly:**

| Want | Use |
|---|---|
| Hidden from everyone | `hidden`, `display:none`, `visibility:hidden` |
| Hidden visually, still read | A visually-hidden utility class (clip, 1px), not `display:none` |
| Decorative | `alt=""`, or `aria-hidden="true"` on icons next to text (see the [WAI alt decision tree](https://www.w3.org/WAI/tutorials/images/decision-tree/); whether alt text is good needs a human) |
| Removed from reading but visible | `aria-hidden` only on non-focusable content |

  Never `aria-hidden` on something focusable.

## CSS

- **Fluid layout and type** (1.4.4, 1.4.10): `rem`/`%`/`clamp()`, `min-width` not fixed widths, wrapping text, no fixed heights on text containers. Content works at 320 px wide with no horizontal scroll (two-axis content such as tables and maps excepted).
- **Never lock zoom:** no `maximum-scale=1` or `user-scalable=no` (1.4.4).
- **Focus** (2.4.7, 2.4.11, 1.4.11): use `:focus-visible` with a ring of at least 3:1 against its surroundings. Never `outline:none` without a replacement. See [focus.md](focus.md).
- **Reduced motion** (2.3.3 AAA; 2.2.2 for auto-moving content): honour `@media (prefers-reduced-motion: reduce)`. See [motion-and-zoom.md](motion-and-zoom.md).
- **Forced colours:** use `@media (forced-colors: active)` for fixes; use system colour keywords for borders and focus; avoid `forced-color-adjust: none` unless essential. Backgrounds drawn only with `background-image` or `box-shadow` can vanish.
- **Colour** (1.4.1, 1.4.3, 1.4.11): never colour alone; text 4.5:1 (3:1 large); UI components and graphics 3:1.
- **Content from CSS** (`::before`) is read by some screen readers: no meaning that exists only there.
- **Target size** (2.5.8): at least 24×24 CSS px. See [target-size.md](target-size.md).
- **Preferences:** consider `prefers-contrast` and `prefers-color-scheme`.

Sources: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [ARIA in HTML](https://www.w3.org/TR/html-aria/) · [First rule of ARIA](https://www.w3.org/TR/using-aria/#rule1) · [MDN: prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion) · [MDN: forced-colors](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/forced-colors)

Last checked: 2026-11-25
