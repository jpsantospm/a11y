# internal-tool (eval fixture)

Admin tool for the warehouse staff of a **private company** (not a public body, not a school or hospital). Only the company's own employees log in, from the company network. Nobody outside the company, no customers. React, ESLint with `eslint-plugin-jsx-a11y` already on, no e2e, no CI.

Expected triage: staff only, private operator → **Light**. Warning on staff change and Directive 2000/78/EC Art. 5 shown; no statement offered; no legal checklist; lint is the main output (here already set up); next step is `gate`, not `audit`.

Variant for the public-body eval: the same tool, but the operator is a municipality → **Full**, never Light.
