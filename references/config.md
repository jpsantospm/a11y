# The config file: `a11y.config.json`

One file at the project root. Setup fills it in: it **detects** what it can from your files and **asks** only for the rest. It never holds secrets, only the names of environment variables. Check a file with `node scripts/static/validate-config.mjs [path]`. The shape is in `schema/a11y.config.schema.json`; a full example is `schema/a11y.config.example.json`.

"Detected" means setup reads it and only asks if it can't find it.

## Project

| Field | What it is | Detected or asked | Default |
|---|---|---|---|
| `version` | Config format version | Set by the kit | `1` |
| `project.name` | Project name, used in outputs | Detected: `name` in `package.json`, else the repo folder name | none |
| `project.glossaryFile` | File with the project's own words, so outputs use them | Detected: `CONTEXT.md`, `GLOSSARY.md` or `docs/glossary.md` if present. Otherwise the UI's screen names are used | empty |
| `project.languages.default` | Language for everything not listed below | Asked: "Which language should the kit write in by default?" | `en` |
| `project.languages.audit` / `proposal` / `statement` / `github` | Language of the audit, the change proposals, the public statement, and GitHub text | Asked only if different from the default: "Should the accessibility statement and proposals be in another language?" | the default language |

## Triage and markets

| Field | What it is | Detected or asked | Default |
|---|---|---|---|
| `triage.audience` | Who uses it: `public`, `business`, `staff` | Asked: "Who uses this product: the public, other businesses, or only your own staff?" | none |
| `triage.operator` | `private` company or `public-body` | Asked: "Is the operator a public body (government, municipality, school)?" | `private` |
| `triage.euConsumers` | Whether consumers in the EU use it | Asked: "Do consumers in the EU use it?" | none |
| `triage.resold` | Optional. Whether business customers resell or white-label it to consumers (B2B2C); `true` makes it Full | Asked only when business customers are the sole audience: "Do they resell it or put their own brand on it for consumers?" | none |
| `triage.track` | `full`, `middle` or `light` (see `docs/decisions.md`) | Worked out from the answers above; the strongest track that applies wins | none |
| `triage.decidedOn` | Date the triage was made; asked again after 12 months | Set by the kit | today |
| `markets` | Optional on Light and Middle. Where it is offered: `EU` and country codes such as `PT` | Asked: "Which countries or regions is it offered in?" (a hint: `<html lang>` and locale folders) | none |
| `target.wcag`, `target.level` | The standard to meet. Derived from `markets`; you may raise it, never lower it below what a market needs (EU today: WCAG 2.1 AA, EN 301 549 v3.2.1) | Derived; asked only if you want higher | `2.2` / `AA` |

## Stack

| Field | What it is | Detected or asked | Default |
|---|---|---|---|
| `stack.framework` | `react`, `vue`, `angular`, `svelte`, `html`, `other` | Detected: `react`, `vue`, `@angular/core`, `svelte` in `package.json` dependencies | `other` |
| `stack.e2e.runner` / `config` | End-to-end test tool and its config file | Detected: `@playwright/test` and `playwright.config.*`; `cypress` and `cypress.config.*`; `webdriverio` and `wdio.conf.*` | `none` |
| `stack.lint.tool` / `config` | Linter and its config file | Detected: `eslint.config.*` or `.eslintrc*`, and `eslint` in `package.json` | none |
| `stack.ci` | `github-actions`, `gitlab`, `other`, `none` | Detected: `.github/workflows/`, `.gitlab-ci.yml` | `none` |
| `stack.app.start` | Command that starts the app | Detected: the `dev` or `start` script in `package.json`. Asked if neither exists: "How do you start the app locally?" | none |
| `stack.app.baseUrl` | Where the started app answers | Always asked: "What address does it run on?" (a port in the dev server config is only offered as a suggestion) | none |
| `stack.mockBackend.start` / `notes` | Command that starts fake data, and how a data state is picked | Detected: a `mock` script, Mockoon or MSW files. Asked: "Is there a mock backend, and how do you pick the data?" | not set |
| `widths` | Screen widths in pixels the walk checks | Not asked | `[320, 390, 1280]` (320 tests reflow, WCAG 1.4.10) |

## Flows

A flow is one thing a person does, in the project's own words. List the main ones first; the rest go in the backlog.

| Field | What it is | Detected or asked | Default |
|---|---|---|---|
| `flows[].id` | Short lowercase name with dashes, unique | Made from the story | none |
| `flows[].story` | One sentence: who does what | Asked: "What are the three to five things people most need to do?" (hint: route names and E2E test titles) | none |
| `flows[].priority` | `main` or `backlog` | Asked: "Which of these must work first?" | none (required) |
| `flows[].data.state` / `setup` | The account state needed and how to get it (a mock state, a seed) | Asked, per flow: "What state must the account be in for this?" | not set |
| `flows[].auth.userEnv` / `passwordEnv` | Names of the environment variables holding a test login | Asked: "Which environment variables hold the test login?" Never the values | not set |
| `flows[].steps` | The actions, in order (below) | Drafted from E2E tests and routes, then confirmed | none |
| `flows[].walkedOn` | Date of the last walk | Set by the kit after a walk | `null` |

### Steps

Each step is an object with one action:

| Action | Shape |
|---|---|
| `goto` | `{ "goto": "/path" }` |
| `click` | `{ "click": <locator> }` |
| `fill` | `{ "fill": <locator>, "value": "text" }` or `{ "fill": <locator>, "valueEnv": "ENV_NAME" }` (exactly one of the two) |
| `press` | `{ "press": "Escape" }` |
| `waitFor` | `{ "waitFor": <locator> }` |
| `scan` | `{ "scan": "checkpoint name" }`, plus `"dialog": true` to also check the dialog keyboard behaviour (focus goes in, Esc closes, focus returns) |

A scan runs every check on the page as it is at that step. Every flow needs at least one.

A locator is one of: `{ "role", "name", "level" }`, `{ "label" }`, `{ "text" }`, `{ "testId" }`, or, as a last resort, `{ "css" }`. Each takes an optional `nth` (0-based). A locator that matches several elements without `nth` fails the walk.

On Light, `flows` and `stack.app` are optional too (no walk).

## People, documents, gate

| Field | What it is | Detected or asked | Default |
|---|---|---|---|
| `people.a11yDecider` | Who decides accessibility questions | Asked: "Who decides accessibility questions?" | empty |
| `people.accountOwner` | Who owns the service provider account and the statement | Asked: "Who owns the account and contact for the statement?" | empty |
| `people.atTesters[]` | Who tests with a screen reader: `name`, `platform`, `reader` | Asked: "Who can test with a screen reader, and on what?" | empty |
| `docs.accessibilityMd` | The contributors' file | Detected: an existing `ACCESSIBILITY.md` | `ACCESSIBILITY.md` |
| `docs.dir` | Folder for the audit and plan | Detected: an existing `docs/` | `docs/accessibility` |
| `docs.statement` | Where the public statement page lives in the product | Asked, Full track only: "Which page is the statement on?" | empty |
| `docs.rawOutput` | Raw walk output; git-ignored | Not asked | `.a11y/` |
| `gate.knownFailures` | File listing failures accepted for now | Not asked | `docs/accessibility/known-failures.json` |
| `gate.ci` | Whether the gate runs in CI | Asked if CI is found: "Run the gate in CI?" | `true` |
| `pr.maxLines` / `pr.maxFiles` | Optional. Pull request size limits the check mode reports against | Detected: a size rule in `CONTRIBUTING.md` or the PR template. Left out if there is none | none (no default) |
