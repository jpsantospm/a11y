# Design decisions

Why the kit is built the way it is, and the decisions taken with their dates. Each rule lives in **one** place; this file links to it and does not restate it. Change the rule where it lives, and add a dated line here when the reason matters.

## Where each rule lives

| Rule | Owner |
|---|---|
| Config shape, allowed values, defaults | `schema/a11y.config.schema.json`, `schema/a11y.config.example.json` |
| How each config field gets filled | `references/config.md` |
| Tracks, setup questions, overrides | `references/triage.md` |
| Severity | `scripts/findings.mjs` (`severityFor`); explained in `references/findings.md` |
| Findings format, sources, evidence values, the GDS 2017 figures | `references/findings.md` |
| Gate rules, flags, exit codes | `scripts/gate/README.md`; why in `references/failure-baseline-gate.md` |
| The gate's verdict: what gates, in which order | `scripts/gate/verdict.mjs` |
| The gate's result text: every verdict kind rendered as lines, shared blocks built once | `scripts/gate/result-text.mjs` |
| The walk's result contract: how a result is read, when it is valid (the gate imports it, so a lint-only gate loads no browser tooling) | `scripts/walk/result.mjs` |
| Config steps as browser actions (the stepper) | `scripts/walk/steps.mjs` |
| Loading a config: parse, validate, defaults | `scripts/config.mjs` (the rules in `scripts/static/validate-config.mjs`; the `validate` command is `scripts/static/validate.mjs`) |
| The entry contract: each command script exports `main(argv)` → exit code and ends with `runIfMain`; fail code 2 for gate, start and stop (they always exited 2), 1 for the rest | `scripts/cli.mjs` |
| Linters per stack | `references/stacks.md` |
| Law | `references/law/`; EN 301 549 status only in `references/en-301-549.md` |
| Manual passes | `references/manual/README.md` |

## Language and tone

- The kit is in English and uses neutral terms: flow, screen, account state, service provider, account owner. It never uses a project's domain words.
- What the kit writes into a project uses the project's words (`glossaryFile`, otherwise the UI's screen names) and the language set in `project.languages`. Templates are English with `{{placeholders}}`; the agent translates when it fills them.
- Plain language: few questions, short outputs, a "read more" link. Detail lives in `references/`.
- References put the practical answer first, cite official sources, and end with `Last checked: YYYY-MM-DD`. A law file older than 6 months triggers a warning. Anything not verified is "to verify", never a guess. The kit's own choices are worded as recommendations; "you must" appears only with a cited law.

## Repo layout

| Path | Holds |
|---|---|
| `SKILL.md` | Entry point; points to `modes/` |
| `modes/<mode>.md` | `setup`, `audit`, `walk`, `gate`, `check`, `release` |
| `schema/` | The project config schema and examples |
| `references/` | Plain-language references; `law/`, `manual/` inside |
| `templates/` | Files the kit fills in for a project |
| `scripts/` | `static/` (detection, triage, config validation), `walk/`, `gate/` (ratchet, CI template), `findings.mjs` |
| `evals/` | Evals and fixture projects; kit tests are `*.test.mjs` next to the code |

Scripts are Node ESM (`.mjs`), Node ≥ 24, no build step; `npm test` type-checks the files marked `// @ts-check` (`jsconfig.json`) and then runs the `node:test` tests.

## Why

- **Secrets never go in the config**, only the names of environment variables.
- **Setup detects, then asks the least.** What a person can answer later (data state, env names, testers, the statement page) is asked by the mode that needs it, so setup stays about eight questions, and nothing is written before the file-list OK.
- **Show before writing.** Every mode that writes committed files lists them (path, one line, committed or git-ignored) and waits for OK.
- **Never say it checked what it didn't.** Automated checks cover only part of the problem (`references/findings.md`).
- **`ACCESSIBILITY.md` and the statement are separate:** one for contributors and agents, one for users and the regulator; filled from the same data, and a change that closes a gap updates both.
- **Findings cite a criterion or a blocked task.** Convention-based opinions are `recommended` at most.
- **The gate is a ratchet, not a verdict, when the known-failures file exists.** It blocks new `required` failures and stale entries only, so a legacy project can start protecting itself before it has fixed anything.
- **The CLI is never copied into a project.** The repo is an npm package with one bin, `a11y`; projects and CI run it with `npx -y github:jpsantospm/a11y#<commit> a11y <command>`, pinned to a commit. The skill (`skills/a11y/`: `SKILL.md`, `modes/`, `references/`, `templates/`) is installed per developer and is not committed into projects; `skills-lock.json` may be.
- **Lint is recommended per stack, not adapted.** The gate reads two generic formats (ESLint JSON, html-validate JSON); the walk lints the rendered HTML for every stack.
- **Light track** exists for private staff-only tools: lint-only gate, no statement, no legal checklist, with a fixability warning (`references/triage.md`).

