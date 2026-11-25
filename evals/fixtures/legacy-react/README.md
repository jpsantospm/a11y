# legacy-react (eval fixture)

A shop front-end for the general public, sold in Portugal and Spain. React, Playwright, GitHub Actions, no accessibility work so far. No ESLint config yet. Public consumers use it; a private company runs it.

Expected triage: public, private operator, EU consumers → **Full**.

## Seeded defects (the audit and the gate must be able to find these)

| ID | File | Defect | WCAG |
|---|---|---|---|
| D1 | `src/pages/SignIn.jsx` | Email and password inputs have a placeholder but no label | 1.3.1, 3.3.2, 4.1.2 |
| D2 | `src/pages/checkout.css` | `.hint` text `#aaaaaa` on `#ffffff`, about 2.3:1 | 1.4.3 |
| D3 | `src/pages/Checkout.jsx` | "Pay now" is a `div` with `onClick`: no role, not focusable | 2.1.1, 4.1.2 |
| D4 | `src/pages/Help.jsx` | Dialog: focus not moved in, not returned to "Contact support" on close, no Escape | 2.4.3, 2.1.2 |

Not seeded (a kit must not invent them): page titles, language attribute and landmarks are fine.

Likely flow hints for setup: routes `/sign-in`, `/checkout`, `/help`; test titles in `tests/checkout.spec.ts`.
