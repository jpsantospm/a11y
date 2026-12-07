# Forms

**Do this:** every field has a visible label, errors say what is wrong and how to fix it, and the error is announced and tied to its field.

**If you don't:** people using screen readers, voice control or magnification cannot complete the form.

- **Labels** (1.3.1, 3.3.2, 2.5.3, 4.1.2): a real `<label for>`; placeholder is not a label. Accessible name starts with the visible text ([how the name is computed](https://www.w3.org/TR/accname-1.2/)). 2.5.3 applies only when a visible text label exists; a control with none (an icon button) fails 4.1.2, plus 1.1.1 for the icon, not 2.5.3.
- **Hints and format:** visible text linked by `aria-describedby`, not placeholder only.
- **Required:** say it in text; `required` or `aria-required`.
- **Errors** (3.3.1, 3.3.3): text, not colour alone; `aria-invalid="true"` and `aria-describedby` on the field; on submit move focus to the first error or to an error summary linking to the fields; announce once.
- **Prevention** (3.3.4): for legal, financial or data-changing submissions, allow review, confirm or undo.
- **Autocomplete** (1.3.5): `autocomplete` tokens on personal-data fields. A field where the user types their own email, name, phone or address without its token fails 1.3.5 (`required` at AA); when the label or placeholder makes the purpose plain, don't hedge.
- **Redundant entry** (3.3.7): do not ask again for what was already entered in the same flow.
- **Authentication** (3.3.8): allow paste and password managers; no puzzle-only checks.
- **Disabled submit** (4.1.2): say why, or keep it enabled and explain on press.
- **Group related fields** with `fieldset` and `legend` (radio groups, addresses).
- **No change on focus or input** that moves the user unexpectedly (3.2.1, 3.2.2).

Sources: [WCAG 2.2: input assistance](https://www.w3.org/WAI/WCAG22/Understanding/#input-assistance) · [W3C forms tutorial](https://www.w3.org/WAI/tutorials/forms/)

Last checked: 2026-11-25
