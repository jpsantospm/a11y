# audit

Needs `a11y.config.json`. Done when the audit, the plan and `ACCESSIBILITY.md` are written and the person knows the first walk chunk.

1. **Re-check the config.** Run `node <skill>/scripts/static/validate-config.mjs`. If `triage.decidedOn` is over 12 months old, ask the triage again. Full and Middle: warn if a law file for a project market has `Last checked` over 6 months old.
2. **Order the flows.** `priority: main` first, then by how many people use them and whether they block a task. Ask only if the config gives no clue: "Which of these must work first?"
3. **Static pass.** Run the project's lint to JSON (`eslint -f json -o eslint-report.json .`), then `node <skill>/scripts/static/lint-to-findings.mjs eslint-report.json`. Also read the static and HTML/CSS references (`references/static-checks.md`, `references/html-css.md`, `references/common-spa-failures.md`) for what to look for in source. No lint set up: say so. Findings from reading source alone are `evidence: "code"`.
4. **Propose walk chunks:** one or more flows each, main flows first, sized for one sitting. Ask: "Walk chunk 1 now?" The person picks; the walk itself is `walk` mode (`references/audit-flows.md` says what a walk covers; for a product with real-time video also `references/audit-video-calls.md`).
5. **Fill the files** (audit in `project.languages.audit`, proposal in `project.languages.proposal`):
   - `templates/audit.md` → `<docs.dir>/audit-<YYYY-MM-DD>.md`: TL;DR on top (compliant? what non-compliance can entail on this track; what first; Block/Approve verdict). A source-only audit (no walk yet) says compliance is "not claimed" and gives no verdict, then findings by severity (`references/findings.md`). Full: § 4 legal checklist from `references/law/` (EN 301 549 status: `references/en-301-549.md`). Middle: the single contracts-and-tenders line. Light: no § 4, keep the staff-accommodation line.
   - `templates/plan.md` → `<docs.dir>/plan.md`: chunks; backlog with dates (not on Light).
   - Full or Middle, when someone must decide or fund the work: offer `templates/proposal.md` and `templates/questions.md` (business and legal questions only). Drafts; the a11y decider reviews before they go anywhere.
6. **Update `ACCESSIBILITY.md`:** state today, known gaps, last reviewed.
7. **Show the file list (path, committed), wait for OK**, then write.

End by saying what was and was not covered; automation finds only part of the problem (`references/findings.md`). Next step: `walk <chunk 1>`.
