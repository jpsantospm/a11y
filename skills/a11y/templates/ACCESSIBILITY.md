<!--
Filled by: `setup` (first version), refreshed by `audit`, `walk`, `gate`, `release`.
Defaults: every placeholder with a `, or "…"` part keeps that text when the value is not known yet; it names the mode that fills it.
Config fields: kit.source, kit.commit, project.name, project.languages.default, triage.track, markets, target, flows, widths,
  stack.ci, people.*, docs.statement, docs.accessibilityMd, docs.dir, docs.snapshots, gate.*.
Track: Full = all sections. Middle = drop § 9 (no statement on this track).
  Light = drop § 9; § 8 may point to an internal channel and adds the staff-accommodation note.
Section layout adapted from mgifford/ACCESSIBILITY.md (MIT, 1dec2d3); wording is ours.
Conditional text: `{{With <config field and value>: "text". Otherwise: "text"}}`, `{{With …: "text". Without one: "text"}}` and `{{if …: text. Otherwise: "none".}}` all work the same way: keep the one branch that applies, drop the rest and the braces, and fill any placeholders inside the kept text (`{{kit.source}}` and the like).
Search the finished file for "{{" before committing.
-->
# Accessibility: {{project.name}}

This file tells contributors and coding agents what accessibility means in this project and what to check before changing it. It is not a conformance claim and not legal advice. The public statement (for users and the regulator) is separate: {{docs.statement, or "none yet; written by walk (none on Light)"}}.

## 1. Target and track

| | |
|---|---|
| Standard | WCAG {{target.wcag}} level {{target.level}} |
| Markets | {{markets, or "not set yet; asked by setup"}} |
| Track | {{triage.track}} (decided {{triage.decidedOn}}; asked again if audience or markets change, or after 12 months) |
| Accessibility decider | {{people.a11yDecider, or "not set yet; to be asked by release"}} |
| Last reviewed | {{YYYY-MM-DD}} |

## 2. State today

| | |
|---|---|
| Last walk | {{date and counts by severity from the latest walk, or "none yet; written by walk" (a CLI-only walk shows here once walk mode records it)}}{{; link the audit file only when the project keeps one (`docs.findingsFiles`)}} |
| Open findings | {{required n · recommended n · optional n · needs-human n, from the latest walk results, or "none yet; written by walk"}} (open manual findings count too) |
| Flows walked | {{n of n: walked flow ids, or "none yet; written by walk"}} |
| Flows not walked | {{flow ids, or "none"}} |
| Last manual assistive-technology pass | {{date, or "never"}} (one line per pass is logged here by `release`, with the open required manual findings) |

Automated checks find only part of the problem (see `references/findings.md`). "No findings" never means "accessible".

## 3. Scope

- In scope: {{apps, flows and screens, or "none yet; written by audit"}}
- Out of scope, with reason and who owns it: {{list, or "none yet; written by audit"}}
- Third-party parts a user needs to finish a task (login provider, payments, embeds): {{list, owner, status, or "none yet; written by audit"}}. They count as part of the experience.

## 4. Gates and definition of done

- Gate: {{what runs, where; "no CI yet" is a normal state}}. {{With a known-failures file (`gate.knownFailures`): it fails on a new required finding and on a stale entry in that file. Without one (a normal state): "no known-failures file; the gate reports its findings and fails on any required finding".}} Recommended findings never fail it.
- ARIA snapshots, optional: {{if the project has them (`docs.snapshots`, default `docs/accessibility/snapshots`): they pin the accessibility tree of key regions. After an intended change run the gate with `--update-snapshots` locally (never in CI) and commit the changed files; they are reviewed in the PR diff. Otherwise: "none".}}
- Definition of done for any UI change: [dod.md]({{relative path from the file `docs.accessibilityMd` to `<docs.dir>/dod.md`}}) (written by `gate`; the link works once it has run).
- How to run the checks locally: `npx -y {{kit.source}}#{{kit.commit}} a11y gate --config a11y.config.json {{--flows main, or on the Light track --lint-only}} {{--lint <report path>}}` (`setup` fills in the real commit and `kit.source`, default `github:jpsantospm/a11y`; the report path is the file the `-o` or `json=` part of `stack.lint.command` writes, for example `.a11y/eslint-report.json`; with no lint gate for the stack, drop the `--lint` part). The kit is not installed in this project; the pin is `kit.commit` in `a11y.config.json`. {{With `gate.ci` true and a workflow: "The CI workflow reads the same number. To bump it: change `kit.commit` and re-run `npx -y {{kit.source}}#<new commit> a11y ci --write --force`." With `gate.ci` true and `a11y-gate.sh`: "The CI script reads the same number. To bump it: change `kit.commit` and re-run `npx -y {{kit.source}}#<new commit> a11y ci --script --write --force`." Otherwise (`gate.ci` false or unset): "To bump it: change `kit.commit`."}}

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

Editors: the ESLint extension (and, for VS Code, the axe Accessibility Linter extension from Deque, free on the Marketplace) show a11y rules while typing; see `references/stacks.md` in the a11y skill.

Not planned yet; set by `release`. When `release` has chosen the readers (one desktop and one mobile, from the audience), `release` replaces this line with a table:

| Platform | Browser | Assistive technology | Who tests |
|---|---|---|---|
| {{platform}} | {{browser}} | {{reader}} | {{people.atTesters name, or "not set yet; to be asked by release"}} |

Pass details: `{{docs.dir}}/manual-pass-<release>.md` when the project keeps findings files (`docs.findingsFiles`; one file per release, a section per platform; written by `release`); otherwise the log line in § 2 only.

## 7. Known gaps

{{With a known-failures file: the accepted list is the file named in `gate.knownFailures`, only what the gate finds. Each entry has a reason, a date and a ticket. The list should only shrink; additions are listed in CI. Without one: "No accepted list."}} Open findings are in the tracker cards (or, with `docs.findingsFiles`, the audit and `{{docs.dir}}/plan.md`).

## 8. How to report a barrier

Contact: {{people.contact, or "not set yet; to be asked by release"}}. We do not ask anyone to say whether they have a disability. Reply time: {{people.replyTime, or "not promised yet; to be set at the next release"}}.
<!-- Light track, add: "Staff change. If someone needs this tool adapted, tell {{people.accountOwner, or "the account owner, not named yet"}}; we fix it, we do not wait for the next audit." -->

## 9. Public statement

{{Link to the statement and who updates it, or "none yet; written by walk"}}. A change that closes or opens a gap updates this file and the statement in the same pull request.

## 10. Ownership

Owner: {{people.accountOwner, or "not set yet; to be asked by release"}}. Review interval: {{people.reviewInterval, or "not set yet; to be set at the next release"}}. Also reviewed on any change of scope.
