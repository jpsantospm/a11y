# Lint snippet

`eslint.jsx-a11y.config.mjs` is the `strict` preset of `eslint-plugin-jsx-a11y` for ESLint flat config. Setup lists it, and writes it only after the user says OK.

- **Component mapping.** Fill `settings['jsx-a11y'].components` with the project's design-system wrappers (`Button: 'button'`, `Link: 'a'`). Without it, the rules cannot see through them. `polymorphicPropName` is the prop that changes the element (`as`).
- **Vendored components** (copied-in UI libraries such as shadcn/ui or a local `ui/` folder) are not mapped by hand: the browser walk checks what they render instead.
- Run `eslint -f json . > eslint.json`, then `node scripts/static/lint-to-findings.mjs eslint.json` to get findings.
