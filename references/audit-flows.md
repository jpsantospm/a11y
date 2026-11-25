# Auditing flows across states and widths

**Do this:** walk every route in one scripted pass, once per account state (new, active, expired, empty, error), at 320, 390 and 1280 px wide. Run the checks after each interaction, not only on page load. Say what you could not reach.

**If you don't:** you audit the happy path only. Dialogs, toasts, empty states and error pages are where most failures hide.

## Tooling

- Playwright plus `@axe-core/playwright`, with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`.
- A scripted run is cheaper and repeatable than driving a browser by hand. Use hand-driven tools only for spot checks.
- Keep scripts and raw reports out of the product source tree (the kit writes them to `docs.rawOutput`, git-ignored).

## What to walk

- Every route you list in the config, as flow steps. The walk follows the steps you write; it does not crawl links. Add a flow for any route it should reach.
- Every **account state**. A mock backend with one switch per state works well. Audit a screen once if it is identical across states.
- Widths: 320 (reflow, 1.4.10), 390 (phone), 1280 (desktop). Zoom 200% and text spacing run at the widest width (at least 1280).
- A separately built login or identity-provider page gets the same walk: sign-in, failed sign-in, empty submit, register, reset password.

## Checks per checkpoint

Run by `scripts/walk` at every `scan`:

| Check | What it looks at | WCAG |
|---|---|---|
| axe | rules, nodes, impact (includes `document-title`, 2.4.2) | many |
| Structure | one visible `h1`, no skipped heading levels, a `main` landmark, a skip link when there is navigation | 1.3.1, 2.4.1, 2.4.6 |
| Labels | fields with no accessible name, placeholder-only names, labels pointing nowhere | 1.3.1, 3.3.2, 4.1.2 |
| Tab walk | every stop shows a visible ring; CSS that reorders focusable content (needs a human) | 2.4.7, 2.4.3 |
| Non-text contrast | control borders and fills vs surround (heuristic: needs a human) | 1.4.11 |
| Reflow | no horizontal scroll at 320 | 1.4.10 |
| Zoom 200% | clipping or overlap | 1.4.4 |
| Text spacing | the 1.4.12 styles applied, clipping looked for | 1.4.12 |
| Dialog (`"dialog": true`) | focus inside, Esc closes, focus returns | 2.1.2, 2.4.3 |

Manual, not run by the walk: whether a page title is meaningful (2.4.2; axe only checks it exists), whether status messages reach a screen reader (4.1.3), and anything reached only by following links outside the listed flows.

## Dialogs

Open each one **by keyboard** (a step, then a `scan` with `"dialog": true`): axe runs with it open; focus is inside; Esc closes; focus returns to the opener.

## Evidence labels

`browser` (seen in a run), `code` (read in source only), `mock-data` (seen against mock data: markup is reliable, copy and empty/error states need a recheck on real data). Always say which.

## Dev-only errors

An error screen may exist only in the dev setup (SSR error, missing env variable). Check on a normal setup before reporting it. Until then it is "not reached, code only".

## What to expect

axe finds only part of the problem, so a clean axe report is not a pass (`findings.md`).

## Needs a human or assistive technology

- Text contrast over images, gradients, video (axe reports "incomplete").
- Screen-reader announcements: toasts, step and route changes, live updates, errors.
- Voice control (label in name, dialog focus order).
- Focus-ring contrast on photos and dark surfaces; controls with fill but no border.
- Overlap at 200% zoom and text spacing.
- Page titles that exist but say nothing useful; live-region announcements (4.1.3).
- Third-party widgets, real-time communication, anything seen only against mock data.

## Output

Per flow, `findings.json` and `summary.md` in `<docs.rawOutput>/<date>/<flow>/`. Whether earlier findings still fail, were fixed or are stale is the gate's job (`failure-baseline-gate.md`), not the walk's.

Sources: [axe-core rules](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md) · [Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Last checked: 2026-11-25
