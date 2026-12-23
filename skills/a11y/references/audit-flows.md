# Auditing flows

**Do this:** walk the flows in `a11y.config.json`, one by one, each in the account state it needs, at 320 and 1280 px. Run the checks after each interaction, not only on page load. Say what you could not reach.

**If you don't:** you audit the happy path only. Dialogs, toasts, empty states and error pages are where most failures hide.

## What to walk

- **Flows, not routes.** The walk follows the steps you write; it does not crawl links. Add a flow for any journey it should reach. Each flow states its **data state** (`flows[].data`): the person, or the mock backend, puts the app in that state before the walk (a seed script, a mock state, a test account).
- **Signed-in flows** name a setup flow (`"after": "sign-in"`): it runs once per width and its login is reused.
- **Widths:** 320 (reflow, 1.4.10) and 1280 (desktop) by default. A flow or step can limit its widths (a mobile-only menu). Zoom 200% and text spacing run at the widest width (at least 1280).
- **Choosing flows** ([WCAG-EM 2.0, step 3](https://www.w3.org/TR/wcag-em-2/#step3)): the kit recommends the common pages (home, sign-in, help or contact, accessibility statement), one page for each distinct template or component type, and every step of a complete process (the default path and the critical branches). Add a few pages chosen at random as a check: if they show problems the chosen flows do not, add flows.
- A separately built login or identity-provider page gets the same walk: sign-in, failed sign-in, empty submit, register, reset password.
- Keep scripts and raw reports out of the product source tree (the kit writes them to `docs.rawOutput`, git-ignored).

## Checks per checkpoint

On a dev server the checks, axe and the rendered-HTML check skip the framework's own overlays and toolbars (`nextjs-portal`, `vite-error-overlay`, `astro-dev-toolbar`, `#nuxt-devtools-container`, `devframes-dock-embedded`) and everything inside them: they are not the app, and the walk would report their off-screen focus stops and contrast. The list is `DEV_OVERLAY_SELECTORS` in `scripts/walk/dev-overlays.mjs`. If an overlay holds an open dialog (a runtime error, for example), the walk warns once for that checkpoint and width: the scan may not be the app's real state, so fix the error and walk again. Hits inside a UI library's live announcer (`[data-live-announcer]`, react-aria; the list is in `scripts/walk/live-announcers.mjs`) are not skipped: axe still scans them, but the finding is `needs-human` (its own row in the summary's "Needs a person" table) with a note that the node is the library's, not the app's markup (confirm announcements are heard; report upstream if broken). The announcer is found from the node's path, also when react-aria has already removed the node; a node that vanished with no announcer left around it keeps its severity and a note that it was gone before the kit could check. Nodes in shadow roots are followed; a target through an iframe is not resolved. The same markup outside the announcer keeps its normal severity.

Run by [`scripts/walk`](https://github.com/premium-minds/a11y/blob/main/scripts/walk) at every `scan`, after the page settles (network idle, finite animations finished, the DOM unchanged for 300 ms, at most 2 s, and one animation frame) and the page is scrolled through and back, so content that appears on scroll and stays is checked (not while a modal dialog, menu or popover is open; limits in that folder's README):

| Check | What it looks at | WCAG |
|---|---|---|
| axe | rules, nodes, impact (includes `document-title`, 2.4.2) | many |
| Rendered HTML | html-validate on the page as rendered (the `html-validate:a11y` preset, plus `heading-level` as a warning) | various |
| Structure | one visible `h1`, no skipped heading levels, a `main` landmark, a skip link when there is navigation (reported as `no-skip-link`, `recommended`, since it cites no criterion; landmarks or headings can satisfy 2.4.1. With no skip link, landmarks or headings on a page with repeated blocks, record a separate 2.4.1 finding, `required`; `keyboard.md`) | 1.3.1, 2.4.1, 2.4.6 |
| Labels | fields with no accessible name, placeholder-only names, labels pointing nowhere | 1.3.1, 3.3.2, 4.1.2 |
| Dialog (`"dialog": true`) | focus inside, Esc closes, focus returns (runs first at that scan) | 2.4.3; Esc: APG practice |
| Tab walk | every stop shows a visible ring; CSS that reorders focusable content (needs a human); focus that cycles and never leaves (a trap, `required`); stops Tab never reaches while focus still leaves for the browser (needs a human) | 2.4.7, 2.4.3, 2.1.2, 2.1.1 |
| Non-text contrast | control borders and fills vs surround (heuristic; rated `needs-human`, a person confirms) | 1.4.11 |
| Reflow | no horizontal scroll at 320 | 1.4.10 |
| Zoom 200% | clipping or overlap | 1.4.4 |
| Text spacing | the 1.4.12 styles applied, clipping looked for | 1.4.12 |
| Motion | a finite animation still running when the 5 s settle gives up (a carousel restarting one; needs-human; spinners are not flagged) | 2.2.2 |

Manual, not run by the walk: whether a page title is meaningful (2.4.2; axe only checks it exists), whether status messages reach a screen reader (4.1.3), and anything reached only by following links outside the listed flows.

## Dialogs

Open each one **by keyboard** (a step, then a `scan` with `"dialog": true`): axe runs with it open; focus is inside; Esc closes; focus returns to the opener.

## Evidence labels

`browser`, `code`, `mock-data`, `manual`: what each means is in [findings.md](findings.md). Always say which.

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
- 2.4.5 Multiple Ways, 3.2.3 Consistent Navigation and 3.2.4 Consistent Identification compare pages across the site, so a single-flow walk cannot judge them. Check them by hand across the walked flows.
- Page titles that exist but say nothing useful; live-region announcements (4.1.3).
- Third-party widgets, real-time communication, anything seen only against mock data.

The manual pass that covers these: [manual/README.md](manual/README.md).

## Output

Per flow, `findings.json` and `summary.md` in `<docs.rawOutput>/<date>/<flow>/`. A flow that fails keeps its findings and its error is written in `summary.md`; the other flows still run. Whether earlier findings still fail, were fixed or are stale is the gate's job (`failure-baseline-gate.md`), not the walk's.

Sources: [axe-core rules](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md) · [Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing) · [html-validate rules](https://html-validate.org/rules/) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Last checked: 2026-11-25
