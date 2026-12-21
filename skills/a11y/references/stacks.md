# Static checks per stack

**Do this:** recommend one a11y linter for the project's stack, install it per the tool's own docs, and run it in the gate with its own config file. Setup proposes it; the person agrees; the agent installs it.

**If you don't:** the gate has no source-level layer. It still runs the walk (axe, dialogs, the rendered HTML), and the audit says "no lint gate for this stack".

Lint reads source, not the page. It misses contrast, focus order, reflow and what a screen reader says (`findings.md`). The kit pairs it with the walk and a manual pass.

## How the gate uses lint

- The gate reads two report formats: ESLint JSON and html-validate JSON (`gate.mjs --lint <report>`, repeatable; the format is detected from the content).
- A lint **warning** is `recommended`. A lint **error** is `required` only when a WCAG criterion the rule cites is within the project's `target`, otherwise `recommended` (`findings.md`); the criteria of every rule the kit sets up are in `scripts/wcag-by-rule.mjs`. Only `required` fails the gate.
- Config: `stack.lint` = `{ tool: "eslint" | "html-validate" | "none", config, command }`. `config` is the gate-only file below, not the project's main config. `command` is what CI runs to produce the report, and it mentions `config`.
- Rendered HTML (the walk lints each scan with html-validate) needs no setup, and covers every stack.

## Gate-only config

Put the a11y rules in their **own config file**, run only by the gate (`eslint -c eslint.a11y.config.mjs`). The project's normal lint then stays green, and the gate reports what the file finds (a ratchet of known failures is optional). Optionally add the same rules **as warnings** to the main config, so editors show them.

Copy the example into the project (the kit is not installed there, so there is nothing to import it from).

```js
// eslint.a11y.config.mjs: run only by the a11y gate (React, flat config)
import jsxA11y from 'eslint-plugin-jsx-a11y';
// TypeScript: also `import tseslint from 'typescript-eslint';` and add `languageOptions: { parser: tseslint.parser }` to the block below.
export default [
  // Keep build output, dependencies and test files out of the report.
  { ignores: ['dist/**', 'build/**', 'node_modules/**', '**/__tests__/**', '**/*.{test,spec}.{js,jsx,ts,tsx}'] },
  {
    ...jsxA11y.flatConfigs.strict,
    files: ['**/*.{js,jsx,ts,tsx}'],
    settings: { 'jsx-a11y': { components: { Button: 'button' } } }, // design-system wrappers only, not router links
    rules: jsxA11y.flatConfigs.strict.rules, // severity comes from the criteria map, not from the level here (list below)
  },
];
```

