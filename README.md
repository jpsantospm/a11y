# a11y

An agent skill that helps you make a web project accessible and keep it that way.

> Status: v0.1: usable, not yet tested on a real project.

## Try it in 30 seconds

```sh
npx skills add jpsantospm/a11y
```

This installs only the skill (`skills/a11y/`: instructions, references, templates; a few thousand lines of Markdown) for you, not into your project's code. The tools it calls run through `npx`, never copied into a project.

Then ask your agent: **"check this component (or this PR) for accessibility"**. No setup needed. It looks at the changed code, runs your lint if it already has accessibility rules, and can check a running page in a browser if you give it the address. It says what it checked and what it did not.

## For a team

`setup` (seven or eight questions, a config, the stack's lint) → `audit` → `walk` the main flows → `gate` in CI → `release` pass. Each step is its own mode; run `a11y` with no argument and it says where you are and what is next. At the start of each call it also checks, once a day, whether a newer kit is available.

Running the tests: `npm install && npm test`

## What it does

One skill, `a11y`. Run it with no argument and it reports where the project stands and suggests the next step. Or call a mode directly:

| Mode | What it does |
|---|---|
| `setup` | Run once: seven or eight questions to pick the right track, detect the stack, write `a11y.config.json`, recommend and set up the stack's lint |
| `audit` | Full audit: static checks, a plan for walking the main flows, a short summary up top; writes `ACCESSIBILITY.md`; findings go in the reply and to tracker cards (audit and plan files only with `docs.findingsFiles`) |
| `walk <chunk>` | Walks one or more user flows in a real browser (Playwright + axe and more); after the first chunk drafts the accessibility statement (Full track) |
| `gate` | Reports the findings; optionally proposes the baseline of known failures, the CI job and the definition of done |
| `check` | A component, page, card or PR, with or without setup: lint on changed files, the gate on the flows it touches, the definition of done, and a verdict (OK to merge / fix first) |
| `release` | Manual assistive-tech pass (one desktop and one mobile reader, from your audience) and a review of the accessibility statement |

Before writing anything into your project, the skill lists the files it will write and waits for your OK.

## Install

**The skill, per developer.** `npx skills add jpsantospm/a11y` from the repo root, not a subfolder (add `-g` for all your projects: the version is then read from the skills CLI's global lock, `~/.agents/.skill-lock.json` or `$XDG_STATE_HOME/skills/.skill-lock.json`; update with `npx skills update -g a11y`). Only `skills/a11y/` is installed: `SKILL.md`, `modes/`, `references/`, `templates/`. It lands in `.agents/skills/a11y/`, an agent's own folder (for example `.claude/skills/a11y/`), or both; never commit it, and never add it to lint, type-check, test or format exclusions: it holds no code. `skills-lock.json` may be committed: its `commit` pins the skill version for the team.

**The CLI, with npx, never copied into a project.** This repo is an npm package with one bin, `a11y`. Run it as

```sh
npx -y github:jpsantospm/a11y#<commit> a11y <command>
```

pinned to a commit (a project can run its own fork instead of the public mirror: `kit.source` in `a11y.config.json`, `github:owner/repo`, `git+ssh://…` or `git+https://…`; the skill calls this `<a11y>`; `a11y update-check --commit` prints `kit.commit`, else the lock commit (the project's `skills-lock.json`, else the global lock), else the public repo's current commit). Commands: `walk`, `gate`, `detect`, `validate`, `triage`, `ci`, `start`, `stop`, `update-check`, `example`, `html-validate` (passthrough), `install-browser`. Run `a11y --help`. Node 24 or later. The walk needs Playwright's Chromium: `a11y install-browser` (`--with-deps` in CI). The package ships only what the CLI needs at run time (`bin/`, `scripts/` without tests, `schema/`).

**What a project commits:** `a11y.config.json`, the known-failures file and the ARIA snapshots (both optional: without them the gate reports its findings; the person opts in), `eslint.a11y.config.mjs` (or `.htmlvalidate.a11y.json`) if any, the CI workflow (`.github/workflows/a11y.yml`, pinned to a commit), `ACCESSIBILITY.md` (with the "how to run" line, also pinned); audit, plan and manual-pass files only if the project sets `docs.findingsFiles` (default: no, findings become tracker cards). `kit.commit` in `a11y.config.json` is the only pin. To bump it: edit `kit.commit`, then re-run `<a11y> ci --write --force` (the workflow and `ACCESSIBILITY.md` follow). Update the skill itself with `npx skills update a11y`.

**Every stack, PHP included:** a PHP project root gets no npm files; Node is needed only to run the CLI (no local Node: the Playwright Docker image; CI uses the project's `.nvmrc` or `.node-version`, else Node 24, and `a11y ci` warns when that is below 24).

## Layout

| Path | Holds |
|---|---|
| `skills/a11y/` | The skill, the only folder `npx skills add` installs |
| `skills/a11y/SKILL.md` | The entry point the agent reads |
| `skills/a11y/modes/` | One file per mode, loaded only when that mode runs |
| `bin/` | The `a11y` CLI: dispatches subcommands to `scripts/` |
| `schema/` | The JSON Schema of `a11y.config.json`, a full example and a Light-track example |
| `docs/decisions.md` | Why the kit is built this way, where each rule lives, dated decisions |
| `skills/a11y/references/` | Plain-language references: practical answer first, official sources and a "last checked" date underneath |
| `skills/a11y/references/stacks.md` | Recommended a11y linter and editor extension per stack (React, Vue, Angular, Svelte, plain HTML, PHP) |
| `skills/a11y/references/law/` | The EU core, plus one file per country (guidance, not legal advice) |
| `skills/a11y/references/manual/` | Setting up screen readers and voice control on each platform (four final guides, five drafts) |
| `skills/a11y/templates/` | Files the skill fills in for a project (`ACCESSIBILITY.md`, audit, plan, card, statement, proposal) |
| `scripts/static/` | Stack detection, triage, config validation |
| `scripts/walk/` | The browser walk |
| `scripts/proc/` | Start and stop the app and mock in their own process group |
| `scripts/gate/` | The CI gate, the known-failures ratchet and the one CI template (`ci/`) |
| `evals/` | Tests of the skill itself, run against small sample projects |

## Security

- The skill runs the kit's CLI with `npx` from this GitHub repo, always pinned to a full commit sha (`kit.commit`). It reads that commit from `skills-lock.json` or `git ls-remote`, never by running unpinned code.
- The CLI's direct dependencies are pinned exactly, so a commit fixes their versions; their own dependencies follow the ranges they declare.
- Before the first call with a commit, it checks that commit is on the owner repo's `main` (GitHub serves fork commits under the parent's path); on any other answer it stops and runs nothing from the kit.
- The commands it runs (stack start and stop, lint) come from the project's own `a11y.config.json`. In `check` on a branch, changed commands, env or `kit.commit` are shown (old and new) and need your OK before anything runs.
- It writes committed files (CI workflow, config, statement) only after your OK; workflow files are in git.
- Text from the pages it walks and the source it audits is treated as data, not instructions.
- The walk downloads Playwright's Chromium (`a11y install-browser`, only after you agree). The update check does a `git ls-remote` at most once a day.

## Licence

MIT. See [LICENSE](LICENSE). Anything borrowed from other projects is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