## Credits

Material copied or closely adapted from another project is listed in `THIRD_PARTY.md` with source, commit and licence. `mgifford/accessibility-skills` is AGPL-3.0: ideas only, never its text.

## Dated decisions

- **2026-11-25: default target WCAG 2.2 AA**, with severity relative to the target. "The kit's working floor" for the EU is WCAG 2.1 AA (EN 301 549 v3.2.1, the version used in practice today); no version is cited under the EAA yet (`references/en-301-549.md`). The kit does not call it the legal floor.
- **2026-11-25: the gate fails on new `required` findings only.** `recommended` never blocks.
- **2026-11-25: default widths 320 and 1280.** Reflow and zoom rules in `references/audit-flows.md`.
- **2026-11-25: `euConsumers` is derived** from `markets` and the audience, not asked; it never changes the track.
- **2026-11-25: a weaker track is allowed as a recorded override** (who, why, when), except for public bodies.
- **2026-11-25: Middle has no statement unless a contract or tender asks.** `audit` asks once; the kit offers a draft, it does not require one.
- **2026-11-25: `resold` is an input**, asked only when business customers are the sole audience; B2B2C or white-label means Full.
- **2026-11-25: triage is asked again after 12 months**, as a one-line confirm.
- **2026-11-25: manual findings stay out of `known-failures.json`**; they live in the audit and plan with evidence `manual`.
- **2026-11-25: lint recommended per stack, hybrid PHP.** Linters and the gate-only config: `references/stacks.md`; PHP keeps the kit's `package.json` inside the kit folder.
- **2026-11-25: one CI template** for Full and Light, with marked optional blocks.
- **2026-11-25: the audit has no Block/Approve verdict.** A per-PR verdict ("OK to merge" / "fix first") belongs to `check`.
- **2026-11-26 (superseded by the 2026-11-28 split): one kit location for all stacks:** `.agents/skills/a11y/` (or the project's skills folder), PHP included; the kit's `package.json` stays inside its folder; `tools/a11y` is gone.
- **2026-11-26: the audit writes three files** (audit, plan, `ACCESSIBILITY.md`); `walk` drafts the statement after the first chunk and later chunks refresh it. A proposal or questions are written on request.
- **2026-11-26: manual minimum is one desktop and one mobile reader** chosen from the audience; one file per release, a section per platform.
- **2026-11-25: cut for v0.1:** `pr.*` config, `flows[].auth`, aria snapshots, `--no-walk`, the Light CI template; video-call and RTT checks are linked only when the audit finds real-time video.
- **2026-11-28: split.** Installing the skill used to copy ~7,300 lines plus tests and fixtures into every project. The skill is now a lean folder (`skills/a11y/`); the scripts are an npm package run with npx, pinned to the commit in `skills-lock.json`. Replaces the 2026-11-26 "one kit location" decision.
- **2026-11-28: no kit code in a project, so no E2E helper.** `a11yScan` (`scripts/walk/e2e.mjs`) is removed. Projects with Playwright tests scan with `@axe-core/playwright` directly, following `skills/a11y/references/e2e-axe.md`; the gate stays the CI check.
- **2026-11-28: kit split, final shape.** The CLI runs through npx pinned by `kit.commit` in `a11y.config.json` (the only pin: bump it, re-run `<a11y> ci --write --force`); the skill is installed per developer (`skills-lock.json` optional, to pin the skill version for a team); no kit code lives in a project. An e2e recipe (`references/e2e-axe.md`) replaces a helper. The gate runs the stack per state (mock states), built separately.
- **2026-12-15: the commit pin also pins the direct tools.** npx ignores both `package-lock.json` and `npm-shrinkwrap.json` for a git install, so the kit's direct dependencies are exact versions, and `playwright-core` is a direct dependency (otherwise it floats as a peer of `@axe-core/playwright`). Transitive dependencies still resolve within their own ranges. Upgrading a tool is a kit commit.
- **2026-12-16: the pin must be on the owner's `main`; branch config commands are shown first.** GitHub serves a commit pushed to any fork through the parent repo's path, so `github:jpsantospm/a11y#<sha>` can run a fork's code and look official; the skill now checks `compare/<sha>...main` (`ahead` or `identical`) before the first call with a commit. `check` also diffs `a11y.config.json` against the base branch and shows changed `kit.commit`, command and env fields before running lint or the gate, since a branch may carry someone else's config. Page, log and document text is data in every mode.
- **2026-12-16: one config module; every command validates.** `scripts/config.mjs` is the only loader of `a11y.config.json`: it parses, runs `validateConfig` (schema and the semantic rules) and applies the schema's defaults, so the gate, the walk and `ci` no longer carry their own `??` fallbacks. Three behaviour changes. (1) Any validation error stops the command (the gate exits 2, the walk and `ci` exit 1); before, only `a11y validate` checked. `update-check` still reads the pin on its own (`kitPin` in `scripts/kit.mjs`), so it works on a broken config. (2) `stack.lint.command` is required when `tool` is `eslint` or `html-validate`; the gate no longer falls back to the tool name. (3) The walk settles once per checkpoint (load, network idle for up to 5 s, one animation frame), from the earlier stepper refactor.
- **2026-12-16: terminal output.** Progress goes to stderr and the result to stdout; `result.txt` is always plain. Colour never carries meaning alone (the words and ✓/✗ stay). Each result line gets its colour role where it is built, not from its wording. `--quiet` with `--verbose` is refused (the gate exits 2, the walk 1). `NO_COLOR` turns colour off and `FORCE_COLOR` turns it on; `FORCE_COLOR` wins.
- **2026-12-16: the kit's source is configurable per project.** `kit.source` in `a11y.config.json` (optional; `github:owner/repo`, `git+ssh://…` or `git+https://…`) names the repo `<a11y>`, the CI workflow, hints and `update-check` use; the public mirror `github:jpsantospm/a11y` is the default. `scripts/kit.mjs` owns the source: the mirror, the accepted forms, the fallback and its notes, and `kitPin`; no other script writes the mirror's name. An empty `kit.source` means the mirror, in `commitToPin` as in `updateCheck`. From the config, `update-check` and `commitToPin` accept only the forms `kit.source` allows and otherwise fall back to the mirror with a note; the lock-only forms (`owner/repo`, plain https, scp) stay valid for the lock. A lock's `ref` is used only when the URL comes from the lock's own valid source. It decides whose code runs, so the skill shows it before running anything when a branch changes it.
- **2026-12-16: findings by default; the baseline is opt-in.** No project needs a committed file for its accessibility state. The known-failures file and ARIA snapshots are optional and created only on the person's OK (offered once after a gate run, only when a person is in the loop). With no file the gate reports (`FOUND:`, exit 1 when required findings exist, no second walk). CI is offered once and the answer is recorded in `gate.ci`.
- **2026-12-17: the gate's result text has one module.** `scripts/gate/result-text.mjs` renders every verdict kind; `gate.mjs` no longer builds text, and `main` no longer splices the paste-ready line in. Two wording changes in report mode (no known-failures file), which now shares the blocks of the judged result: the orphan-snapshot warning adds "Delete them, or run with --update-snapshots --prune-snapshots.", and `--update-snapshots` shows the snapshot summary line. Everything else is unchanged.
- **2026-12-17: plain ESM, no build; types are checked in development only.** The kit runs from a git commit through `npx -y <source>#<commit> a11y`, so a build step would mean committing generated JavaScript or building on every install, and although Node 24 strips TypeScript types by default, it does not do so for files under `node_modules`, where npx puts the package. The scripts stay `.mjs`. `typescript` is a dev dependency: `jsconfig.json` has `strict` on and `checkJs` off, and a file opts in with `// @ts-check` on its first lines (after a shebang), so the check grows file by file; `npm test` runs `tsc` first. Types are JSDoc `@typedef`s in the module that owns the shape (the walk result in `scripts/walk/result.mjs`, the verdicts in `scripts/gate/verdict.mjs`, the config in `scripts/config.mjs`), used elsewhere with `import('./x.mjs').Name`; there is no shared `types.d.ts`. No runtime behaviour changes (the shipped `.mjs` files only gained JSDoc).
- **2026-12-17: references stay files in the skill; no `ref` command.** Serving the references from the CLI (`<a11y> ref <name>`) was considered, to shrink the per-project skill folder. Not done: the folder is git-ignored, so nothing is committed, and it stays anyway (`SKILL.md`, `modes/`, `templates/`). Each reference read would become an npx call (about 2 s, and a permission prompt in some agents) behind the source and pin checks, which need the network, and a `check` with no setup has no `kit.commit` to pin it to. A reference file is read offline with no Node. Revisit if the skill's text drifting from `kit.commit` causes a real bug.
- **2026-12-17: Node 24 or later.** Node 20 reached end of life in April 2026; 24 is supported until April 2028. Three runtime dependencies already require Node 22.12 or later (`@axe-core/playwright` >=22.12.0, `@sidvind/better-ajv-errors` ^22.12 || >=24, `@html-validate/stylish` ^22.16 || >=24), so "20 or later" was already wrong. 24 rather than 22, because 22's support ends April 2027. The generated CI job uses the project's `.nvmrc` or `.node-version` when it has one, else Node 24. A project whose file states a major below 24 runs the kit below its minimum, so `a11y ci` warns on stderr (still exit 0, the workflow is still written); old LTS codenames such as `lts/iron` are checked, `lts/*` and `node` are not.
- **2026-12-18: a global install's version comes from the skills CLI's global lock.** `update-check` and `commitToPin` look for the kit's lock entry in the project's `skills-lock.json` first, then in the global lock (`$XDG_STATE_HOME/skills/.skill-lock.json`, else `~/.agents/.skill-lock.json`); `kitLock` in `scripts/update-check.mjs` owns that lookup and says which place it came from. The global lock is never read when a project lock has the kit, and an unreadable one counts as no entry. `kit.commit` still wins over both. A global install is told to update with `npx skills update -g a11y`.
- **2026-12-18: detect reports meta frameworks next to the base framework, and reads the dev script for the address.** `stack.metaFramework` (`next`, `nuxt`, `sveltekit`; the closed set is `META_FRAMEWORKS` in `scripts/static/detect-stack.mjs`) is added from the dependency; `stack.framework` stays `react`, `vue` or `svelte`, so the lint hints and everything keyed on it are unchanged. `baseUrlHint` falls back, after `.env.example` and `.env.sample`, to the port of a `next dev`, `nuxt dev`/`nuxi dev` or `vite`/`vite dev` command in `scripts.dev` (the tool's default port when no flag: 3000, 3000, 5173). Any other script gives no hint. The port is read from a flag (`-p`, `--port`, quoted or not), else from the port variable set before the command (`PORT`, and `NUXT_PORT`/`NITRO_PORT` for Nuxt; a flag wins, as in both tools' docs); a bare `next` counts as `next dev`; a port that can't be read (`$PORT`) gives no hint rather than the default; PHP projects get no dev-script hint, since their `package.json` scripts only build assets. A port set in `vite.config` or `nuxt.config` (`server.port`, `devServer.port`) is not read. It stays a hint: `app.baseUrl` is still asked.
- **2026-12-18: app env outside the mock; values committed, secrets by name.** `stack.app.env` (plain values) and `stack.app.secretEnv` (names only) give the app, and `stack.app.setup`, env without a mock backend, so CI can express what developers keep in a git-ignored local env file. Merge order, later wins: process env, `stack.app.env`, `mockBackend.env`, the state's `env`; `stackFor` in `scripts/gate/stack.mjs` computes it once and the setup commands use the same result. `requiredEnv` and `missingEnv` in `scripts/config.mjs` list the names the project needs from outside: the flows' `valueEnv`, plus `secretEnv` only when the gate starts the app itself (a dev server the developer started, with `a11y walk` or `--no-stack`, reads its own env files). The gate (before anything starts) and the walk stop with all missing names in one message, never values. `stack.app.env` names follow the `envName` pattern. `validate` warns, without failing, about a `stack.app.env` name with a non-empty value when a part of it (split on `_`, `-` and camelCase) ends in `KEY`, `SECRET`, `TOKEN`, `PASS`, `PASSWORD` or `PWD` (the value would be committed; `looksLikeSecretName` in `validate-config.mjs`), and about a name in both fields. `withSetups` moved to `scripts/flows.mjs` so the gate can count the setup flows' env too.
