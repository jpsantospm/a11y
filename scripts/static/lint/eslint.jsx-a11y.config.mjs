// Ready-to-merge ESLint flat-config snippet: eslint-plugin-jsx-a11y, `strict` preset.
// Install: npm i -D eslint-plugin-jsx-a11y
// Merge into your eslint.config.js:
//   import a11y from './path/to/this-file';   // or paste the object below
//   export default [ ...yourConfig, a11y ];
import jsxA11y from 'eslint-plugin-jsx-a11y';

export default {
  ...jsxA11y.flatConfigs.strict,
  files: ['**/*.{jsx,tsx}'],
  settings: {
    'jsx-a11y': {
      // The prop your design system uses to switch the rendered element (e.g. `as`, `component`).
      polymorphicPropName: 'as',
      // Map design-system wrappers to the HTML element they render, so the rules see them.
      // TODO(setup): replace with the project's real components. Examples:
      components: {
        // Button: 'button',
        // Link: 'a',
        // TextField: 'input',
        // Image: 'img',
      },
    },
  },
};
