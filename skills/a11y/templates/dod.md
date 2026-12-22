<!--
Filled by: `gate`, which writes this file into the project as `<docs.dir>/dod.md` and offers its lines for the project's UI checklist or PR template. This is the one source of the definition of done; `ACCESSIBILITY.md` § 4 links here; other files (the PR template, a checklist) may copy its lines or link here.
Config fields: gate.ci, docs.dir, docs.snapshots, docs.statement, flows, widths.
Track: Full = all lines. Middle = drop the statement line. Light = keep the first four lines only (no author screen-reader line).
-->
# Accessibility: definition of done for a UI change

Tick each line, or write why it does not apply. If the product has real-time communication (calls, live chat), also run a short screen-reader check on that change.

- [ ] **Focus returns.** After a dialog, menu or popover closes, focus goes back to what opened it; focus is never lost or trapped.
- [ ] **Status is announced.** Loading, success, error and other changes without a page load are announced to a screen reader.
- [ ] **320px.** Works at 320px width with no sideways scrolling and no lost content (also 200% zoom).
- [ ] **Page title.** Every new or changed page or screen has a unique, meaningful title.
- [ ] **Author checked with a screen reader.** The author went through the change with a screen reader (or says what stopped them). Automated checks are not enough.
- [ ] **Changed snapshot reviewed.** If an ARIA snapshot file changed (`<docs.snapshots>/…`), the change is in the PR diff and intended (a renamed button, a new landmark), not a side effect.
- [ ] **New flow added to the config.** A new or changed flow is in `a11y.config.json` with at least one `scan`, so the walk and the gate cover it.
- [ ] **Does this change the statement?** If the change closes or opens a known gap, or adds or removes an accessibility feature, {{With `docs.statementInRepo` false: "`ACCESSIBILITY.md` is updated in this pull request and the statement owner is told (`{{docs.statement}}`)". Otherwise: "`{{docs.statement}}` and `ACCESSIBILITY.md` are updated in this pull request"}}. Answer yes or no.
