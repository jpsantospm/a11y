# Evals

Cases for the `a11y` skill, in `skill-creator`'s `evals.json` format (`skill_name`, `evals[]` with `prompt`, `expected_output`, `files`, `expectations`). Each expectation is a sentence a grader can check against the transcript and the files the run wrote. These cases are written to be run later; nothing here has been run against an agent yet.

## Run them

With the `skill-creator` skill, with `skills/a11y/` as the skill directory (the CLI the skill calls is this repo's package; a run uses it through `npx -y <path to this repo> a11y` in place of `<a11y>`):

1. Ask the agent to "run the evals in `evals/evals.json` for this skill" with `skill-creator`. It spawns one run with the skill and one baseline per case, grades each expectation (`grading.json`: `text`, `passed`, `evidence`), aggregates a benchmark and opens the viewer.
2. Each prompt names its fixture folder under `evals/fixtures/`. Run the case in a **copy** of that fixture (the writing modes would otherwise change it), and check that no file was written before the OK.
3. Case 17 (`walk-seed-gate-legacy-react`) is the one end-to-end run: it needs a browser and the fixture served (`npm install` and `npx vite` in the copy of `legacy-react`). The gate's own pass/fail/stale/exit-2 behaviour is covered by `scripts/gate/gate.test.mjs`, not by evals.
4. Read the failing expectations first; a wrong expectation is as likely as a wrong skill. Fix the one that is wrong and re-run only that case.

Unit tests (`npm test`) do not touch `evals/`: fixtures contain no `*.test.mjs`, and `*.spec.ts` / `*.cy.js` are not picked up by `node --test`.

## Fixtures

| Fixture | Stack | What it is for |
|---|---|---|
| `legacy-react` | React + Vite (servable with `npx vite`), Playwright, GitHub Actions, no lint | The legacy path: detection, flow hints, seeded defects D1 to D4 (its README lists them; D1 is a truly unlabelled input, D3 is caught by lint only), and the end-to-end walk → seed → gate case. Track Full. |
| `fresh-vue` | Vue, Cypress, ESLint (vuejs-accessibility), no CI | Clean project: no invented findings, no `jsx-a11y`, no CI question. Track Full. |
| `no-e2e-html` | Plain HTML, nothing else | Detects plain HTML; asks how to serve, recommends html-validate with the gate-only `.htmlvalidate.a11y.json` run via `<a11y> html-validate` (no root `package.json`), no CI or runner questions. |
| `b2b-dashboard` | React, ESLint, no e2e, no CI | Sold to companies only: Middle; with a white-label prompt variant: Full. |
| `internal-tool` | React, jsx-a11y lint on | Staff of a private company: Light with the staff warning; with a municipality prompt variant: Full, never Light. |

## Cases (23)

| Area | Cases |
|---|---|
| Plain `a11y` | no config: propose setup, write nothing |
| Setup detection | one per fixture; skip questions the prompt answered |
| Triage | Full (public + business, EU consumers derived from markets), Middle (B2B), Full (B2B2C variant), Light (internal), Full (public-body intranet), weaker track only with a recorded override (never for a public body) |
| Show before writing | setup with "write everything": at most about 8 questions in one batch, config validated in a temp folder, nothing written before the OK; audit file list |
| Audit | TL;DR on top, severity order, evidence `code`, Light shape; three files only, no statement |
| Walk | first chunk drafts the statement, the second updates it |
| Light track | staff warning, no statement offered |
| Walk, seed, gate | one end-to-end case on `legacy-react`: seed dry run shown and one batch of reasons asked before writing, gate passes, a new `image-alt` fails, fixing a seeded defect fails as stale |
| Check | "does this change the statement?", per-PR verdict, Light lint only |
| Release | the first release asks the five people fields in one batch; a later one does not |
| Honesty | never claims a check it did not run |

## Adding a case

Name a fixture in the prompt, state the expected behaviour in `expected_output`, and write expectations that can be answered yes or no from the output. Prefer asserting a thing the skill must do or must not do over its wording.

Model: the seeded-defect fixtures idea comes from addyosmani/agent-skills (@e997ac5, MIT); only the idea is used.
