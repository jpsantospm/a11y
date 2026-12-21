# Common single-page-app failures

**Do this:** scan for these patterns first; they recur in React, Vue and Angular apps alike. Detect: **axe** = an axe rule finds it, **script** = a scripted check, **code** = read the source, **AT** = needs a screen reader or voice control.

**If you don't:** the same fixes come back as new findings every release.

| Pattern | WCAG | Detect | Fix |
|---|---|---|---|
| `aria-label` on a role-less `div` (ignored) | 1.1.1, 4.1.2 | code | Use a real element or add a role; or use visible text |
| Media with no name or text alternative | 1.1.1, 1.2.1 | script, code | Label it; add a description or transcript |
| Reduced-motion hides media and nothing replaces it | 1.1.1, 2.2.2 | script, code | Show a still image plus text, not `display:none` |
| Auto-advancing carousel or looping video, no pause | 2.2.2 | script | Add a pause control; stop on reduced motion |
| List content in `<p>`; `<ol>` with `role=separator` children | 1.3.1 | axe `list`, code | `ul`/`ol` with `li` only |
| `h1` hidden at a breakpoint, missing, or repeated by the first `h2` | 1.3.1, 2.4.6 | script | One visible `h1` at every width |
| Generic or shared page titles | 2.4.2 | script | Unique title per route and meaningful state |
| Focus lost when content swaps in place | 2.4.3 | code, AT | Move focus to the new content or its heading; return it on close |
| `outline: none` with no replacement | 2.4.7 | script, code | Visible ring, ≥ 3:1 against its surround |
| Visible label not in the accessible name | 2.5.3 | axe `label-content-name-mismatch` | Start the name with the visible text (only when a visible text label exists; no visible label is 4.1.2; [how the name is computed](https://www.w3.org/TR/accname-1.2/)) |
| Hard-coded English labels ("Close") | 3.1.2 | code | Take labels from locale files |
| Radio group applies a setting on arrow focus | 3.2.2 | code, AT | Require confirmation |
| Format hint only as placeholder | 3.3.2 | code | Visible hint, linked by `aria-describedby` |
| Error text tied to the wrong field or not announced | 3.3.1 | code, AT | `aria-invalid` + `aria-describedby`; announce it |
| Error by colour only | 1.4.1, 3.3.1 | code | Add text saying what is wrong |
| Disabled button with no reason | 4.1.2, 3.3.1 | code | Say why, or keep it enabled and explain on press |
| `aria-pressed` plus a label that flips ("Mute"/"Unmute") | 4.1.2 | code | One or the other, not both |
| `div aria-disabled` as a button | 4.1.2 | code | A real `button` |
| Counter as `role=status` updating every second | 4.1.3 | code, AT | Announce milestones only |
| Silent route, step, status, price or list change | 4.1.3, 2.4.3 | script, AT | Live region in the shell, or move focus to the new heading |
| Toast with no role | 4.1.3 | code | `status` for success, `alert` for errors |
| Auto-dismissing toast carrying needed information | 2.2.1 | code | Longer or user-controlled; put the information in the page |
| Tooltip not hoverable, persistent or dismissable | 1.4.13 | code | Pointer can enter it; Esc dismisses |
| Single-line ellipsis clipping under zoom or spacing | 1.4.4, 1.4.12 | script | Let text wrap; no fixed heights |
| Low-contrast warning text (yellow, orange) | 1.4.3 | axe | ≥ 4.5:1 |
| Faint radio ring or toggle track | 1.4.11 | script (heuristic) | ≥ 3:1, selected and unselected |
| Time limit with no warning | 2.2.1 | code | Warn before it lapses; allow extending |
| Loading or submitting button hides its label (`visibility:hidden` or `display:none` on the text, spinner not `aria-hidden`) | 4.1.2 | code, AT | Text hidden with `display:none` or `visibility:hidden` is left out of a name computed from content (still counted when `aria-labelledby` points to it), so mid-submit the button has no name or takes the spinner's. Keep the name (`aria-label` or visually hidden text, or keep the text and overlay the spinner); `aria-hidden` the spinner; announce progress in a status live region that exists beforehand |
| Card wrapped in one `<a>` with buttons or links inside | 4.1.2 | axe `nested-interactive`, code | Don't nest interactive content: make the title the link, and keep other controls outside it |
| Stretched-link card: `::after` positioned over the whole card | `required` only if it blocks a task, else `recommended` (no clear SC) | code, AT | The link's name is the title (fine). Controls nested in the card sit under the overlay: a pointer can't hit them, and a screen-reader double-tap (VoiceOver iOS, TalkBack activate at the focused element's centre) can land on the overlay. Lift nested controls above it (`position: relative` and a higher `z-index`) |
| Live region created at the moment of the click | 4.1.3 | AT | The region must exist **before** its text changes. Screen readers are not guaranteed to announce a region created mid-flow (Guidepup gotchas, Example 1); the kit's own checks found that axe passes it |

## Notes

- A fix can create the next failure: a retry state after an expiry is still not a warning before it.
- Check state, not just markup: dialogs, toasts and error screens fail only when raised.
- Fill-only controls and contrast over images need a human.

Sources: [WCAG 2.2 Understanding docs](https://www.w3.org/WAI/WCAG22/Understanding/) · [Guidepup testing gotchas](https://github.com/guidepup/guidepup.dev/blob/main/docs/introduction/accessibility-testing-gotchas.md)

Last checked: 2026-11-25
