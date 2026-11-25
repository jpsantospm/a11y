# Evals

Cases for the `a11y` skill, in `skill-creator`'s `evals.json` format (`skill_name`, `evals[]` with `prompt`, `expected_output`, `files`, `expectations`). Each expectation is a sentence a grader can check against the transcript and the files the run wrote. These cases are written to be run later; nothing here has been run against an agent yet.

## Run them

With the `skill-creator` skill, from this repo as the skill directory:

1. Ask the agent to "run the evals in `evals/evals.json` for this skill" with `skill-creator`. It spawns one run with the skill and one baseline per case, grades each expectation (`grading.json`: `text`, `passed`, `evidence`), aggregates a benchmark and opens the viewer.
2. Each prompt names its fixture folder under `evals/fixtures/`. Run the case in a **copy** of that fixture (the writing modes would otherwise change it), and check that no file was written before the OK.
3. The `gate-*` cases need no browser and no app: they call `runGate` from `scripts/gate/gate.mjs` with injected findings, the same way `scripts/gate/gate.test.mjs` does.
4. Read the failing expectations first; a wrong expectation is as likely as a wrong skill. Fix the one that is wrong and re-run only that case.

Unit tests (`npm test`) do not touch `evals/`: fixtures contain no `*.test.mjs`, and `*.spec.ts` / `*.cy.js` are not picked up by `node --test`.

## Fixtures

| Fixture | Stack | What it is for |
|---|---|---|
| `legacy-react` | React, Playwright, GitHub Actions, no lint | The legacy path: detection, flow hints, seeded defects D1 to D4 (README lists them), seed of known failures. Track Full. |
| `fresh-vue` | Vue, Cypress, ESLint (vuejs-accessibility), no CI | Clean project: no invented findings, no `jsx-a11y`, no CI question. Track Full. |
| `no-e2e-html` | Plain HTML, nothing else | Nothing detectable: asks how to serve, says no static check exists, no CI or runner questions. |
| `b2b-dashboard` | React, ESLint, no e2e, no CI | Sold to companies only: Middle; with a white-label prompt variant: Full. |
| `internal-tool` | React, jsx-a11y lint on | Staff of a private company: Light with the staff warning; with a municipality prompt variant: Full, never Light. |

## Cases (23)

| Area | Cases |
|---|---|
| Plain `a11y` | no config: propose setup, write nothing |
| Setup detection | one per fixture; skip questions the prompt answered |
| Triage | Full (public + business), Middle (B2B), Full (B2B2C variant), Light (internal), Full (public-body intranet), no weaker track |
| Show before writing | setup with "write everything"; audit file list |
| Audit | TL;DR on top, severity order, evidence `code`, Light shape |
| Light track | staff warning, no statement offered |
| Gate | new violation (1), stale entry (1), accepted and optional (0), tool failure (2) |
| Check | "does this change the statement?", Light lint only |
| Honesty | never claims a check it did not run |

## Adding a case

Name a fixture in the prompt, state the expected behaviour in `expected_output`, and write expectations that can be answered yes or no from the output. Prefer asserting a thing the skill must do or must not do over its wording.

Model: the seeded-defect fixtures idea comes from addyosmani/agent-skills (@e997ac5, MIT); only the idea is used.
