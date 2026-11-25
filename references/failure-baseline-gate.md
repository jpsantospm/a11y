# Failure-baseline gate (the ratchet)

**Do this:** put known failures in a checked-in file. A new failure fails the build; a baseline entry that no longer reproduces also fails until someone removes it. The list can only shrink. Ship the gate **before** fixing anything.

**If you don't:** fixes regress silently, or you must fix everything before any protection starts.

## Rules

- Each entry: rule, flow, checkpoint, target, severity, reason, date added, ticket.
- Seed the file from the first audit; new projects start empty.
- Each fix PR deletes its own entries.
- If a tool produces no valid report, the gate **fails**. Never pass silently. Pin tool versions.
- Only `required` and `recommended` findings fail it; `optional` and `needs-human` do not.

## Suite

Per flow × account state × width, against a mock backend: axe with WCAG A/AA tags; a **partial** aria snapshot (landmarks, headings, main controls' role and name, not the whole page); a dialog keyboard check (open, Esc closes, focus returns).

Keep heuristic checks (focus visibility, contrast estimates) out of the gate; they are noisy.

A separate sign-in theme gets the same suite only when its path changes.

## Where

One blocking job on hosted Linux (mock backend, app, Playwright Chromium) plus a local command. No new pre-commit hook.

## Lint

An a11y lint plugin for your framework at its strict preset, with a component mapping so rules apply to wrappers. Leave vendored component folders unlinted; browser tests cover them.

## Not proposed

| Option | Why not |
|---|---|
| axe in jsdom unit tests | No layout, so contrast is skipped; duplicates route tests |
| Virtual screen reader | A simulation |
| Screen-reader CI job | Slow, flaky, costly; see [screen-reader-automation.md](screen-reader-automation.md) |

## Definition of done for UI changes

- Focus returns when a dialog or panel closes.
- Status changes are announced.
- Reflow works at 320 px.
- The page has a specific title.
- A short screen-reader check when the change touches dialogs, calls, forms or live updates.
- A new route or state is added to the test list.
- Does this change the accessibility statement? If so, update it in the same PR.

## Manual rhythm

Per release: NVDA on key flows (JAWS if available), iOS VoiceOver on the same flows. Log who, which flows, and tickets for failures.

## Cost

One Linux CI job. Minutes **not measured**: depends on routes × states × widths.

Sources: [Playwright aria snapshots](https://playwright.dev/docs/aria-snapshots) · [axe-core](https://github.com/dequelabs/axe-core)

Last checked: 2026-11-25
