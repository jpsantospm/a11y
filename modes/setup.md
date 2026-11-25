# setup

Run once per project. Done when the kit's dependencies are installed, `a11y.config.json` validates, `ACCESSIBILITY.md` exists, and lint is set up or its absence is stated.

1. **Install the kit's dependencies.** If `<skill>/node_modules` is missing, run `npm ci --prefix <skill>`; if you cannot, tell the person to run it. The scripts need them.
2. **Detect.** Run `node <skill>/scripts/static/detect-stack.mjs <project-dir>`. It returns `stack` and an `unknown` list. Also detect `project.name`, `project.glossaryFile`, `docs.accessibilityMd` and, if the project states a size rule, `pr.*`, as listed in `references/config.md`.
3. **Triage.** If the person already answered these in their first message, use those answers and do not ask again. Otherwise ask, one at a time, in plain words (`references/triage.md`):
   - "Who uses this: the public, other businesses, or only your own staff?"
   - "Is the operator a public body (government, municipality, school)?"
   - "Do consumers in the EU use it?"
   - Only if business customers are the sole audience: "Do they resell it or put their own brand on it for consumers?"

   Run `node <skill>/scripts/static/triage.mjs --audience <public,business,staff> --operator <private|public-body> --eu-consumers <yes|no> [--resold yes]` (it prints JSON: `track`, `reasons`). Show the track and its reasons in two lines. The person may pick a stronger track, never a weaker one. On Light, show the warning in `references/triage.md`.
4. **Ask only for the rest** (never what step 1 found):
   - "Which countries or regions is it offered in?" → `markets`; derive `target` (`references/law/eu.md`).
   - "How do you start the app locally?" and "What address does it run on?" (`baseUrl` is always asked.)
   - "Is there a mock backend, and how do you pick the data?"
   - "Which language should the kit write in by default?" and, only if it differs, "Should the statement and proposals be in another language?" (set `project.languages.default`, `.audit`, `.proposal`, `.statement`, `.github`)
   - "Who decides accessibility questions?"; "Who owns the account and contact for the statement?" (Full); "Who can test with a screen reader, and on what?" (not Light).
   - "What are the three to five things people most need to do?" → draft `flows` (hints: routes, E2E test titles) with `steps` and at least one `scan` each; set `priority`; per flow ask "What state must the account be in?" and "Which environment variables hold the test login?" (names only, never values).
   - Full only: "Which page is the statement on?"
   - If CI is found: "Run the gate in CI?"
5. **Draft the config** from `schema/a11y.config.example.json` and `references/config.md`. Run `node <skill>/scripts/static/validate-config.mjs a11y.config.json`; fix until clean.
6. **Lint.** If `eslint-plugin-vuejs-accessibility` (or another a11y lint plugin for the stack) is already in `package.json`, keep it and say so; propose nothing in its place. React/JSX: propose `scripts/static/lint/eslint.jsx-a11y.config.mjs` merged into the project's ESLint config, design-system wrappers mapped under `settings['jsx-a11y'].components` (`scripts/static/lint/README.md`), plus the devDependency `eslint-plugin-jsx-a11y`. Other stacks: say no static check exists yet and the walk carries more (`references/static-checks.md`). Light: lint is the main output, offer it first.
7. **Show the file list, wait for OK**, then write:
   - committed: `a11y.config.json`; `ACCESSIBILITY.md` from `templates/ACCESSIBILITY.md` (track decides sections; search for `{{` before finishing); the lint config change and devDependency; the `.gitignore` line for `docs.rawOutput` (default `.a11y/`);
   - git-ignored: `docs.rawOutput` itself.
8. **CI job**, only if the person wants it now: fill `scripts/gate/ci/github-actions.yml` (Light: `github-actions.light.yml`). `<LINT_COMMAND>` = the project's lint-to-JSON command, for ESLint `eslint -f json -o eslint-report.json .`; `<ENV_NAMES>` = every `auth` and `valueEnv` name in the flows; `<PATH_TO_SKILL>`, `<APP_START>`, `<BASE_URL>` and the rest from `stack`. Otherwise leave it to `gate`. Same list-and-OK rule.
9. **Next step.** Propose `audit` (Light: `gate`, which runs with `--lint-only`).

Light: ask only stack, lint, people; skip legal and statement questions; `markets`, `flows` and `stack.app` are optional. Middle: `markets` optional, no statement page and no statement questions.
