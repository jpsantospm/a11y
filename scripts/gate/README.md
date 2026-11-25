# Gate

The known-failures ratchet. It fails the build on a **new** `required` or `recommended` finding, and on a **stale** entry in `known-failures.json` (listed, but no longer found). The list can only shrink. `optional` and `needs-human` findings never fail it. Rules: `docs/decisions.md` § Gate and `references/failure-baseline-gate.md`.

## Run locally

Start the app (and mock backend) first, then:

```sh
eslint -f json -o eslint-report.json .   # your lint run
node scripts/gate/gate.mjs --config a11y.config.json [--flows main|all|id1,id2] [--lint eslint-report.json] [--evidence browser|mock-data]
node scripts/gate/gate.mjs --config a11y.config.json --lint-only --lint eslint-report.json   # Light: no walk, no flows (alias --no-walk)
```

Exit codes: `0` pass, `1` new or stale failures, `2` a tool produced no valid result (walk threw or reached no scan, lint report missing or invalid). The gate never passes silently. Every run writes `findings.json` and `result.txt` to `<docs.rawOutput>/<date>/gate/` (the CI artifact). A partial run (`--flows`) only judges the entries of the flows it walked.

## What it checks

Per flow × width: axe (WCAG A/AA tags), the dialog keyboard check on scans marked `"dialog": true`, lint findings, and a partial aria snapshot (landmarks, headings, main controls) of the end state of the flow. The snapshot is compared only if `<dir of gate.knownFailures>/aria/<flow-id>.aria.yml` exists, in Playwright's [aria snapshot](https://playwright.dev/docs/aria-snapshots) YAML (partial templates are fine). Heuristic checks (focus visibility, contrast estimates, order, reflow, zoom, spacing) stay out of the gate; they are noisy. Run them with the walk.

## In CI

Light track: copy `ci/github-actions.light.yml` instead (lint only). Otherwise copy `ci/github-actions.yml` to `.github/workflows/a11y.yml` and fill the `<PLACEHOLDERS>`. It installs Chromium, starts the app, runs lint to JSON, runs the gate, and uploads the raw output when it fails. One blocking job on hosted Linux; no pre-commit hook. Other CI systems come later.

## Seed (legacy projects)

After the first audit, with the app running:

```sh
node scripts/gate/gate.mjs --config a11y.config.json --flows all --lint eslint-report.json --seed
```

This writes `gate.knownFailures` (default `docs/accessibility/known-failures.json`) instead of failing. It refuses to overwrite a file that already has entries unless you add `--force`. Then edit each entry: a real `reason` and a `ticket`. New projects start with `[]`.

## Remove stale entries

When a fix lands the gate lists the entry as stale. Delete that entry from the file in the same PR as the fix. Never add an entry to make a red build green without a reason and a ticket.

## What it does NOT check

- No screen readers (no NVDA, JAWS, VoiceOver, TalkBack), no voice control, no switch access. These are a manual pass per release (`references/manual/`).
- No paid tools.
- Not whether alt text, link text or error messages are good, nor captions, plain language or cognitive load.
- Only the flows and states in the config. Automated checks cover only part of the problem (UK GDS 2017: the best single tool found 41% of known barriers). A green gate is not proof of accessibility.

## Tests

`npm test`. The tests inject findings; no browser, no network.
