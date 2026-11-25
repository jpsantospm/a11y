# a11y

An agent skill that helps a team make a web project accessible and keep it that way: from the first setup questions to the CI gate and the manual screen-reader pass before a release.

> Status: v0.1: usable, not yet tested on a real project.

Running the tests: `npm install && npm test`

## What it does

One skill, `a11y`. Run it with no argument and it reports where the project stands and suggests the next step. Or call a mode directly:

| Mode | What it does |
|---|---|
| `setup` | Run once: a few questions to pick the right track, detect the stack, write `a11y.config.json`, set up lint |
| `audit` | Full audit: static checks, a plan for walking the main flows, a short summary up top |
| `walk <chunk>` | Walks one or more user flows in a real browser (Playwright + axe and more) |
| `gate` | Proposes the CI job, the baseline of known failures and the definition of done |
| `check` | Per UI card or PR: lint, the flows it touches, the definition of done |
| `release` | Manual assistive-tech checklist, and an update to the accessibility statement's date |

Before writing anything into your project, the skill lists the files it will write and waits for your OK.

## Install

Copy this folder into your project's skills folder (for example `.claude/skills/a11y/` or `.agents/skills/a11y/`), or:

```sh
npx skills add jpsantos7/a11y
```

## Layout

| Path | Holds |
|---|---|
| `SKILL.md` | The entry point the agent reads |
| `modes/` | One file per mode, loaded only when that mode runs |
| `schema/` | The JSON Schema of `a11y.config.json`, a full example and a Light-track example |
| `docs/decisions.md` | The design decisions the kit is built on |
| `references/` | Plain-language references: practical answer first, official sources and a "last checked" date underneath |
| `references/law/` | The EU core, plus one file per country |
| `references/manual/` | Setting up screen readers and voice control on each platform |
| `templates/` | Files the skill fills in for a project (`ACCESSIBILITY.md`, audit, plan, statement, proposal) |
| `scripts/static/` | Stack detection, triage, config validation, lint config |
| `scripts/walk/` | The browser walk |
| `scripts/gate/` | The CI gate and the known-failures ratchet |
| `evals/` | Tests of the skill itself, run against small sample projects |

## Licence

MIT. See [LICENSE](LICENSE). Anything borrowed from other projects is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
