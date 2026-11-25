# Auditing flows across states and widths

**Do this:** walk every route in one scripted pass, once per account state (new, active, expired, empty, error), at 320, 390 and 1280 px wide. Run the checks after each interaction, not only on page load. Say what you could not reach.

**If you don't:** you audit the happy path only. Dialogs, toasts, empty states and error pages are where most failures hide.

## Tooling

- Playwright plus `@axe-core/playwright`, with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`.
- A scripted run is cheaper and repeatable than driving a browser by hand. Use hand-driven tools only for spot checks.
- Keep scripts and raw reports out of the product source tree (the kit writes them to `docs.rawOutput`, git-ignored).

## What to walk

- Every route, plus every same-origin link found on each page.
- Every **account state**. A mock backend with one switch per state works well. Audit a screen once if it is identical across states.
- Widths: 320 (reflow, 1.4.10), 390 (phone), 1280 (desktop). Zoom 200% and text spacing run at 1280.
- A separate sign-in page (for example an identity provider's theme) gets the same walk: sign-in, failed sign-in, empty submit, register, reset password.

## Checks per checkpoint

| Check | What it looks at | WCAG |
|---|---|---|
| axe | rules, nodes, impact | many |
| Title | unique, specific `document.title` | 2.4.2 |
| Headings | one `h1`, no skipped levels, not repeated by the first `h2` | 1.3.1, 2.4.6 |
| Landmarks | `main`, `nav`, `header`, `footer` present once where needed | 1.3.1, 2.4.1 |
| Live regions | `role=status/alert`, `aria-live` exist | 4.1.3 |
| Tab walk | every stop shows a visible ring | 2.4.7, 2.1.1 |
| Non-text contrast | control borders and fills vs surround (heuristic) | 1.4.11 |
| Reflow | no horizontal scroll at 320 px | 1.4.10 |
| Zoom 200% | no clipped or overlapping text | 1.4.4 |
| Text spacing | apply the 1.4.12 styles, look for clipping | 1.4.12 |

## Dialogs

Open each one **by keyboard**, then check: axe with it open; focus is inside; Esc closes; focus returns to the opener.

## Evidence labels

`browser` (seen in a run), `code` (read in source only), `mock-data` (seen against mock data: markup is reliable, copy and empty/error states need a recheck on real data). Always say which.

## Dev-only errors

An error screen may exist only in the dev setup (SSR error, missing env variable). Check on a normal setup before reporting it. Until then it is "not reached, code only".

## What to expect

axe finds only part of the problems; in one audit it found three failing rules, while scripted checks and code reading found most of the rest. A clean axe report is not a pass.

## Needs a human or assistive technology

- Text contrast over images, gradients, video (axe reports "incomplete").
- Screen-reader announcements: toasts, step and route changes, live updates, errors.
- Voice control (label in name, dialog focus order).
- Focus-ring contrast on photos and dark surfaces; controls with fill but no border.
- Overlap at 200% zoom and text spacing.
- Third-party widgets, real-time calls, anything seen only against mock data.

## Output

One JSON report per state and width, and one summary: each earlier finding as still fails / fixed / partly / not reached / stale, new findings, and the needs-a-human list.

Sources: [axe-core rules](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md) · [Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Last checked: 2026-11-25
