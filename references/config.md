# The config file: `a11y.config.json`

One file at the project root. It never holds secrets, only the names of environment variables. Check a file with `node <skill>/scripts/static/validate-config.mjs [path]`.

**The shape is owned elsewhere.** Fields, allowed values, defaults and what is optional by track: `schema/a11y.config.schema.json` and `schema/a11y.config.example.json`. Tracks and the setup questions: [triage.md](triage.md). This file says only, per field, how it gets filled: **detected** (setup reads it from the project and asks only if it can't), **asked** (in setup's one batch), **deferred** (a later mode asks), **derived** or **set by the kit**.

## Project

| Field | How it gets filled |
|---|---|
| `project.name` | Detected: `name` in `package.json`, else the repo folder name |
| `project.glossaryFile` | Detected: `CONTEXT.md`, `GLOSSARY.md` or `docs/glossary.md`; a path outside the project root (for example `../CONTEXT.md` in a monorepo) is fine; else the UI's screen names are used |
| `project.languages.*` | Detected: `<html lang>` and locale folders; shown in the draft config for the person to correct |

## Triage and markets

| Field | How it gets filled |
|---|---|
| `triage.audience`, `triage.operator` | Asked (skipped when already answered) |
| `triage.resold` | Asked only when business customers are the sole audience |
| `triage.track` | The track in use, the only one the modes read. Worked out from the answers (`scripts/static/triage.mjs`) |
| `triage.override` | `{by, reason, on}`: who chose a weaker track than the answers lead to, why, when. No track in it. Not allowed for a public body |
| `triage.decidedOn` | Set by the kit |
| `markets` | Asked when the track needs it (a hint: `<html lang>`, locale folders) |
| `target` | Derived from `markets`; the person may raise it, never lower it below a market's requirement |

The computed track and whether EU consumers are involved are derived, never stored: `validate-config` recomputes them from the answers and `markets`.

## Stack

| Field | How it gets filled |
|---|---|
| `stack.framework` | Detected from `package.json` dependencies and files (`detect-stack.mjs`) |
| `stack.e2e` | Detected: Playwright, Cypress or WebdriverIO and their config files |
| `stack.lint` | `tool` detected. `config` is the gate-only config setup writes (`eslint.a11y.config.mjs`, `.htmlvalidate.a11y.json`), not the project's own; `detect-stack` reports the project's own as detection output (`lint.mainConfig`), never stored. `command` is what CI runs to produce the report and must run `config` (`validate-config` warns if it doesn't mention it). A preset counts as `present` only when the config text turns it on, not when the package is merely installed; otherwise it is recommended per stack ([stacks.md](stacks.md)) |
| `stack.ci` | Detected: `.github/workflows/`, `.gitlab-ci.yml` |
| `stack.app.start` | Detected: the `dev` or `start` script; asked if neither exists. With PHP never taken from `package.json` (those scripts build assets): always asked |
| `stack.app.setup` | Optional. Commands CI runs after the installs and before the app starts (for Laravel: composer install, `.env`, key, migrate). Suggested per stack, confirmed in setup |
| `stack.app.baseUrl` | Always asked (a port in the dev-server config is only a suggestion) |
| `stack.app.errorText` | Optional. Texts only the app's error page shows. Asked by `walk` when missing; if one is visible at a scan or after a `waitFor`, the flow errors instead of scanning the error page |
| `stack.mockBackend` | Detected: a `mock` script, Mockoon or MSW files. How a data state is picked: deferred to `walk` |
| `stack.mockBackend.env` | Optional. Env vars the app must be started with to use the mock (names and non-secret values, for example `BACKEND_URL`); check the app's own `.env` does not point at the real service |
| `stack.mockBackend.ready` | Optional. URL that must answer before a walk; the walk stops early if it does not |
| `stack.mockBackend.states` | Optional. Data state name → `{ start?, env?, notes? }`, so a state can have its own start command or env. `walk` uses the entry for `flows[].data.state`; with no entry it asks instead of walking with the wrong data |
| `widths` | Not asked |

## Flows

| Field | How it gets filled |
|---|---|
| `flows[].id`, `story`, `priority` | Drafted from routes and E2E test titles; the person confirms the list in one question |
| `flows[].steps` | Drafted from E2E tests and routes, with at least one `scan`; refined at `walk` |
| `steps[]` locators | Names (`name`, `label`, `text`) come from the page itself, never guessed; otherwise the step gets `todo: "<what to check>"` and `walk` asks before running. `exact: true` on role/label/text for short names that a longer one contains |
| `flows[].after` | A setup flow (for example sign-in) run once per width, its login reused. Set when a flow needs a signed-in account |
| `flows[].widths`, `steps[].widths` | Limit where a flow or step runs (a mobile-only menu); set during drafting |
| `flows[].data.state` / `setup` | Left out of the setup draft; set by `walk`, asked per flow. Route params the agent cannot know stay a placeholder for `walk` to fill |
| env var names (`valueEnv`) | Asked in setup when the flows need a login; otherwise deferred to `walk`. Names only, never values |
| `flows[].walkedOn` | Set by the kit after a walk |

## People, documents, gate

| Field | How it gets filled |
|---|---|
| `people.a11yDecider`, `people.accountOwner`, `people.contact`, `people.replyTime`, `people.reviewInterval` | Optional in setup; asked by `release` the first time it runs |
| `people.atTesters[]` | Deferred to `release` |
| `docs.accessibilityMd`, `docs.dir` | Detected: an existing `ACCESSIBILITY.md`, `docs/` |
| `docs.statement` | Deferred to `walk` (Full, or Middle when a contract or tender asks): where the page is, if one exists |
| `docs.rawOutput` | Not asked |
| `gate.knownFailures` | Not asked |
| `gate.ci` | Deferred to `gate`: "Add CI now?" |
| `gate.lightOnPhp` | Optional. Asked on Light + PHP, where there is no lint gate: `walk` (gate on the main flows), `pest` (`assertNoAccessibilityIssues()`) or `none` |

Detection output that is not config: `detect-stack` also returns `htmlDir` (where the `.html` files are, for plain HTML) and `lint.mainConfig`.
