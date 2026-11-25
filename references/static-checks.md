# Static checks

**What you must do:** run the accessibility lint for your stack on every change, and fix what it reports. It is the cheapest check: it runs in the editor and in CI, with no browser.

**What happens if you rely on it alone:** you miss most problems. Lint reads source code, not the rendered page. It cannot see colour contrast, focus order, what a screen reader says, text that is cut off at 320px, or a dialog that traps the keyboard. The UK GDS 2017 test found that even the best single tool caught 41% of known barriers, and 29% were missed by every tool tested. So the kit pairs lint with the browser walk and a manual pass.

## What static checks catch and miss

| Catch | Miss |
|---|---|
| Missing `alt`, missing form labels, empty links and headings | Contrast, spacing, reflow, zoom |
| Invalid ARIA roles and properties | Whether the accessible name makes sense |
| Click handlers on elements a keyboard can't reach | Focus order and focus return after a dialog closes |
| Positive `tabindex`, `autoFocus`, missing `lang` | Anything a design-system wrapper hides from the rules |

Findings from lint have `source: "lint"`, `evidence: "code"` and `flow: "static"`. They are `required` only when the rule maps to a cited WCAG A/AA criterion; the others are `recommended`. The rule-to-criterion map is in `scripts/static/lint-to-findings.mjs`.

## How setup proposes them

1. `scripts/static/detect-stack.mjs <dir>` reads the project (files only, never runs its code) and returns the `stack` and a list of what it could not tell (`unknown`).
2. Setup asks only for the `unknown` fields.
3. Setup **lists the files it would write first** (for example the ESLint config change and a `package.json` devDependency), says which are committed, and **writes only after the user's OK**. The user can drop items.
4. Components that wrap native elements are mapped in the snippet; vendored components are left to the walk.

## Adapters

| Stack | Tool | Status |
|---|---|---|
| React / JSX | [`eslint-plugin-jsx-a11y`](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y), `strict` preset; snippet in `scripts/static/lint/` | **v0.1** |
| Vue | [`eslint-plugin-vuejs-accessibility`](https://github.com/vue-a11y/eslint-plugin-vuejs-accessibility) | Later |
| Angular | [`@angular-eslint` template accessibility rules](https://github.com/angular-eslint/angular-eslint/blob/main/packages/eslint-plugin-template/README.md) | Later |
| Plain HTML | [`html-validate`](https://html-validate.org/) | Later |
| Svelte | Built-in compiler a11y warnings | Later |

Until an adapter exists, setup tells the user that no static check is set up for their stack and that the walk carries more of the load.

Last checked: 2026-11-25
