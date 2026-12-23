# Writing a finding

**Do this:** each finding names what is wrong, who it affects, what it blocks, the evidence, and the fix. Rate severity by the rules below, and only call something *required* if you can cite the criterion or the blocked task.

**If you don't:** reports fill with convention-based opinions, teams stop trusting them, and real blockers get lost.

## Severity (the order every report uses)

The rule lives in one place, `severityFor` in [`scripts/findings.mjs`](https://github.com/premium-minds/a11y/blob/main/scripts/findings.mjs). The walk checks go through it. Lint and rendered-HTML findings go through it too: a warning is `recommended`; an error is `required` only when a criterion the kit lists for the rule is within the target. The list is [`scripts/wcag-by-rule.mjs`](https://github.com/premium-minds/a11y/blob/main/scripts/wcag-by-rule.mjs): every rule of the linters the kit sets up (jsx-a11y, vuejs-accessibility, angular-eslint template, Svelte compiler warnings by code, html-validate) has an entry, either its criteria or `[]` for a best practice; a test fails when a rule has none. A rule outside the list cites no criterion, so its errors are `recommended`. This table explains the levels.

| Level | Meaning |
|---|---|
| **required** | Fails a WCAG A/AA criterion at the project's target, or blocks a task, or a law asks for it |
| **recommended** | Best practice or AAA, a criterion above the target (for example a 2.2 rule when the target is 2.1), or makes the task noticeably harder |
| **optional** | Nice to have |
| **needs-human** | A check that cannot decide alone (never claim a contrast ratio from a screenshot). Also a finding visible in source that only a running app can prove (focus after a route change, a loading button's name): keep it `needs-human`, note "required if confirmed" and name the walk step or check that would confirm it. The walk then makes it `required` or drops it |

Axe impact (critical … minor) is input, not the verdict: judge by who is blocked from what. A walk check that cites no criterion (best practice) is never `required`; a lint rule that maps to none is never `required` either. Only `required` fails the gate (`failure-baseline-gate.md`).

## Sources and evidence

| `source` | Comes from |
|---|---|
| `axe`, `dialog`, `keyboard`, `order`, `label`, `structure`, `contrast`, `reflow`, `zoom`, `spacing`, `motion` | The walk, at each scan |
| `lint` | An ESLint or html-validate report on source files. Warning → `recommended`; error → `required` only when the rule's criteria in `scripts/wcag-by-rule.mjs` include one within the target (`severityFor`); html-validate's `wcag/h32` is always `needs-human` (the report has no DOM, so a form with no field cannot be told; the message says to ignore it then) |
| `rendered-html` | html-validate run by the walk on each scan's rendered HTML (the `html-validate:a11y` preset plus `heading-level` as a warning; rules axe already checks on the same page, such as `valid-autocomplete`, are off, so a problem is reported once). Warning → `recommended`; error → `required` by the same rule as `lint` (`severityFor`), except `wcag/h32` (no submit button found for a `<form>`): H32 is a sufficient technique for 3.2.2, not a failure, so it is `needs-human` (confirm that changing a field does not change the context), and a form with no field a person can change (only hidden inputs, no `form=` field elsewhere, no custom element that hosts a shadow root or is form-associated) gets none; html-validate's `text-content` is three checks: only "must have accessible text" (an empty `<button>`) cites 4.1.2; "must not have text content" and "must have text content" are HTML validity, so `recommended` with no criterion (the same in `lint`); a hit of a rule about the hidden element's own markup (`text-content`, the heading, landmark, `aria-label-misuse`, `dialog-name` and table or fieldset rules: `HIDDEN_CONTENT_RULES`) inside an `aria-hidden="true"` subtree that holds no focusable element (`tabindex="-1"`, disabled controls are not focusable; a shadow host counts as focusable) is never `required`: it is `recommended` with a note that it is hidden from assistive tech and often library markup; other rules keep their severity; the HTML is saved next to `findings.json` |
| `manual` | Entered by a person (a tester, a reviewer), never by a tool. Never goes in `known-failures.json` |

| `evidence` | Meaning |
|---|---|
| `browser` | Seen in the walk |
| `code` | Read in source only (lint, reading the code) |
| `mock-data` | Seen against mock data: markup is reliable; copy and empty/error states need a recheck on real data |
| `manual` | Found by a person (screen-reader pass, keyboard, review) |

`measured` (optional) holds what a tool measured, so a person can tell a real failure from text caught mid-animation without a re-run. Today: axe `color-contrast` and `color-contrast-enhanced` (`fg`, `bg`, `ratio`, `expected`, `fontSize`, `fontWeight`; `reason` when axe could not decide, e.g. `bgImage`). It is not part of the id, so known-failures pairing is unchanged.

Ids are stable: axe ids use a normalised target; lint ids are file + rule + occurrence. Generated ids are 40-character sha1 hashes of `flow|checkpoint|rule|target` (`fingerprint` in `scripts/findings.mjs`); a lint finding feeds it `static`, the file, the rule and `#n` (n from 0). A finding read from source by hand (`evidence: code`) or entered by a person (`manual`) gets a readable label instead: file + rule-or-short-slug + occurrence from 1 (`src/ui/Button.tsx loading-name 1`). It is used in the audit and card text only and never written to `findings.json` or `known-failures.json`, so it cannot clash with a generated id. The same finding at several widths is one finding at the narrowest width.

## Criteria, not conventions

A finding is *required* only if it cites a WCAG criterion at the target level or a task it blocks. Otherwise it is *recommended*, never high severity. "I'd prefer a different pattern" is not a violation.

## Parts of a finding

1. **Where:** flow, checkpoint, width, element (locator or path).
2. **What:** one line, in the user's terms.
3. **Criterion:** number and name, for example 1.4.3 Contrast (Minimum).
4. **Impact:** "affects [who], blocks [what]": for example "affects screen-reader users, blocks completing the form because the error is never announced".
5. **Evidence:** `browser`, `code`, `mock-data` or `manual`.
6. **Fix pattern:** the smallest change, before and after if it helps.
7. **Verify:** how to confirm, by re-running the same check that found it.

## Fix pattern wording

Short and in this shape: *violation → why it matters → fix*. Prefer removing wrong ARIA over adding more. Name the element and the attribute, not "improve accessibility".

## Before fixing

Verify the violation is real. Locate the node, check the accessibility tree, try the keyboard. Tools give false positives (hidden elements, dev-only errors, mock data). If an `ACCESSIBILITY.md` exists, read it first.

## Never claim a scan you didn't run

Say what you ran, on which pages, states and widths, and what you did not reach. "Lighthouse 100" or "axe clean" is not conformance.

## The limits of automation

In a 2017 UK government (GDS) test of 10 tools on a page built with 143 known barriers, 29% (42) were missed by every tool. The best single tool found 37% counting only errors and warnings (Tenon), or 41% counting manual-inspection prompts too (Asqatasun). It was a synthetic page, so read it as an indication, not a rate. This is the only place the figures are kept; every other file (and the scripts) says "automation finds only part" and links here.

Sources: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [GDS: what we found when we tested tools on the world's least accessible webpage](https://accessibility.blog.gov.uk/2017/02/24/what-we-found-when-we-tested-tools-on-the-worlds-least-accessible-webpage)

Last checked: 2026-11-25
