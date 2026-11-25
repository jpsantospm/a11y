# Static checks

**What you must do:** run the accessibility lint for your stack on every change, and fix what it reports. It is the cheapest check: it runs in the editor and in CI, with no browser.

**What happens if you rely on it alone:** you miss most problems. Lint reads source code, not the rendered page. It cannot see colour contrast, focus order, what a screen reader says, text that is cut off at 320px, or a dialog that traps the keyboard. Automation finds only part of the problem (`findings.md`). So the kit pairs lint with the browser walk and a manual pass.

## What static checks catch and miss

| Catch | Miss |
|---|---|
| Missing `alt`, missing form labels, empty links and headings | Contrast, spacing, reflow, zoom |
| Invalid ARIA roles and properties | Whether the accessible name makes sense |
| Click handlers on elements a keyboard can't reach | Focus order and focus return after a dialog closes |
| Positive `tabindex`, `autoFocus`, missing `lang` | Anything a design-system wrapper hides from the rules |

Lint findings have `source: "lint"`, `evidence: "code"` and `flow: "static"`. Error → `required`, warning → `recommended` (`findings.md`).

## Which linter, how it runs

Per stack, with the gate-only config and the setup check: [stacks.md](stacks.md). The gate reads the report with `--lint` (`scripts/gate/README.md`). Setup lists the files it would write, says which are committed, and writes only after the person's OK.

Where no linter fits the stack, setup says "no lint gate for this stack" and the walk (including the rendered-HTML check) carries more of the load.

Last checked: 2026-11-25
