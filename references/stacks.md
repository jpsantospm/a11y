# Static checks per stack

**Do this:** recommend one a11y linter for the project's stack, install it per the tool's own docs, and run it in the gate with its own config file. Setup proposes it; the person agrees; the agent installs it.

**If you don't:** the gate has no source-level layer. It still runs the walk (axe, dialogs, the rendered HTML), and the audit says "no lint gate for this stack".

Lint reads source, not the page. It misses contrast, focus order, reflow and what a screen reader says (`findings.md`). The kit pairs it with the walk and a manual pass.

## How the gate uses lint

- The gate reads two report formats: ESLint JSON and html-validate JSON (`gate.mjs --lint <report>`, repeatable; the format is detected from the content).
- A lint **error** is a `required` finding, a **warning** is `recommended` (`findings.md`). Only `required` fails the gate.
- Config: `stack.lint` = `{ tool: "eslint" | "html-validate" | "none", config, command }`. `command` is what CI runs to produce the report.
- Rendered HTML (the walk lints each scan with html-validate) needs no setup, and covers every stack.

## Gate-only config

Put the a11y rules in their **own config file**, run only by the gate (`eslint -c eslint.a11y.config.mjs`). The project's normal lint then stays green, and the ratchet (known failures) starts from what the file finds. Optionally add the same rules **as warnings** to the main config, so editors show them.

Copy the example into the project; importing it from the kit folder fails (`ERR_MODULE_NOT_FOUND`).

```js
// eslint.a11y.config.mjs: run only by the a11y gate (React, flat config)
import jsxA11y from 'eslint-plugin-jsx-a11y';
// For TypeScript, add the same parser as the main config under languageOptions.
export default [
  {
    ...jsxA11y.flatConfigs.strict,
    files: ['**/*.{js,jsx,ts,tsx}'],
    settings: { 'jsx-a11y': { components: { Button: 'button', Link: 'a' } } }, // design-system wrappers
  },
];
```

Command: `npx eslint -c eslint.a11y.config.mjs -f json -o eslint-report.json .`. Legacy ESLint 8 (`.eslintrc`): a second file `.eslintrc.a11y.json` run with `--no-eslintrc -c`.

**Check once, at setup, that the rules are active:** `npx eslint -c eslint.a11y.config.mjs --print-config <a source file>` lists the plugin's rules. No rules listed means the gate reads an empty report and passes for nothing: fix the config first.

## Stacks

Last checked for each: 2026-11-25. Tool versions are in each tool's own docs.

### React (`react`)

- **Linter:** [`eslint-plugin-jsx-a11y`](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y), `strict` preset (example above). Map design-system wrappers under `settings['jsx-a11y'].components`; leave vendored component folders to the walk.
- **Editor:** the ESLint extension ([VS Code](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint); JetBrains has ESLint built in).

### Vue (`vue`)

- **Linter:** [`eslint-plugin-vuejs-accessibility`](https://github.com/vue-a11y/eslint-plugin-vuejs-accessibility), its `flat/recommended` config (present in v2.6.3), in a gate-only ESLint config as above.
- **Editor:** the ESLint extension.

### Angular (`angular`)

- **Linter:** [`angular-eslint`](https://github.com/angular-eslint/angular-eslint) template accessibility rules (flat-config preset `angular.configs.templateAccessibility`, named `angular-eslint/template-accessibility`: alt text, labels, click-and-key pairs, valid ARIA and more), run on `**/*.html` templates in a gate-only config. Optional second reader: [html-validate](https://html-validate.org/) with [html-validate-angular](https://www.npmjs.com/package/html-validate-angular).
- **Editor:** the ESLint extension.

### Svelte (`svelte`)

- **Linter:** the compiler's own [`a11y_*` warnings](https://github.com/sveltejs/svelte/blob/main/packages/svelte/messages/compile-warnings/a11y.md), turned into ESLint output by [`svelte/valid-compile`](https://sveltejs.github.io/eslint-plugin-svelte/rules/valid-compile/) from `eslint-plugin-svelte`. That rule has no a11y rules of its own: it only reports the compiler's.
- **Editor:** the ESLint extension plus the Svelte extension, which show the compiler warnings.

### Plain HTML/CSS/JS (`vanilla`)

- **Linter:** [html-validate](https://html-validate.org/) with its Accessibility rule group ([rule list](https://html-validate.org/rules/)). No ESLint, no `package.json` needed: `npx --yes html-validate -f json <folder> > html-validate-report.json`. Config in `stack.lint`: `{ "tool": "html-validate", ... }`.
- **Editor:** html-validate has an editor extension (see its docs); the ESLint extension adds nothing here.
- **Serve for the walk:** `npx --yes serve <folder> -l <port>`; no mock backend, no project install in CI.

### PHP (`php`)

Server-rendered pages: the walk saves the rendered HTML and html-validate lints it with html-validate's own `html-validate:a11y` preset plus `heading-level` as a warning, through the same ratchet. That is the gate's source layer for every PHP framework.

- **Hybrid by default.** The kit's npm side lives in `tools/a11y/` with its own `package.json`; the PHP project root stays PHP-only. If the team cannot add Node, `npx --yes` with no `package.json`, or the [Playwright Docker image](https://playwright.dev/docs/docker), runs the same walk.
- **Native extras (add-ons, not the gate):**
  - [Pest 4 browser testing](https://pestphp.com/docs/browser-testing): `assertNoAccessibilityIssues()`, if the project already uses Pest.
  - [`fortephp/sheath`](https://packagist.org/packages/fortephp/sheath) for Blade templates: try it first; its output format is not verified by the kit, so the gate does not read it yet.
  - [`nielsdeblaauw/twigcs-a11y`](https://packagist.org/packages/nielsdeblaauw/twigcs-a11y) for Twig: last release 0.3.0, February 2022.
- **WordPress:** the walk on a local `wp-env` site; the "Accessibility Ready" theme tag needs a manual review (to verify: [theme handbook](https://make.wordpress.org/themes/handbook/review/accessibility/)).
- **Drupal:** the walk on a local site; [Editoria11y](https://www.drupal.org/project/editoria11y) (in the `drupal_cms_accessibility_tools` package) checks authored content, not templates.
- **Laravel:** Pest 4 if present, sheath for Blade, `npx` walk otherwise.
- **Symfony:** twigcs-a11y for Twig, Panther or Playwright for the walk.

## Editors, in `ACCESSIBILITY.md` only

The ESLint extension (above) and the [Deque axe Linter](https://marketplace.visualstudio.com/items?itemName=deque-systems.vscode-axe-linter) for VS Code (a free VS Code extension; Deque's own, proprietary). The kit does not depend on either.

## Not proposed

| Tool | Why |
|---|---|
| stylelint-a11y | Last npm release February 2020 (peer: stylelint ≤ 13) |
| codelyzer | Last npm release May 2021 (needs TSLint and Angular ≤ 12) |
| webhint | The kit found its static setup unreliable (its own finding, not from the tool's docs) |
| pa11y-ci | LGPL-3.0; HTML_CodeSniffer by default (axe-core is an option); runs in a browser against URLs, not a source linter |
| Deque axe Linter CLI and API | Need an API key from Deque (free trial; pricing: to verify at [deque.com](https://www.deque.com/axe/devtools/linter/)) |

Last checked: 2026-11-25
