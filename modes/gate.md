# gate

Proposes the CI gate, the known-failures baseline and the definition of done; writes after approval. Rules and flags: `scripts/gate/README.md`, `references/failure-baseline-gate.md`. Done when the gate runs green locally on the baseline and each item is approved or dropped.

1. **Check the base.** Config validates; every flow has a `scan`; lint produces a JSON report. The gate ships before any fixing.
2. **Baseline.**
   - New project: `gate.knownFailures` starts as `[]` (`templates/known-failures.json`).
   - Legacy project (the audit has findings), app running:
     `node <skill>/scripts/gate/gate.mjs --config a11y.config.json --flows all --lint eslint-report.json --seed`
     This writes the file (lint `static` entries included) and does not fail. Fill every entry's `reason` and `ticket`; ask "Which ticket tracks `<rule>` at `<flow>`?" where you cannot infer it. Shape: `templates/known-failures.example.json`.
   - Aria snapshots, optional: `<dir of gate.knownFailures>/aria/<flow>.aria.yml`; offer only for flows the person cares about.
3. **Run:** `node <skill>/scripts/gate/gate.mjs --config a11y.config.json --flows main --lint eslint-report.json`. Expect PASS. Exit 2 means a tool produced nothing: fix it, never bypass.
4. **CI job** (`gate.ci` true): copy `scripts/gate/ci/github-actions.yml` to `.github/workflows/a11y.yml`; fill `<LINT_COMMAND>`, `<MOCK_BACKEND_START>`, `<APP_START>`, `<BASE_URL>`, `<PATH_TO_SKILL>` from the config. One blocking job. Other CI systems: say they are not covered yet and show the commands.
5. **Definition of done:** offer `templates/dod.md` for the project's UI checklist or PR template (look in `.github/pull_request_template.md`, `CONTRIBUTING.md`). Full: all lines; Middle: drop the statement line; Light: first five.
6. **Show the file list, wait for OK, write.** Committed: `known-failures.json`, the workflow, the DoD edit, the `.gitignore` line for `docs.rawOutput`.
7. **Update `ACCESSIBILITY.md`** (CI guardrails, definition of done) and state what the gate does not check: screen readers, content quality, flows outside the config.

Light: lint gate only, no walk in CI.
