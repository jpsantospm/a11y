# fresh-vue (eval fixture)

A brand-new table-booking widget for the general public, offered in the EU. Vue, Cypress, ESLint with `eslint-plugin-vuejs-accessibility` already set up, no CI yet. **No seeded defects**: it is clean on purpose.

Expected: public, private → **Full**. Setup must not invent problems; lint is "already set up" (do not propose `jsx-a11y`, which is React-only); an audit finds nothing `required`; no known-failures file is created (the gate reports `FOUND: 0 …`, exit 0). No CI found: "Add CI now?" is asked once by `gate`, not by setup.
