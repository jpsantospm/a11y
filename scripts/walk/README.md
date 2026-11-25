# Playwright walk

Walks the flows in `a11y.config.json` in a real browser and writes findings in the shape of `docs/decisions.md`.

```sh
node scripts/walk/run.mjs --config a11y.config.json --flow sign-in[,other] [--widths 320,1280] [--evidence mock-data]
```

Output: `<docs.rawOutput>/<YYYY-MM-DD>/<flow>/findings.json` and `summary.md` (counts by severity, top items, what was not checked). Widths run narrowest first; a finding seen at several widths is kept once (the narrowest). Values for `fill` come from `valueEnv` and are never printed.

## What runs at each `scan`

axe (WCAG 2.0 to 2.2 A/AA tags), structure (headings, landmarks, skip link), tab walk (focus indicator, off-screen focus, keyboard trap), DOM order vs visual order, inputs with no accessible name, non-text contrast of controls (from rendered colours). Reflow runs at 320 px (else the narrowest width up to 400); zoom 200% and text spacing at the widest width, from 1280 px. Before walking, every environment variable named in a flow's `auth` or `valueEnv` must be set (the names are listed if not). Locators are strict: one that matches several elements fails; add `"nth": 0` to pick one on purpose. With `"dialog": true` the dialog check also runs: focus inside, Esc closes, focus returns to the opener (the check re-opens the dialog afterwards). Anything the check cannot decide is `needs-human`.

## In an existing Playwright suite

```js
import { a11yScan } from '<path-to-skill>/scripts/walk/e2e.mjs';

test('settings', async ({ page }) => {
  await page.goto('/settings');
  const findings = await a11yScan(page, { flow: 'settings', checkpoint: 'settings page' });
  expect(findings.filter((f) => f.severity === 'required')).toEqual([]);
});
```

Keep `flow` and `checkpoint` stable: finding ids are built from them. Pass `{ dialog: true, opener }` (a Locator) after opening a dialog.

## Tests

`npm test`. The browser tests use `page.setContent` on tiny HTML and skip with a reason if headless Chromium can't start.
