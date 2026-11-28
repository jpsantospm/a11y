# audit

Needs `a11y.config.json`. Done when the audit, the plan and `ACCESSIBILITY.md` are written (those three, on every track) and the person knows the first walk chunk. The statement is drafted by `walk` after the first chunk.

1. **Re-check the config.** Run `node <skill>/scripts/static/validate-config.mjs`. If `triage.decidedOn` is over 12 months old, ask for a one-line confirm of the triage answers. Full and Middle: warn if a law file for a project market has `Last checked` over 6 months old.
2. **Order the flows.** `priority: main` first, then by how many people use them and whether they block a task. Ask only if the config gives no clue: "Which of these must work first?"
3. **Static pass.** Run `stack.lint.command` to get the lint report and read it as findings (`evidence: "code"`; error → `required`, warning → `recommended`, per `references/findings.md`). Also read the references for what to look for in source (`references/static-checks.md`, `references/html-css.md`, `references/common-spa-failures.md`). Sort the output per `references/static-checks.md` ("Definition for rule … not found" from non-a11y `eslint-disable` comments is noise; a hit on a mapped component is checked against the rendered element; the rest is a finding with its WCAG SC). No lint set up: say so.
4. **Propose walk chunks:** one or more flows each, main flows first, sized for one sitting. Ask: "Walk chunk 1 now?" The person picks; the walk itself is `walk` mode (`references/audit-flows.md` says what a walk covers). **Only if the audit finds real-time video** (calls, live video chat), link `references/audit-video-calls.md` and `references/rtt-vs-captions.md`; otherwise leave them out.
5. **Fill the files** (audit in `project.languages.audit`, proposal in `project.languages.proposal`):
   - `templates/audit.md` → `<docs.dir>/audit-<YYYY-MM-DD>.md`. TL;DR on top: **Compliant?** one of *compliant* / *partially compliant* / *not compliant* / *not claimed* (§ Verdict) (a source-only audit, no walk yet, is "not claimed"); what non-compliance can entail on this track; what first. No Block/Approve verdict: that belongs to `check`. Findings by severity with the Evidence column (`browser` / `code` / `mock-data` / `manual`; `references/findings.md`); a finding entered by a person is `manual` and stays here and in the plan. Full: § 4 legal checklist from `references/law/` (EN 301 549 status: `references/en-301-549.md`). Middle: the single contracts-and-tenders line, and ask "Does any contract or tender ask for an accessibility statement?"; record the answer so `walk` drafts one only if yes. Light: no § 4, keep the staff-accommodation line.
   - `templates/plan.md` → `<docs.dir>/plan.md`: chunks; backlog with dates (not on Light).
   - **No statement here.** `walk` drafts it after the first walked chunk (Full; Middle when a contract asks), because a statement needs walked flows.
6. **Update `ACCESSIBILITY.md`:** state today, known gaps, last reviewed.
7. **Show the file list (path, committed), wait for OK**, then write.

## Verdict

The **Compliant?** line uses the audit template's terms and changes as walks are done (`walk` points here):

- **Not claimed:** source only, no flow walked.
- **Partially compliant, provisional:** some main flows walked, and required findings are open or main flows are still unwalked. Say which.
- **Partially compliant:** all main flows walked, required findings still open.
- **Compliant:** all main flows walked, no open required findings, manual checks done.
- **Not compliant:** walked flows fail the target outright. Say which.

End with one line: "Want a proposal and a list of business and legal questions for whoever decides or funds this? (`templates/proposal.md`, `templates/questions.md`)", written only on request and never on Light. End by saying what was and was not covered; automation finds only part of the problem (`references/findings.md`). Next step: `walk <chunk 1>`.
