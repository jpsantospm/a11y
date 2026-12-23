# Failure-baseline gate (the ratchet)

**Optional.** A project needs no committed file for its accessibility state: with no baseline file the gate reports its findings (`FOUND:`, exit 1 when required findings exist) and compares nothing. Seeding the file is an opt-in, offered once after a gate run. **When the project has a baseline, do this:** keep known failures in a checked-in file. A new `required` failure fails the build; a baseline entry that no longer reproduces also fails until someone removes it. The list should only shrink; additions are listed in CI output, so a reviewer sees them. Ship the gate **before** fixing anything.

**If you don't:** fixes regress silently, or you must fix everything before any protection starts.

Commands, flags and exit codes: [`scripts/gate/README.md`](https://github.com/premium-minds/a11y/blob/main/scripts/gate/README.md). This file says why and what.

## Rules

- Each entry: id, flow, checkpoint, rule, target, severity, reason, date added, ticket.
- The file holds only what the gate itself finds (axe, dialog, rendered HTML, lint). **Manual findings never go in it**: the gate could not reproduce them, so they would be stale at once. They are tracker cards (or audit and `plan.md` entries), with evidence `manual`, and are closed there.
- Seed the file from the first audit (the gate shows a summary first; `--seed --dry-run` with `--flows main`, the selection CI runs); a project with no findings has no need of the file.
- Each fix PR deletes its own entries.
- Only a new `required` finding or a stale entry fails the gate. `recommended`, `optional` and `needs-human` never do (a "recommended" that blocks a merge is "required" under another name).
- If a tool produces no valid report, or the walk or a flow fails, the gate **fails** (exit 2). Never pass silently. Pin tool versions.

## What it runs

Before each scan the page is scrolled through and back, so content that appears on scroll and stays is checked (after a kit bump, a project may see new known-failure entries and changed ARIA snapshots; `scroll:` lines in the result say what was not scanned). Per flow × width, against a mock backend where there is one (the gate starts it, see https://github.com/premium-minds/a11y/blob/main/scripts/gate/README.md): axe with WCAG A/AA tags, the dialog keyboard check on scans marked `"dialog": true`, html-validate on the rendered HTML, and the project's lint report. The gate also compares the `ariaSnapshot` steps against the committed files in `docs.snapshots`; a baseline is written with `--update-snapshots` (see [config.md](config.md) § Flows and [`scripts/gate/README.md`](https://github.com/premium-minds/a11y/blob/main/scripts/gate/README.md)). Heuristic checks (focus visibility, contrast estimates, order, reflow, zoom, spacing) stay out of the gate; they are noisy. Run them with `walk`.

A separately built login or identity-provider page gets the same checks only when it changes.

## Where

One blocking job on hosted Linux plus a local command; CI runs the kit with npx, pinned to a commit (nothing is copied into the project). No new pre-commit hook. CI template: [`scripts/gate/ci/github-actions.yml`](https://github.com/premium-minds/a11y/blob/main/scripts/gate/ci/github-actions.yml).

## Lint

An a11y lint rule set for the stack in its own config, run only by the gate: [stacks.md](stacks.md).

## Not proposed

| Option | Why not |
|---|---|
| axe in jsdom unit tests | No layout, so contrast is skipped; duplicates route tests |
| Virtual screen reader | A simulation |
| Screen-reader CI job | Slow, flaky, costly; see [screen-reader-automation.md](screen-reader-automation.md) |

## Manual passes

Before a release: [manual/README.md](manual/README.md). Failures found there go to the reply and tracker cards (the audit and plan when `docs.findingsFiles`), not to this file.

## Definition of done for UI changes

The lines live in `templates/dod.md`; `gate` writes them to `<docs.dir>/dod.md`.

Sources: [axe-core](https://github.com/dequelabs/axe-core) · [html-validate](https://html-validate.org/)

Last checked: 2026-11-25
