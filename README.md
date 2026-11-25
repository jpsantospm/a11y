# a11y

An agent skill that helps a team make a web project accessible and keep it that way: from the first setup questions to the CI gate and the manual screen-reader pass before a release.

> Status: v0.1: usable, not yet tested on a real project.

Running the tests: `npm install && npm test`

## What it does

One skill, `a11y`. Run it with no argument and it reports where the project stands and suggests the next step. Or call a mode directly:

| Mode | What it does |
|---|---|
| `setup` | Run once: about eight questions to pick the right track, detect the stack, write `a11y.config.json`, recommend and set up the stack's lint |
| `audit` | Full audit: static checks, a plan for walking the main flows, a short summary up top, a draft accessibility statement (Full track) |
| `walk <chunk>` | Walks one or more user flows in a real browser (Playwright + axe and more) |
| `gate` | Proposes the CI job, the baseline of known failures and the definition of done |
| `check` | Per UI card or PR: lint on changed files, the gate on the flows it touches, the definition of done, and a verdict (OK to merge / fix first) |
| `release` | Manual assistive-tech checklist, and a review of the accessibility statement |

Before writing anything into your project, the skill lists the files it will write and waits for your OK.

## Install

Copy this folder into your project and **commit it**, so CI can run it: `.agents/skills/a11y/`, `.claude/skills/a11y/` or your project's skills folder. Or:

```sh
npx skills add jpsantos7/a11y
```

Setup then installs the kit's packages (`npm ci --prefix <folder>`) and its browser (`npx --prefix <folder> playwright install chromium`), and adds the folder to your lint and test ignore lists. There is no partial copy in v0.1.

**PHP projects:** put this whole folder in `tools/a11y/`. It carries its own `package.json` (and lockfile), so the project root stays PHP-only: no `package.json` there. Run everything from the project root with `tools/a11y/` as `<skill>` (`npm ci --prefix tools/a11y`).

## Layout

| Path | Holds |
|---|---|
| `SKILL.md` | The entry point the agent reads |
| `modes/` | One file per mode, loaded only when that mode runs |
| `schema/` | The JSON Schema of `a11y.config.json`, a full example and a Light-track example |
| `docs/decisions.md` | Why the kit is built this way, where each rule lives, dated decisions |
| `references/` | Plain-language references: practical answer first, official sources and a "last checked" date underneath |
| `references/stacks.md` | Recommended a11y linter and editor extension per stack (React, Vue, Angular, Svelte, plain HTML, PHP) |
| `references/law/` | The EU core, plus one file per country (guidance, not legal advice) |
| `references/manual/` | Setting up screen readers and voice control on each platform (four final guides, five drafts) |
| `templates/` | Files the skill fills in for a project (`ACCESSIBILITY.md`, audit, plan, statement, proposal) |
| `scripts/static/` | Stack detection, triage, config validation |
| `scripts/walk/` | The browser walk |
| `scripts/gate/` | The CI gate, the known-failures ratchet and the one CI template (`ci/`) |
| `evals/` | Tests of the skill itself, run against small sample projects |

## Licence

MIT. See [LICENSE](LICENSE). Anything borrowed from other projects is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
