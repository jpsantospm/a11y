# Static checks

**Do this:** run the accessibility lint for your stack on every change, and fix what it reports. It is the cheapest check: it runs in the editor and in CI, with no browser.

**What happens if you rely on it alone:** you miss most problems. Lint reads source code, not the rendered page. It cannot see colour contrast, focus order, what a screen reader says, text that is cut off at 320px, or a dialog that traps the keyboard. Automation finds only part of the problem (`findings.md`). So the kit pairs lint with the browser walk and a manual pass.

## What static checks catch and miss

| Catch | Miss |
|---|---|
| Missing `alt`, missing form labels, empty links and headings | Contrast, spacing, reflow, zoom |
| Invalid ARIA roles and properties | Whether the accessible name makes sense |
| Click handlers on elements a keyboard can't reach | Focus order and focus return after a dialog closes |
| Positive `tabindex`, `autoFocus`, missing `lang` | Anything a design-system wrapper hides from the rules |

Lint does not read vendored or generated folders the gate-only config ignores (`stacks.md`), nor what a wrapper renders. `audit` reads that source by hand (`evidence: "code"`, a hand-read id per `findings.md`).

Lint findings have `source: "lint"`, `evidence: "code"` and `flow: "static"`. Warning → `recommended`; error → `required` only when the rule's WCAG criteria in [`scripts/wcag-by-rule.mjs`](https://github.com/premium-minds/a11y/blob/main/scripts/wcag-by-rule.mjs) include one within the project's target, else `recommended` (`findings.md`).

**Sorting the lint output:**

- "Definition for rule … not found" from an `eslint-disable` comment for a non-a11y plugin is noise, not a finding. The gate drops it too.
- A jsx-a11y hit on a component mapped to a native element: check the rendered element first, then report it only if the rendered element has the problem.
- Anything else from an a11y rule is a finding, with its WCAG success criterion.

## Which linter, how it runs

Per stack, with the gate-only config and the setup check: [stacks.md](stacks.md). The gate reads the report with `--lint` ([`scripts/gate/README.md`](https://github.com/premium-minds/a11y/blob/main/scripts/gate/README.md)). Setup lists the files it would write, says which are committed, and writes only after the person's OK.

Where no linter fits the stack, setup says "no lint gate for this stack" and the walk (including the rendered-HTML check) carries more of the load.

Last checked: 2026-11-25
