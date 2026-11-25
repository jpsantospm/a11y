# Writing a finding

**Do this:** each finding names what is wrong, who it affects, what it blocks, the evidence, and the fix. Rate severity by the rules below, and only call something *required* if you can cite the criterion or the blocked task.

**If you don't:** reports fill with convention-based opinions, teams stop trusting them, and real blockers get lost.

## Severity (the order every report uses)

| Level | Meaning |
|---|---|
| **required** | Fails a WCAG A/AA criterion at the target level, or blocks a task, or a law asks for it |
| **recommended** | Best practice or AAA, or makes the task noticeably harder |
| **optional** | Nice to have |
| **needs-human** | A check that cannot decide alone (never claim a contrast ratio from a screenshot) |

Axe impact (critical … minor) is input, not the verdict: judge by who is blocked from what.

## Criteria, not conventions

A finding is *required* only if it cites a WCAG criterion at the target level or a task it blocks. Otherwise it is *recommended*, never high severity. "I'd prefer a different pattern" is not a violation.

## Parts of a finding

1. **Where:** flow, checkpoint, width, element (locator or path).
2. **What:** one line, in the user's terms.
3. **Criterion:** number and name, for example 1.4.3 Contrast (Minimum).
4. **Impact:** "affects [who], blocks [what]": for example "affects screen-reader users, blocks completing the form because the error is never announced".
5. **Evidence:** `browser`, `code` or `mock-data`.
6. **Fix pattern:** the smallest change, before and after if it helps.
7. **Verify:** how to confirm, by re-running the same check that found it.

## Fix pattern wording

Short and in this shape: *violation → why it matters → fix*. Prefer removing wrong ARIA over adding more. Name the element and the attribute, not "improve accessibility".

## Before fixing

Verify the violation is real. Locate the node, check the accessibility tree, try the keyboard. Tools give false positives (hidden elements, dev-only errors, mock data). If an `ACCESSIBILITY.md` exists, read it first.

## Never claim a scan you didn't run

Say what you ran, on which pages, states and widths, and what you did not reach. "Lighthouse 100" or "axe clean" is not conformance.

## The limits of automation

In a 2017 UK government test, the best single automated tool found 41% of known barriers, and 29% were missed by every tool tested. It was a synthetic page built with 143 known barriers, so read it as an indication, not a rate. Use this line rather than a round percentage. Other files say "automation finds only part; see findings.md" and do not repeat the figures.

Sources: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [GDS: what we found when we tested tools on the world's least accessible webpage](https://accessibility.blog.gov.uk/2017/02/24/what-we-found-when-we-tested-tools-on-the-worlds-least-accessible-webpage)

Last checked: 2026-11-25
