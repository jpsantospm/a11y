# a11y

An agent skill that helps you make a web project accessible and keep it that way.

> Status: v0.1: usable, not yet tested on a real project.

## Try it in 30 seconds

```sh
npx skills add jpsantospm/a11y
```

Then ask your agent: **"check this component (or this PR) for accessibility"**. No setup needed. It looks at the changed code, runs your lint if it already has accessibility rules, and can check a running page in a browser if you give it the address. It says what it checked and what it did not.

## For a team

`setup` (six or seven questions, a config, the stack's lint) → `audit` → `walk` the main flows → `gate` in CI → `release` pass. Each step is its own mode; run `a11y` with no argument and it says where you are and what is next. At the start of each call it also checks, once a day, whether a newer kit is available.

Running the tests: `npm install && npm test`

## What it does

One skill, `a11y`. Run it with no argument and it reports where the project stands and suggests the next step. Or call a mode directly:

| Mode | What it does |
|---|---|
| `setup` | Run once: six or seven questions to pick the right track, detect the stack, write `a11y.config.json`, recommend and set up the stack's lint |
| `audit` | Full audit: static checks, a plan for walking the main flows, a short summary up top; writes three files: audit, plan, `ACCESSIBILITY.md` |
| `walk <chunk>` | Walks one or more user flows in a real browser (Playwright + axe and more); after the first chunk drafts the accessibility statement (Full track) |
| `gate` | Proposes the CI job, the baseline of known failures and the definition of done |
| `check` | A component, page, card or PR, with or without setup: lint on changed files, the gate on the flows it touches, the definition of done, and a verdict (OK to merge / fix first) |
| `release` | Manual assistive-tech pass (one desktop and one mobile reader, from your audience) and a review of the accessibility statement |

Before writing anything into your project, the skill lists the files it will write and waits for your OK.

## Install

Copy this folder into your project and **commit it**, so CI can run it: `.agents/skills/a11y/`, `.claude/skills/a11y/` or your project's skills folder. Or:

```sh
npx skills add jpsantospm/a11y
```

The CLI puts the kit in `.agents/skills/a11y/` and writes `skills-lock.json`: commit both. Install without `-a <agent>` and without `--copy`: `npx skills update a11y` writes to `.agents/skills/a11y/` and leaves a copy made for one agent (`.claude/skills/a11y/`) stale. Installing from a branch or tag (`jpsantospm/a11y#<ref>`) records the `ref`, and the update check compares with it.

Setup then installs the kit's packages (`npm ci --prefix <folder>`) and its browser (`npx --prefix <folder> playwright install chromium`), and adds the folder to your lint and test ignore lists. There is no partial copy in v0.1.

**Every stack, PHP included:** the kit goes in the same place. It carries its own `package.json` (and lockfile) inside its folder, so a PHP project root stays free of npm files; Node is needed only for the kit folder (no local Node: the Playwright Docker image; CI has Node). Run everything from the project root with the kit folder as `<skill>`.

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
| `scripts/proc/` | Start and stop the app and mock in their own process group |
| `scripts/gate/` | The CI gate, the known-failures ratchet and the one CI template (`ci/`) |
| `evals/` | Tests of the skill itself, run against small sample projects |

## Licence

MIT. See [LICENSE](LICENSE). Anything borrowed from other projects is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
