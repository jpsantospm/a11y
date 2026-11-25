<!--
Filled by: `gate` (offers to add these lines to the project's UI checklist or PR template).
Config fields: gate.ci, docs.dir, docs.statement, flows, widths.
Track: Full = all lines. Middle = drop the statement line. Light = keep the first five lines only.
-->
# Accessibility: definition of done for a UI change

Add these lines to the project's UI checklist. Tick each, or write why it does not apply.

- [ ] **Focus returns.** After a dialog, menu or popover closes, focus goes back to what opened it; focus is never lost or trapped.
- [ ] **Status is announced.** Loading, success, error and other changes without a page load are announced to a screen reader.
- [ ] **320px.** Works at 320px width with no sideways scrolling and no lost content (also 200% zoom).
- [ ] **Page title.** Every new or changed page or screen has a unique, meaningful title.
- [ ] **Author checked with a screen reader.** The author went through the change with a screen reader (or says what stopped them). Automated checks are not enough.
- [ ] **New flow added to the config.** A new or changed flow is in `a11y.config.json` with at least one `scan`, so the walk and the gate cover it.
- [ ] **Does this change the statement?** If the change closes or opens a known gap, or adds or removes an accessibility feature, `{{docs.statement}}` and `ACCESSIBILITY.md` are updated in this pull request. Answer yes or no.
