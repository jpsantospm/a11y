# Gate

The known-failures ratchet. It fails the build on a **new `required`** finding, and on a **stale** entry in `known-failures.json` (listed, but no longer found). The list can only shrink. `recommended`, `optional` and `needs-human` findings never fail it. Rules: `docs/decisions.md` § Gate and `references/failure-baseline-gate.md`.

## Run locally

Start the app (and mock backend) first, then:

```sh
npx eslint -f json -o eslint-report.json .   # your lint run (the config's stack.lint.command)
node scripts/gate/gate.mjs --config a11y.config.json [--flows main|all|id1,id2] [--lint <report>]... [--evidence mock-data]
node scripts/gate/gate.mjs --config a11y.config.json --lint-only --lint <report>...   # no walk, no flows, no browser
```

`--lint` can be repeated (an ESLint report and an html-validate report). The format is detected from the content: ESLint JSON (`eslint -f json`) or html-validate JSON (`html-validate -f json`). A lint **error** is `required`, a **warning** is `recommended`. WCAG criteria are attached only where known (the jsx-a11y rules, html-validate's `wcag/h*` rules). From an ESLint report only the accessibility rules are read (rule ids containing `a11y` or `accessib`); an html-validate report is read as the project configured it.

Exit codes:

- `0` pass.
- `1` a new `required` finding, or a stale entry.
- `2` no valid result: a report is missing or invalid (not a list, wrong format, plugin not loaded; an empty list `[]` is a valid, clean result), a flow failed (its error is printed and the other flows still run), the browser did not start, or the config says the project lints (`stack.lint.tool` is not `none`) but no `--lint` was given.

The gate never passes silently. Every run writes `findings.json`, `result.txt` and the rendered HTML of each scan (`html/<flow>/`) to `<docs.rawOutput>/<date>/gate/` (the CI artifact). A partial run (`--flows`) only judges the entries of the flows it walked.

## What it checks

Per flow × width: axe (WCAG A/AA tags), the dialog keyboard check on scans marked `"dialog": true`, `rendered-html` (html-validate on the page as rendered, html-validate's `a11y` preset plus `heading-level`), and the lint findings. Nothing else runs in the gate (`runChecks(..., { only })`): the heuristic checks (focus visibility, contrast estimates, order, reflow, zoom, spacing) are too noisy for a gate. Run them with the walk.

## In CI

`ci/github-actions.yml` is the one template. Fill it from the config:

```sh
node scripts/gate/ci/fill.mjs --config a11y.config.json [--skill-path tools/a11y] [--no-nvmrc] [--no-project-install] [--out .github/workflows/a11y.yml]
```

`fill.mjs` replaces the placeholders (`<PATH_TO_SKILL>`, `<LINT_COMMAND>`, `<APP_START>`, `<BASE_URL>`, `<ENV_NAMES>`, `<MOCK_BACKEND_START>`, plus `<LINT_ARGS>` and `<LINT_REPORT>`, both derived from the lint command's output file) and deletes the blocks the project does not use (`# a11y:block <name>` … `# a11y:end`, with an optional `# a11y:else` whose part is kept only when the block is deleted; names: `node-from-nvmrc`, `project-install`, `mock-backend`, `env`, `lint`, `walk`). A project with no flows gets a lint-only gate; plain HTML gets no `.nvmrc` and no `npm ci`. The kit's browser is installed with `npx --prefix <PATH_TO_SKILL> playwright install --with-deps chromium`. The lint step has no `|| true`: exit 1 (problems found) is tolerated, exit 2 or more fails the job. One blocking job on hosted Linux; no pre-commit hook. Other CI systems come later.

## Seed (legacy projects)

After the first audit, with the app running:

```sh
node scripts/gate/gate.mjs --config a11y.config.json --flows all --lint <report> --seed
```

This prints a summary (count by rule) and writes `gate.knownFailures` (default `docs/accessibility/known-failures.json`) with the current `required` findings, instead of failing. The mode shows the summary to the person before running it for real. It refuses to overwrite a file that already has entries unless you add `--force`. Then edit each entry: a real `reason` and a `ticket`. New projects start with `[]`.

## Remove stale entries

When a fix lands the gate lists the entry as stale. Delete that entry from the file in the same PR as the fix. Never add an entry to make a red build green without a reason and a ticket.

## What it does NOT check

- No screen readers (no NVDA, JAWS, VoiceOver, TalkBack), no voice control, no switch access. These are a manual pass per release (`references/manual/`).
- No paid tools.
- Not whether alt text, link text or error messages are good, nor captions, plain language or cognitive load.
- Only the flows and states in the config. Automated checks cover only part of the problem (UK GDS 2017: the best single tool found 41% of known barriers). A green gate is not proof of accessibility.

## Tests

`npm test`. The gate tests inject findings; no browser, no network. `ci/fill.test.mjs` fills the template for a React + Playwright config and a plain-HTML config and checks the YAML parses with no placeholder left.
