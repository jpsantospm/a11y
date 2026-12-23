<!--
Filled by: `setup` (first version), refreshed by `audit`, `walk`, `gate`, `release`.
Defaults: every placeholder with a `, or "…"` part keeps that text when the value is not known yet; it names the mode that fills it.
Config fields: kit.source, kit.commit, project.name, project.languages.default, triage.track, markets, target, flows (valueEnv names), widths,
  stack.app.start, stack.ci, people.*, docs.statement, docs.statementInRepo, docs.accessibilityMd, docs.dir, docs.snapshots, gate.*.
Track: Full = all sections. Middle = drop § 9 (a statement, if `docs.statementRequired`, is linked from the top line only).
  Light = drop § 9 (the `docs.statementInRepo` false text applies there only when `docs.statement` is set, else the existing Light text); § 8 may point to an internal channel and adds the staff-accommodation note.
Section layout adapted from mgifford/ACCESSIBILITY.md (MIT, 1dec2d3); wording is ours.
Kit references: a project has no `references/` folder, so each mention is a `kit.source` conditional (the owner and repo are `{{owner}}`/`{{repo}}` placeholders; a link at the pinned commit for a GitHub source, plain words otherwise), never a bare path.
Conditional text: `{{With <config field and value>: "text". Otherwise: "text"}}`, `{{With …: "text". Without one: "text"}}` and `{{if …: text. Otherwise: "none".}}` all work the same way: keep the one branch that applies, drop the rest and the braces (quotes around a branch only mark the text: drop them; `""` means nothing at all, no space left), and fill any placeholders inside the kept text (`{{kit.source}}` and the like).
Search the finished file for "{{" before committing.
-->
# Accessibility: {{project.name}}

This file tells contributors and coding agents what accessibility means in this project and what to check before changing it. It is not a conformance claim and not legal advice. The public statement (for users and the regulator) is separate: {{With `docs.statementInRepo` false and `docs.statement` set: `docs.statement` as written (a URL as a Markdown link, anything else, such as a tracker card, as plain text, never inside link syntax), never a relative file link. With `docs.statementInRepo` false and `docs.statement` empty, not on Light: "kept outside this repo; not set yet (`docs.statement`)". Otherwise: the link to the published page (`docs.statement`), else to the drafted `<docs.dir>/statement.md` (relative path from the file `docs.accessibilityMd`), else "none yet; written by walk (only on Full, or on Middle when `docs.statementRequired`; never on Light)"}}.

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

Automated checks find only part of the problem (see {{With `kit.source` `github:{{owner}}/{{repo}}`: "[references/findings.md](https://github.com/{{owner}}/{{repo}}/blob/{{kit.commit}}/skills/a11y/references/findings.md)". Otherwise: "`references/findings.md` in the a11y skill"}}). "No findings" never means "accessible".

## 3. Scope

- In scope: {{apps, flows and screens, or "none yet; written by audit"}}
- Out of scope, with reason and who owns it: {{list, or "none yet; written by audit"}}
- Third-party parts a user needs to finish a task (login provider, payments, embeds): {{list, owner, status, or "none yet; written by audit"}}. They count as part of the experience.

## 4. Gates and definition of done

- Gate: {{what runs, where; "no CI yet" is a normal state}}. {{With a known-failures file (`gate.knownFailures`): it fails on a new required finding and on a stale entry in that file. Without one (a normal state): "no known-failures file; the gate reports its findings and fails on any required finding".}} Recommended findings never fail it.
- ARIA snapshots, optional: {{if the project has them (`docs.snapshots`, default `docs/accessibility/snapshots`): they pin the accessibility tree of key regions; they are committed and reviewed in the PR diff; accepting a change is described in the next bullet. Otherwise: "none yet; created when the person agrees to `--update-snapshots`".}}
- Walking and snapshots: to walk one flow, run `npx -y {{kit.source}}#{{kit.commit}} a11y walk --config a11y.config.json --flow <id>{{With `stack.app.start` set: " --stack". Otherwise: ""}}` {{With `stack.app.start` set: "(the kit starts the app)". Otherwise: "(start the app first)"}}. To accept an intended snapshot change, run the walk or the gate with `--update-snapshots` locally (never in CI) and review the files in the diff. {{With flows that have `valueEnv`: "The test login is read from the environment variables {{the valueEnv names, never values}}." Otherwise: ""}}
- Definition of done for any UI change: [dod.md]({{relative path from the file `docs.accessibilityMd` to `<docs.dir>/dod.md`}}) (written by `gate`; the link works once it has run).
- How to run the checks locally: `npx -y {{kit.source}}#{{kit.commit}} a11y gate --config a11y.config.json {{--flows main, or on the Light track --lint-only}} {{--lint <report path>}}` (`setup` fills in the real commit and `kit.source`, default `github:premium-minds/a11y`; the report path is the file the `-o` or `json=` part of `stack.lint.command` writes, for example `.a11y/eslint-report.json`; with no lint gate for the stack, drop the `--lint` part). The kit is not installed in this project; the pin is `kit.commit` in `a11y.config.json`.{{With `gate.ci` true and a workflow: " The CI workflow reads the same number." With `gate.ci` true and `a11y-gate.sh`: " The CI script reads the same number." Otherwise: ""}} To bump it, {{With `kit.source` `github:{{owner}}/{{repo}}`: "follow [Bump the kit](https://github.com/{{owner}}/{{repo}}#bump-the-kit)". Otherwise: "see 'Bump the kit' in the kit's README"}}{{With `gate.ci` true and a workflow: " (it includes re-running `npx -y {{kit.source}}#<new commit> a11y ci --write --force`)". With `gate.ci` true and `a11y-gate.sh`: " (it includes re-running `npx -y {{kit.source}}#<new commit> a11y ci --script --write --force`)". Otherwise: ""}}.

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

Editors: the ESLint extension (and, for VS Code, the axe Accessibility Linter extension from Deque, free on the Marketplace) show a11y rules while typing; see {{With `kit.source` `github:{{owner}}/{{repo}}`: "[references/stacks.md](https://github.com/{{owner}}/{{repo}}/blob/{{kit.commit}}/skills/a11y/references/stacks.md)". Otherwise: "`references/stacks.md` in the a11y skill"}}.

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

{{With `docs.statementInRepo` false and `docs.statement` set: `docs.statement` (the same as at the top, no relative file link), kept outside this repo; its owner is told of any change. With `docs.statementInRepo` false and `docs.statement` empty: "kept outside this repo; not set yet (`docs.statement`)". Otherwise: the link to the statement (the same link as at the top: published page first, else the drafted file) and who updates it, or "none yet; written by walk"}}. A change that closes or opens a gap updates this file {{With `docs.statementInRepo` false: "and tells the statement owner (`docs.statement`)". Otherwise: "and the statement in the same pull request"}}.

## 10. Ownership

Owner: {{people.accountOwner, or "not set yet; to be asked by release"}}. Review interval: {{people.reviewInterval, or "not set yet; to be set at the next release"}}. Also reviewed on any change of scope.