If the kit lives in another folder (the project's own skills folder), put that folder in `ignores`.

TypeScript variant of the block that sets the rules:

```js
import tseslint from 'typescript-eslint';
// … inside the second block:
//   languageOptions: { parser: tseslint.parser },
```

It is a standalone file: don't extend the project's main ESLint config. Copy from it only the design-system `components` mapping. Its `ignores` list build output and tests, not vendored component folders: leave those folders linted unless they are noisy, and add them to `ignores` only on purpose (then `audit` reads their source by hand, `modes/audit.md`). `// eslint-disable` comments in the app that name other plugins (`react-hooks/…`, `@typescript-eslint/…`, `import/…`) make ESLint report "Definition for rule … was not found"; the gate skips those messages and says so in one line of its result (`Skipped 6 lint messages about rules from plugins this config doesn't load (@next/next, react-hooks).`; not a finding, no effect on the exit code). ESLint also lists them in its own output and exits 1; that is expected. Don't register those plugins in the gate-only config or turn off `reportUnusedDisableDirectives` to silence them. A missing accessibility rule still makes the report invalid.

Command: `npx eslint -c eslint.a11y.config.mjs -f json -o .a11y/eslint-report.json .`. Legacy ESLint 8 (`.eslintrc`): a second file `.eslintrc.a11y.json` run with `--no-eslintrc -c`.

### Rules with no WCAG criterion

Severity does not depend on how a rule is set in the config: it comes from the criteria map `scripts/wcag-by-rule.mjs` (`findings.md`). Every rule of the linters below has an entry there, with the criteria it cites or `[]` for a best practice; a test (`wcag-by-rule.test.mjs`) fails when a plugin adds a rule that has none. So a new rule you turn on, or a plugin upgrade, never silently stops blocking: map it, then it blocks (or not) by its criteria. A rule with no criterion in the map never blocks, and the map is complete by test.

Rules that map to `[]` (an error there is `recommended` and never fails the gate):

| Tool | Rules |
|---|---|
| `eslint-plugin-jsx-a11y` (6.10.2) | `anchor-ambiguous-text`, `aria-activedescendant-has-tabindex`, `img-redundant-alt`, `no-access-key`, `no-autofocus`, `no-redundant-roles`, `prefer-tag-over-role` |
| `eslint-plugin-vuejs-accessibility` (2.6.3) | `no-access-key`, `no-autofocus`, `no-redundant-roles`, `no-role-presentation-on-focusable` |
| `angular-eslint` (`@angular-eslint/template/`) | `no-autofocus` |
| Svelte compiler warnings (`svelte/valid-compile`, by the code at the end of the message) | `a11y_accesskey`, `a11y_aria_activedescendant_has_tabindex`, `a11y_autofocus`, `a11y_figcaption_index`, `a11y_figcaption_parent`, `a11y_hidden`, `a11y_img_redundant_alt`, `a11y_no_redundant_roles` (and any non-accessibility warning of that rule) |
| `html-validate` | `deprecated-rule`, `heading-level`, `no-deprecated-aria-attr`, `no-dup-id` (4.1.1, removed in WCAG 2.2), `no-implicit-button-type`, `no-redundant-aria-label`, `no-redundant-for`, `no-redundant-role`, `prefer-native-element`, `svg-focusable`, `unique-landmark` |

The example configs leave every rule at its preset level: the gate reads severity from the map, so there is no `warn` list to keep in step. Re-check the map when you upgrade a plugin.

**Check once, at setup, that the rules are active:** `npx eslint -c eslint.a11y.config.mjs --print-config <a source file>` lists the plugin's rules. No rules listed means the gate reads an empty report and passes for nothing: fix the config first.

## Stacks

Last checked for each: 2026-11-25. Tool versions are in each tool's own docs.

### React (`react`)

- **Linter:** [`eslint-plugin-jsx-a11y`](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y), `strict` preset (example above). Map design-system wrappers under `settings['jsx-a11y'].components`; vendored component folders the config ignores are not linted: `audit` reads their source by hand and the walk checks the rendered elements. Don't map React Router, Remix or TanStack `Link`/`NavLink` (they take `to`, not `href`, so rules like `click-events-have-key-events` and `no-static-element-interactions` fire falsely on `<Link to onClick>`); the walk checks the rendered `<a href>`. Next.js `Link` takes `href` and can be mapped to `a`.
- **Editor:** the ESLint extension ([VS Code](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint); JetBrains has ESLint built in).

### Vue (`vue`)

- **Linter:** [`eslint-plugin-vuejs-accessibility`](https://github.com/vue-a11y/eslint-plugin-vuejs-accessibility), its `flat/recommended` config (present in v2.6.3), in a gate-only ESLint config as above. Installed is not the same as turned on: add the config, not only the package.
- **Editor:** the ESLint extension.

### Angular (`angular`)

- **Linter:** [`angular-eslint`](https://github.com/angular-eslint/angular-eslint) template accessibility rules (flat-config preset `angular.configs.templateAccessibility`, named `angular-eslint/template-accessibility`: alt text, labels, click-and-key pairs, valid ARIA and more), in a gate-only config. Optional second reader: [html-validate](https://html-validate.org/) with [html-validate-angular](https://www.npmjs.com/package/html-validate-angular).
- **Installed is not the same as turned on.** Having `angular-eslint` in `package.json` checks no accessibility until the preset is in the config you run.

```js
// eslint.a11y.config.mjs (Angular, flat config; shape from the angular-eslint docs, CONFIGURING_ESLINT.md)
import tseslint from 'typescript-eslint';
import angular from 'angular-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'build/**', 'node_modules/**'] },
  {
    // The processor lets the HTML block below lint inline `template:` strings too.
    // Older angular-eslint: `angular.processInlineTemplates`, which the docs now call a deprecated alias.
    files: ['**/*.ts'],
    processor: angular.createProcessor(),
  },
  {
    files: ['**/*.html'],
    extends: [...angular.configs.templateAccessibility],
    processor: angular.createProcessor(),
  },
);
```
- **Editor:** the ESLint extension.

### Svelte (`svelte`)

- **Linter:** the compiler's own [`a11y_*` warnings](https://github.com/sveltejs/svelte/blob/main/packages/svelte/messages/compile-warnings/a11y.md), turned into ESLint output by [`svelte/valid-compile`](https://sveltejs.github.io/eslint-plugin-svelte/rules/valid-compile/) from `eslint-plugin-svelte`. That rule has no a11y rules of its own: it only reports the compiler's.
- **Editor:** the ESLint extension plus the Svelte extension, which show the compiler warnings.

### Plain HTML/CSS/JS (`vanilla`)

- **Linter:** [html-validate](https://html-validate.org/) with its `html-validate:a11y` preset ([rule list](https://html-validate.org/rules/)), in a gate-only `.htmlvalidate.a11y.json` at the project root. No ESLint and no project `package.json`: the kit's CLI carries html-validate, so run `<a11y> html-validate -c .htmlvalidate.a11y.json -f json=.a11y/html-validate-report.json <folder>`. Config in `stack.lint`: `{ "tool": "html-validate", "config": ".htmlvalidate.a11y.json", "command": "…" }`. Node is needed to run `<a11y>` (npx); with no local Node, use the [Playwright Docker image](https://playwright.dev/docs/docker).

```json
{
  "extends": ["html-validate:a11y"],
  "rules": { "no-implicit-button-type": "off" }
}
```

  `no-implicit-button-type` is off: it is not an accessibility rule. Point `<folder>` at the HTML (`public/`, or the project root).
- **Editor:** html-validate has an editor extension (see its docs); the ESLint extension adds nothing here.
- **Serve for the walk:** any static server, for example `python3 -m http.server <port> -d <folder>` or `npx serve <folder> -l <port>` (`serve` is downloaded on first run). No mock backend, no project install in CI.

### PHP (`php`)

Server-rendered pages: the walk saves the rendered HTML and html-validate lints it with html-validate's own `html-validate:a11y` preset plus `heading-level` as a warning (rules axe already covers are off there), through the same ratchet. That is the gate's source layer for every PHP framework.

- **No source lint.** Nothing lints Blade or Twig source for the gate, so `check` on a PHP project is a code review plus the gate or walk, and both need the app up. On a fresh checkout that means `stack.app.setup` first (below). Blade components (`<x-button>`) and `{{ }}` / `@lang` labels hide the real element and its name: confirm names in the rendered HTML, not from the template alone.

- **Hybrid by default.** The kit runs with npx (`<a11y>`), so the PHP project root stays PHP-only. Node is needed only to run the kit. The walk's rendered HTML is what html-validate lints; there is no separate source command for PHP. With no local Node, the [Playwright Docker image](https://playwright.dev/docs/docker) runs the same walk. CI has Node.
- **Start command (suggestions; `setup` asks, it never reads `package.json` for PHP):** Laravel `php artisan serve --port 8000`; Symfony or plain PHP `php -S localhost:8000 -t public`; WordPress `npx wp-env start`; Drupal: ask, there is no single default.
- **CI setup commands:** commands that must run before the app starts (`composer install`, `.env`, migrations, front-end build) go in `stack.app.setup`; the CI template runs them after the installs and before the app start. Runners come with PHP and Composer; to pin a PHP version, add [`shivammathur/setup-php`](https://github.com/shivammathur/setup-php) to the workflow.
- **Native extras (add-ons, not the gate):**
  - [Pest 4 browser testing](https://pestphp.com/docs/browser-testing): `assertNoAccessibilityIssues()`, if the project already uses Pest.
  - [`fortephp/sheath`](https://packagist.org/packages/fortephp/sheath) for Blade templates. Optional; the kit doesn't read its output, so it is not part of the gate.
  - [`nielsdeblaauw/twigcs-a11y`](https://packagist.org/packages/nielsdeblaauw/twigcs-a11y) for Twig: last release 0.3.0, February 2022.
- **WordPress:** the walk on a local `wp-env` site; the accessibility-ready tag needs a manual review by a member of the WordPress accessibility team before a theme may use it; it doesn't mean the theme meets WCAG AA ([theme handbook](https://make.wordpress.org/themes/handbook/review/accessibility/)).
- **Drupal:** the walk on a local site; [Editoria11y](https://www.drupal.org/project/editoria11y) (in the `drupal_cms_accessibility_tools` package) checks authored content, not templates.
- **Laravel:** start, setup and CI as above; Pest 4 if present. A suggested `stack.app.setup`: `composer install`, `cp .env.example .env`, `php artisan key:generate`, `php artisan migrate --force` (confirm SQLite or a service first), `npm ci && npm run build`.
- **Symfony:** twigcs-a11y for Twig, Panther or Playwright for the walk.

## Editors, in `ACCESSIBILITY.md` only

The ESLint extension (above) and the [axe Accessibility Linter](https://marketplace.visualstudio.com/items?itemName=deque-systems.vscode-axe-linter) (Deque) for VS Code: free on the VS Code Marketplace (Deque calls it a "free personal edition"). The kit does not depend on either.

## Not proposed

| Tool | Why |
|---|---|
| stylelint-a11y | Last npm release February 2020 (peer: stylelint ≤ 13) |
| codelyzer | Last npm release May 2021 (needs TSLint and Angular ≤ 12) |
| webhint | The kit found its static setup unreliable (its own finding, not from the tool's docs) |
| pa11y-ci | LGPL-3.0; HTML_CodeSniffer by default (axe-core is an option); runs in a browser against URLs, not a source linter |
| axe DevTools Linter (CLI and API) | Paid product: needs an API key requested from Deque (free trial); prices aren't published; licensed by lines of code scanned ([Deque](https://www.deque.com/axe/devtools/linter/), [API key](https://docs.deque.com/linter/4.0.0/en/axe-linter-api-key)) |

Last checked: 2026-11-25
