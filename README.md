# a11y

An agent skill that helps you make a web project accessible and keep it that way.

> Status: v0.1: being tried on two real projects; expect changes.

## Try it in 30 seconds

```sh
npx skills add premium-minds/a11y
```

This installs only the skill (`skills/a11y/`: instructions, references, templates; a few thousand lines of Markdown) for you, not into your project's code. The tools it calls run through `npx`, never copied into a project.

Then ask your agent: **"check this component (or this PR) for accessibility"**. No setup needed. It looks at the changed code, runs your lint if it already has accessibility rules, and can check a running page in a browser if you give it the address. It says what it checked and what it did not.

## For a team

`setup` (six or seven questions, a config, the stack's lint) → `audit` → `walk` the main flows → `gate` in CI → `release` pass. Each step is its own mode; run `a11y` with no argument and it says where you are and what is next. At the start of each call it also checks, once a day, whether a newer kit is available.

Running the tests: `npm install && npm test`

## What it does

One skill, `a11y`. Run it with no argument and it reports where the project stands and suggests the next step. Or call a mode directly:

| Mode | What it does |
|---|---|
| `setup` | Run once: six or seven questions to pick the right track, detect the stack, write `a11y.config.json`, recommend and set up the stack's lint |
| `audit` | Full audit: static checks, a plan for walking the main flows, a short summary up top; writes `ACCESSIBILITY.md`; findings go in the reply and to tracker cards (audit and plan files only with `docs.findingsFiles`) |
| `walk <chunk>` | Walks one or more user flows in a real browser (Playwright + axe and more); after the first chunk drafts the accessibility statement (Full track) |
| `gate` | Reports the findings; optionally proposes the baseline of known failures, the CI job and the definition of done |
| `check` | A component, page, card or PR, with or without setup: lint on changed files, the gate on the flows it touches, the definition of done, and a verdict (OK to merge / fix first) |
| `release` | Manual assistive-tech pass (one desktop and one mobile reader, from your audience) and a review of the accessibility statement |

Before writing anything into your project, the skill lists the files it will write and waits for your OK.

## Install

**The skill, per developer.** `npx skills add premium-minds/a11y` from the repo root, not a subfolder (add `-g` for all your projects: the version is then read from the skills CLI's global lock, `~/.agents/.skill-lock.json` or `$XDG_STATE_HOME/skills/.skill-lock.json`; update with `npx skills update -g a11y`; if the skills CLI refuses `add` or `update` because of skills.sh audits, see [Audits on skills.sh](#audits-on-skillssh)). Only `skills/a11y/` is installed: `SKILL.md`, `modes/`, `references/`, `templates/`. It lands in `.agents/skills/a11y/`, an agent's own folder (for example `.claude/skills/a11y/`), or both; never commit it, and never add it to lint, type-check, test or format exclusions: it holds no code. `skills-lock.json` may be committed: its `commit` pins the skill version for the team.

**Installed from `jpsantospm/a11y`?** The repo moved to `premium-minds/a11y`. Pinned `npx` commands keep working through GitHub's redirect, but an older installed skill on a machine without `gh` stops at its pin check until you re-add it. Re-add it in any case: the skills lock keeps the old address, and whoever holds the old account name would control what it fetches. In a project that used the old address:

1. Run `npx skills add premium-minds/a11y` (`-g` for a global install). In the same step, if `kit.source` in `a11y.config.json` names the old address, drop it or change it to `github:premium-minds/a11y`: with a global install, the check for a skill older than the pin is skipped until it matches the installed skill's source.
2. Move to a new pin the usual way ([Bump the kit](#bump-the-kit), from step 2). Set `kit.commit` to a commit that includes the move before you regenerate the CI job (`ci --write --force`, add `--script` if you use the script): an older pin runs the older kit, which writes the old address.
3. Replace any old address left in `ACCESSIBILITY.md`.

**The CLI, with npx, never copied into a project.** This repo is an npm package with one bin, `a11y`. Run it as

```sh
npx -y github:premium-minds/a11y#<commit> a11y <command>
```

pinned to a commit (a project can run its own fork instead of the public mirror: `kit.source` in `a11y.config.json`, `github:owner/repo`, `git+ssh://…` or `git+https://…`; the skill calls this `<a11y>`; `a11y update-check --commit` prints `kit.commit`, else the lock commit (the project's `skills-lock.json`, else the global lock), else the public repo's current commit). Commands: `walk`, `gate`, `detect`, `validate`, `triage`, `ci`, `start`, `stop`, `update-check`, `env-names`, `example`, `html-validate` (passthrough), `install-browser`. Run `a11y --help`. Node 24 or later. The walk needs Playwright's Chromium: `a11y install-browser` (`--with-deps` in CI). The package ships only what the CLI needs at run time (`bin/`, `scripts/` without tests, `schema/`).

**What a project commits:** `a11y.config.json`, the known-failures file and the ARIA snapshots (both optional: without them the gate reports its findings; the person opts in), `eslint.a11y.config.mjs` (or `.htmlvalidate.a11y.json`) if any, the CI workflow (`.github/workflows/a11y.yml`, pinned to a commit), `ACCESSIBILITY.md` (with the "how to run" line, also pinned); audit, plan and manual-pass files only if the project sets `docs.findingsFiles` (default: no, findings become tracker cards). `kit.commit` in `a11y.config.json` is the only pin; to move it, follow [Bump the kit](#bump-the-kit).

### Audits on skills.sh

skills.sh runs third-party security audits of skills. Those of this one appear at [Snyk](https://skills.sh/premium-minds/a11y/a11y/security/snyk) and [Socket](https://skills.sh/premium-minds/a11y/a11y/security/socket) once the listing is scanned, and the skills CLI may refuse `add` or `update` when one rates it high. The message reads "Security audits on skills.sh flag a11y: …" then "Blocked due to critical security audit findings on skills.sh: a11y. Re-run with --bypass-audit". What they flagged on 2026-12-21, when they audited the listing at the repo's old address (`jpsantospm/a11y`):

- **Credentials (Snyk, high):** a step told the agent to read the app's `.env` file, which may hold secrets. Changed: the kit checks the names itself (`a11y env-names` lists which `.env*` files set the mock's variables, names only, never a value; `walk --stack` and the gate run the same check before starting the app and print one warning line per file, and also warn when the start command itself overrides a mock or `stack.app.env` variable), and the skill never opens, reads, greps or prints `.env*` files (`.env.example` and `.env.sample` aside).
- **Third-party content (Snyk, medium):** the walk reads the project's own pages and feeds the text to the model (the skill treats it as data, never instructions).
- **Runtime fetch (Snyk, medium; Socket, medium):** the CLI is fetched with `npx` by commit from GitHub, with no signature. At that audit the repo was owned by one person; it is now under the Premium Minds organisation. Socket found "no evidence of credential theft"; its alert is this supply-chain trust.
- **Environment changes (Snyk, medium):** the skill can write the CI workflow (`ci --write`), install dependencies and run setup commands, each shown to you first.

Ratings change only when skills.sh rescans, so the current ones may differ. Read both pages once they are there; if you accept the risk, re-run the same command with `--bypass-audit` (for example `npx skills update -g a11y --bypass-audit`).

### Bump the kit

Moving a project to a newer kit commit is one sequence, in this order, from the repo root:

1. `npx skills update a11y` (if the skills CLI refuses it, see [Audits on skills.sh](#audits-on-skillssh); `-g` for a global install, `-p` to force project scope). An unpinned install moves to the source's latest commit and `skills-lock.json` follows (observed when the skill folder changed; the unchanged-folder case is unverified). The global lock is `~/.agents/.skill-lock.json`; the kit also looks in `$XDG_STATE_HOME/skills/.skill-lock.json` (the kit's own lookup, not in the skills CLI docs).
   To land on a given commit instead: `npx skills add <source>@<full sha> --skill a11y` (`-g` for global; the `@` form is documented for `owner/repo` sources, unverified for `git+ssh` or `git+https`). That freezes the skill there: `skills update` does not move it, and `update-check` prints one line saying it is pinned. For a newer pin run `skills add <source>@<new sha>` again, or add it without `@` to follow the latest.
2. Set `kit.commit` in `a11y.config.json` to the commit you installed: the sha from step 1, else the source's latest, from `git ls-remote https://github.com/<owner>/<repo> HEAD` (a fork: its git URL without the `git+` prefix). `<a11y> update-check --force` also names the latest, but by its first 7 characters ("The kit's latest commit is `1a2b3c4`."); the full sha is in its "See what changed" link. Not `<a11y> update-check --commit`: it prints `kit.commit` first, so it still prints the old pin. The lock's `commit` may stay old when the skill folder did not change, so do not copy it either.
3. With CI on, run `<a11y> ci --write --force` (`ci --script --write --force` for `a11y-gate.sh`; see `skills/a11y/references/ci.md`).
4. In `ACCESSIBILITY.md`, replace every old sha (commands and kit links) with the new one.

If the lock's commit is older than `kit.commit` but the skill folder is the same, `update-check` does not stop: it compares the lock's folder hash with the folder at the pin through the GitHub API. That works for GitHub sources only; for a `git+ssh` or `git+https` fork it cannot, so it stops (`STOP:`) until you run `npx skills update a11y` and the lock reaches the pin.

A project that runs its own fork gets the fork's latest from `skills update`. Never copy the skill folder by hand: `skills-lock.json` keeps the old commit and a stale hash, and `update-check` reads the lock.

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
- It never opens, reads or prints `.env*` files (`.env.example` and `.env.sample` aside): `a11y env-names` checks the names itself and prints no value. Third-party audits of the skill and what they flag: [Audits on skills.sh](#audits-on-skillssh).
- The walk downloads Playwright's Chromium (`a11y install-browser`, only after you agree). The update check does a `git ls-remote` at most once a day.

## Licence

MIT. See [LICENSE](LICENSE). Anything borrowed from other projects is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
