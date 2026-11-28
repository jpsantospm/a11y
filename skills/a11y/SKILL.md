---
name: a11y
description: "Web accessibility. Use to check a component, page, UI change or PR for accessibility (no setup needed), or to take a project from setup to release: audit it, walk its flows in a browser, add an a11y CI gate, write or update an accessibility statement, work out WCAG/EAA/EN 301 549 obligations."
---

# a11y

A kit that gets a web project accessible and keeps it so: triage, audit, browser walk, CI gate, per-change check, release pass. Why it is built this way, and where each rule lives: `docs/decisions.md`. Paths below are relative to this folder (`<skill>`); project files live at the project root. Run the scripts from the project root (or pass the project path).

## Plain `a11y`

0. Run `node <skill>/scripts/update-check.mjs` and print its one line first (`a11y <mode>` too: see Always). It prints nothing in CI, or when it already reported a failure today (that day's result is cached per project). It never blocks.
1. No `a11y.config.json` → say so in one line and offer two things: check what you're working on now (`check`, no setup), or `setup`. Wait.
2. Otherwise read the config and `ACCESSIBILITY.md` (and the latest audit and plan in `docs.dir`). Run `node <skill>/scripts/static/validate-config.mjs`.
3. Say where the project stands in at most 6 lines: track, target, flows walked vs planned, gate on or off, last review date.
4. Warn when `triage.decidedOn` is over 12 months old (`references/triage.md`), or when a `Last checked` date in a law file for one of the project's `markets` is over 6 months old (`references/law/`).
5. Propose the one next step (a mode below) and wait.

## Modes

Load the mode file only when it runs. `a11y <mode>` runs it directly. A mode the track does not offer (`references/triage.md`) is declined in one line.

| Mode | When | File |
|---|---|---|
| `setup` | Once per project: six or seven questions, config, the stack's lint | `modes/setup.md` |
| `audit` | After setup: static audit, walk plan, summary; writes audit, plan and `ACCESSIBILITY.md` only | `modes/audit.md` |
| `walk <chunk>` | Walk chosen flows in a real browser; drafts the statement after the first chunk (Full; Middle when a contract asks) | `modes/walk.md` |
| `gate` | CI job, known-failures baseline, definition of done | `modes/gate.md` |
| `check` | A component, page, card or PR: lint, review, touched flows, verdict. Works without setup (a spot check) | `modes/check.md` |
| `release` | Manual assistive-tech pass and statement review | `modes/release.md` |

## Always

- **Every mode starts with the update check** (`node <skill>/scripts/update-check.mjs`, the remote check runs at most once a day; the line prints on every mode, and stays silent only in CI or after a failure already reported that day). If the line says a newer kit is available, say so and carry on; never update the kit yourself. Not run by the gate or CI.
- **Kit packages and browser.** Before a mode runs a script that needs them, check that `<skill>/node_modules` exists and is not older than the kit's lockfile (`<skill>/package-lock.json`; for example `node -e "const f=require('fs');process.exit(f.statSync('<skill>/node_modules/.package-lock.json').mtimeMs<f.statSync('<skill>/package-lock.json').mtimeMs?1:0)"`, exit 1 means older), and that the Playwright browser is installed. If either is missing or older, say so, ask, and on OK run `npm ci --prefix <skill>` and `npx --prefix <skill> playwright install chromium`. Never install without asking.
- **Show before writing.** Before writing committed files, list them (path, one line, committed or git-ignored) and wait for OK; the person may drop items.
- **Say only what ran.** Name the checks, flows, states and widths you ran, and what you did not reach. "axe clean" and "Lighthouse 100" are not conformance; automated checks cover only part of the problem (`references/findings.md`).
- **A bare "is it accessible? yes or no" gets an honest answer:** what was checked (checks, flows, widths), what was not, and no yes/no claim. Say what would be needed for a stronger statement (a walk, a manual screen-reader pass).
- **Criteria, not conventions.** A finding is `required` only if it cites a WCAG criterion at the target or the task it blocks. Format and severity: `references/findings.md`.
- **Verify, then fix.** Confirm a violation is real (locate the node, read the accessibility tree, try the keyboard) before changing code; re-run the same check afterwards.
- **Remove ARIA before adding it.** Prefer the native element.
- **Project words.** Write outputs in the languages in `project.languages` (`default`, `audit`, `proposal`, `statement`, `github`) and with the vocabulary of `glossaryFile` (else the UI's screen names). Templates are English; translate when filling.
- **Few questions, short outputs.** Ask what only the person knows, and only when a mode needs it; a short summary on top, a "read more" link to the file for detail. A proposal or business and legal questions are written only on request; `audit` ends with a one-line offer.
- **Read `ACCESSIBILITY.md` first** when it exists and the work touches UI. After an audit, walk or fix, update it; a change that closes or opens a gap also updates the statement, once one exists (the first walk drafts it).
- **Keep raw output out of git.** `docs.rawOutput` goes in `.gitignore`.
- **Law is guidance.** Law files say "guidance, not legal advice"; word the kit's own choices as recommendations, and "to verify" for anything unconfirmed.
