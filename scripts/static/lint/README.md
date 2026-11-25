# Lint snippet

`eslint.jsx-a11y.config.mjs` is the `strict` preset of `eslint-plugin-jsx-a11y` for ESLint flat config. Setup lists it, and writes it only after the user says OK.

- **Component mapping.** Fill `settings['jsx-a11y'].components` with the project's design-system wrappers (`Button: 'button'`, `Link: 'a'`). Without it, the rules cannot see through them. `polymorphicPropName` is the prop that changes the element (`as`).
- **Vendored components** (copied-in UI libraries such as shadcn/ui or a local `ui/` folder) are not mapped by hand: the browser walk checks what they render instead.
- Run `eslint -f json -o eslint-report.json .` (the same command the gate and CI use), then `node scripts/static/lint-to-findings.mjs eslint-report.json` to get findings. An empty report (nothing linted) or one where the jsx-a11y plugin did not load makes the gate fail with exit code 2.
