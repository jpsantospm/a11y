# Accessibility: Shopfront

This file tells contributors and coding agents what accessibility means in this project and what to check before changing it. It is not a conformance claim and not legal advice. The public statement (for users and the regulator) is separate: none yet; written by walk (none on Light).

## 1. Target and track

| | |
|---|---|
| Standard | WCAG 2.2 level AA |
| Markets | EU |
| Track | full (decided 2026-11-25; asked again if audience or markets change, or after 12 months) |
| Accessibility decider | not set yet; to be asked by release |
| Last reviewed | 2026-11-25 |

## 2. State today

| | |
|---|---|
| Last audit | none yet; written by audit |
| Open findings | none yet; written by audit (manual findings from the audit and plan count as open) |
| Flows walked | none yet; written by walk |
| Flows not walked | sign-in, checkout, help |
| Last manual assistive-technology pass | never (one line per pass is logged here by `release`) |

Automated checks find only part of the problem (see `references/findings.md`). "No findings" never means "accessible".

## 3. Scope

- In scope: none yet; written by audit
- Out of scope, with reason and who owns it: none yet; written by audit
- Third-party parts a user needs to finish a task (login provider, payments, embeds): none yet; written by audit. They count as part of the experience.

## 4. Gates and definition of done

- CI gate: none yet; set up by gate. It fails on a new required finding and on a stale entry in the known-failures file. Recommended findings never fail it.
- Definition of done for any UI change: `docs/accessibility/dod.md` (written by `gate`).

## 5. What contributors and coding agents check

- Read this file before changing UI.
- Use native elements before custom widgets; remove ARIA before adding it.
- Everything works by keyboard; focus is visible and returns where it came from after a dialog or menu closes.
- Every input has a label; errors and status messages are announced.
- Nothing relies on colour alone; contrast is measured on the rendered colour, never guessed.
- Content reflows at 320px and survives 200% zoom and increased text spacing.
- Respect reduced motion and forced colours.
- A finding is "required" only if it cites a WCAG A/AA criterion or the task it blocks.
- Never say something was checked when it was not.

## 6. Supported browsers and assistive technology

Editors: the ESLint extension (and, for VS Code, the axe Accessibility Linter extension from Deque, free on the Marketplace) show a11y rules while typing; see `references/stacks.md` in the kit.

Not planned yet; set by `release`.

Pass details: `docs/accessibility/manual-pass-<release>.md` (one file per release, a section per platform; written by `release`).

## 7. Known gaps

The accepted list is the file named in `gate.knownFailures`: only what the gate finds. Each entry has a reason, a date and a ticket. The list should only shrink; additions are listed in CI. Manual findings are tracked in the audit and `docs/accessibility/plan.md`.

## 8. How to report a barrier

Contact: not set yet; to be asked by release. We do not ask anyone to say whether they have a disability. Reply time: not promised yet; to be set at the next release.

## 9. Public statement

none yet; written by walk. A change that closes or opens a gap updates this file and the statement in the same pull request.

## 10. Ownership

Owner: not set yet; to be asked by release. Review interval: not set yet; to be set at the next release. Also reviewed on any change of scope.
