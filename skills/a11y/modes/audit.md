# audit

Needs a person (`SKILL.md` Always, "No person in the loop"). Needs `a11y.config.json`. Done when `ACCESSIBILITY.md` is written (with `docs.findingsFiles`, the audit and plan too), the findings and TL;DR are in the reply, cards are offered (`references/tracker-cards.md`; a source-only audit, no walk yet, can offer them: `a11y cards` drafts them from the lint report) and the person knows the first walk chunk. The statement is drafted by `walk` after the first chunk.

1. **Re-check the config.** Run `<a11y> validate`. If it says `kit.commit` is missing, offer to add it (SKILL.md) and go on after the OK. If `triage.decidedOn` is over 12 months old, ask for a one-line confirm of the triage answers. Full and Middle: warn if a law file for a project market has `Last checked` over 6 months old. Middle, if `docs.statementRequired` is unset: ask "Does any contract or tender ask for an accessibility statement?" and save the answer there (after the OK, like other config writes); `walk` drafts a statement only if yes.
2. **Order the flows.** `priority: main` first, then by how many people use them and whether they block a task. Ask only if the config gives no clue: "Which of these must work first?"
3. **Static pass.** Run `stack.lint.command` (with `<a11y>` in it expanded using `kit.commit`, SKILL.md) to get the lint report and read it as findings (`evidence: "code"`; warning → `recommended`; error → `required` only when the rule maps to a WCAG criterion within the target, else `recommended`, per `references/findings.md`). Also read the references for what to look for in source (`references/static-checks.md`, `references/html-css.md`, `references/common-spa-failures.md`). Sort the output per `references/static-checks.md` ("Definition for rule … not found" from non-a11y `eslint-disable` comments is noise; a hit on a mapped component is checked against the rendered element; the rest is a finding with its WCAG SC). No lint set up: say so.
4. **Propose walk chunks:** one or more flows each, main flows first, sized for one sitting. Ask: "Walk chunk 1 now?" The person picks; the walk itself is `walk` mode (`references/audit-flows.md` says what a walk covers). **Only if the audit finds real-time video** (calls, live video chat), link `references/audit-video-calls.md` and `references/rtt-vs-captions.md`; otherwise leave them out.
5. **Fill the files** (`docs.findingsFiles` `true` only; otherwise give the TL;DR and findings below in the reply and skip the two files; audit in `project.languages.audit`, proposal in `project.languages.proposal`):
   - `templates/audit.md` → `<docs.dir>/audit-<YYYY-MM-DD>.md`. TL;DR on top: **Conformant?** one of *conformant* / *partially conformant* / *not conformant* / *not claimed* (§ Verdict) (a source-only audit, no walk yet, is "not claimed"); what non-conformance can entail on this track; what first. No Block/Approve verdict: that belongs to `check`. Findings by severity with the Evidence column (`browser` / `code` / `mock-data` / `manual`; `references/findings.md`); a finding entered by a person is `manual` and stays here and in the plan. Full: § 4 legal checklist from `references/law/` (EN 301 549 status: `references/en-301-549.md`). Middle: the single contracts-and-tenders line. Light: no § 4, keep the staff-accommodation line.
   - `templates/plan.md` → `<docs.dir>/plan.md`: chunks; backlog with dates (not on Light).
   - **No statement here.** `walk` drafts it after the first walked chunk (Full; Middle when a contract asks), because a statement needs walked flows.
6. **Update `ACCESSIBILITY.md`:** state today, known gaps, last reviewed.
7. **Show the file list (path, committed), wait for OK**, then write. Then offer the cards.

## Verdict

The **Conformant?** line uses the WCAG terms (*conformant*, *partially conformant*, *not conformant*) and changes as walks are done (`walk` points here). It, `ACCESSIBILITY.md` and the statement's known gaps read the latest walk results (`findings.json` under `docs.rawOutput`), `flows[].walkedOn` and the open required manual findings (the count in the release log line), never an audit file:

- **Not claimed:** source only, no flow walked.
- **Partially conformant, provisional:** some main flows walked, and required findings are open or main flows are still unwalked. Say which.
- **Partially conformant:** all main flows walked, required findings still open.
- **Conformant:** all main flows walked, no open required findings, manual checks done.
- **Not conformant:** a walked main flow cannot be completed with a keyboard or a screen reader, so that flow does not meet the target. WCAG's conformance requirements apply to full pages and to complete processes (a process conforms only if every step does), and a page conforms only if it satisfies all success criteria of the level (Understanding Conformance). Say which flow and which step.

Every verdict holds for the walked flows (the sample), not the whole site, unless every page and process in scope was walked: WCAG-EM says conformance claims cannot be made for whole websites from a sub-set of pages ([WCAG-EM 2.0](https://www.w3.org/TR/wcag-em-2/#context)).

End with one line: "Want a proposal and a list of business and legal questions for whoever decides or funds this? (`templates/proposal.md`, `templates/questions.md`)", written only on request and never on Light. End by saying what was and was not covered; automation finds only part of the problem (`references/findings.md`). Next step: `walk <chunk 1>`.
