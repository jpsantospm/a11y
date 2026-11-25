# audit

Needs `a11y.config.json`. Done when the audit, the plan and `ACCESSIBILITY.md` are written (on Full, also a draft statement) and the person knows the first walk chunk.

1. **Re-check the config.** Run `node <skill>/scripts/static/validate-config.mjs`. If `triage.decidedOn` is over 12 months old, ask for a one-line confirm of the triage answers. Full and Middle: warn if a law file for a project market has `Last checked` over 6 months old.
2. **Order the flows.** `priority: main` first, then by how many people use them and whether they block a task. Ask only if the config gives no clue: "Which of these must work first?"
3. **Static pass.** Run `stack.lint.command` to get the lint report and read it as findings (`evidence: "code"`; error → `required`, warning → `recommended`, per `references/findings.md`). Also read the references for what to look for in source (`references/static-checks.md`, `references/html-css.md`, `references/common-spa-failures.md`). No lint set up: say so.
4. **Propose walk chunks:** one or more flows each, main flows first, sized for one sitting. Ask: "Walk chunk 1 now?" The person picks; the walk itself is `walk` mode (`references/audit-flows.md` says what a walk covers). **Only if the audit finds real-time video** (calls, live video chat), link `references/audit-video-calls.md` and `references/rtt-vs-captions.md`; otherwise leave them out.
5. **Fill the files** (audit in `project.languages.audit`, proposal in `project.languages.proposal`):
   - `templates/audit.md` → `<docs.dir>/audit-<YYYY-MM-DD>.md`. TL;DR on top: **Compliant?** one of *not compliant* / *partially compliant* / *not claimed* (a source-only audit, no walk yet, is "not claimed"); what non-compliance can entail on this track; what first. No Block/Approve verdict: that belongs to `check`. Findings by severity with the Evidence column (`browser` / `code` / `mock-data` / `manual`; `references/findings.md`); a finding entered by a person is `manual` and stays here and in the plan. Full: § 4 legal checklist from `references/law/` (EN 301 549 status: `references/en-301-549.md`). Middle: the single contracts-and-tenders line, and ask "Does any contract or tender ask for an accessibility statement?"; draft one only if yes. Light: no § 4, keep the staff-accommodation line.
   - `templates/plan.md` → `<docs.dir>/plan.md`: chunks; backlog with dates (not on Light).
   - **Statement, Full (and Middle on yes):** ask "Is there a statement page already? Where?" (`docs.statement`, optional). Draft `templates/statement.md` → `<docs.dir>/statement.md` from the template, the findings and the law file for each market: partially conformant, walked flows only, a feedback contact, the enforcement procedure; translate to `project.languages.statement`. Suggest a page such as `/accessibility` in the product; publishing it is a normal product change for the team.
   - Full or Middle, when someone must decide or fund the work: offer `templates/proposal.md` and `templates/questions.md` (business and legal questions only). Drafts; the a11y decider reviews before they go anywhere.
6. **Update `ACCESSIBILITY.md`:** state today, known gaps, last reviewed.
7. **Show the file list (path, committed), wait for OK**, then write.

End by saying what was and was not covered; automation finds only part of the problem (`references/findings.md`). Next step: `walk <chunk 1>`.
