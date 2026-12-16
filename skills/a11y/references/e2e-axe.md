# Scanning from your own Playwright tests

The kit puts no code in a project. For pages your E2E tests already open, use `@axe-core/playwright` directly (`npm i -D @axe-core/playwright`). The CI gate (`<a11y> gate`) stays the check that blocks; this only fails a test early on pages that are already clean.

```js
import AxeBuilder from '@axe-core/playwright';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('settings has no axe violations', async ({ page }) => {
  await page.goto('/settings');
  const { violations } = await new AxeBuilder({ page })
    .options({
      runOnly: { type: 'tag', values: TAGS },
      rules: { 'label-content-name-mismatch': { enabled: true } },
    })
    .analyze();
  expect(violations).toEqual([]);
});
```

- **Tags:** the same five the kit uses (WCAG 2.0 to 2.2, A and AA).
- **`label-content-name-mismatch`** (2.5.3) is experimental in axe and off by default; the kit turns it on.
- **One `.options()` call.** Pass `runOnly` and `rules` together. Calling `.options()` after `.withTags()` drops the tag filter.
- **Failing the test:** `expect(violations).toEqual([])` prints each violation with its nodes. To fail only on some, filter first (for example `violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')`).
- **Legacy pages** with known failures fail on day one. Leave them to the gate (its report, or its baseline if the project has one), and add the assert page by page as each comes clean.
- Open the dialog, menu or state you want to scan before `analyze()`; axe sees only what is rendered.
