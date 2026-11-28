# Playwright walk

Walks the flows in `a11y.config.json` in a real browser and writes findings in the shape of `scripts/findings.mjs` (described in `references/findings.md`).

```sh
a11y walk --config a11y.config.json --flow sign-in[,other] [--widths 320,1280] [--evidence mock-data]
```

Spot check, no config: `a11y walk --url <url> [--widths 320,1280] [--out <dir>]` builds a one-page config in memory (one flow, one `scan` on that URL, the gate's checks `dialog`, `axe`, `rendered-html`) and writes to a temp folder (`<os tmp>/a11y-spot-check`) unless `--out` is given; it writes nothing into the project. With `--config` as well, `--url` wins and one line says so.

Output: `<docs.rawOutput>/<YYYY-MM-DD>/<flow>/findings.json`, `summary.md` (counts by severity, top items, errors, what was not checked, plus `Checks run:`, `Not run:` and a `Scanned:` line with the final URL of each page, noting a redirect) and `html/` (the rendered HTML of each scan, which the `rendered-html` findings point into). Widths default to `[320, 1280]` and run narrowest first; a finding seen at several widths is kept once (the narrowest). Values for `fill` come from `valueEnv` and are never printed; before walking, every `valueEnv` of the flows (and of their `after` setup flows) must be set (the names are listed if not). An empty value counts as unset.

## Flows, widths, setup flows

- `flows[].widths` and `steps[].widths` limit where a flow or a step runs.
- `flows[].after` is the id of a setup flow (for example a sign-in). It runs once per width in its own browser context; its Playwright `storageState` (cookies, local storage) starts the flow's context. Scans in a setup flow are skipped, but the config still needs one `scan` step in it (every flow has one).
- A flow with a step marked `todo` (a locator name not confirmed against the page) is refused before the browser starts. `stack.mockBackend.ready`, if set, must answer 2xx or 3xx first. A main document answered with status 400 or above, (unless the `goto` step says `expectStatus`), or `stack.app.errorText` (whole text of a visible element) visible at a scan or after a `waitFor`, makes the flow error. Locators take `exact: true` (role, label, text).
- A flow that fails (a locator that never matches, a page that does not load) records its error in `summary.md` and keeps the findings it already has; the run goes on with the next flow. `run.mjs` exits 1 if any flow failed; the gate exits 2.

## What runs at each `scan`

Before each scan the walk waits for the network to go idle and for one animation frame. Then, in this order: the dialog check (only with `"dialog": true`: focus inside, Esc closes, focus returns to the opener; it re-opens the dialog afterwards), axe (WCAG 2.0 to 2.2 A/AA tags), `rendered-html` (html-validate on `page.content()`, html-validate's `a11y` preset plus `heading-level`; error → `required`, warning → `recommended`; the kit sets rules whose docs page cites no WCAG criterion to `warn`, see `RENDERED_CONFIG`), structure (headings, landmarks, skip link), tab walk (focus indicator, off-screen focus, keyboard trap), DOM order vs visual order, inputs with no accessible name, non-text contrast of controls (from rendered colours). Reflow runs at 320 px (else the narrowest width up to 400); zoom 200% and text spacing at the widest width, from 1280 px. Focus and scroll position are restored after each scan. Locators are strict: one that matches several elements fails; add `"nth": 0` to pick one on purpose.

Severity has one path (`severityFor` in `scripts/findings.mjs`): `required` when a cited WCAG criterion is within the project's target, otherwise `recommended`. Best-practice checks cite no criterion, so they are `recommended`. Anything a check cannot decide is `needs-human`, and so are the three heuristics: no visible focus indicator, non-text contrast measured from rendered colours, and text clipped under 1.4.12 spacing. `runChecks(page, ctx, { only })` takes a list of check names (`dialog`, `axe`, `rendered-html`, `structure`, `keyboard`, `labels`, `contrast`, `reflow`, `zoom`, `spacing`); the gate and `a11yScan` use it (through `GATE_CHECKS`, exported from `checks.mjs`) to run three of them.

## In an existing Playwright suite

```js
import { a11yScan } from 'a11y/scripts/walk/e2e.mjs'; // after `npm i -D github:jpsantospm/a11y#<commit>`

test('settings', async ({ page }) => {
  await page.goto('/settings');
  const findings = await a11yScan(page, { flow: 'settings', checkpoint: 'settings page' });
  expect(findings.filter((f) => f.severity === 'required')).toEqual([]);
});
```

By default `a11yScan` runs the gate's checks (`dialog`, `axe`, `rendered-html`); pass `checks: 'all'` to run all ten. The `required` assert above fits new or already clean pages. On a legacy page with known failures it fails on day one: leave those to the gate and its baseline, and add the assert page by page as each one comes clean.

Keep `flow` and `checkpoint` stable: finding ids are built from them. Pass `{ dialog: true, opener }` (a Locator) after opening a dialog. With one viewport, reflow runs when it is 400 wide or narrower, zoom and text spacing when it is 1280 or wider.

## Tests

`npm test`. The browser tests use `page.setContent` on tiny HTML and skip with a reason if headless Chromium can't start.
