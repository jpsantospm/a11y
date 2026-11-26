# release

Manual assistive-technology pass before a release, plus the statement's review. Not offered on Light: say so in one line and stop. Done when each platform has a filled section and the dates are updated.

1. **Preconditions.** `walk` and the lint gate pass (or known failures are unchanged); if not, propose `walk` first. Ask: "Which release or build, and which flows changed?"
2. **Testers.** Ask here, not in setup: "Who tests on which platform?" Read `people.atTesters` and ask only for gaps; save the answers. Minimum: one desktop and one mobile reader chosen from the audience (default NVDA with Firefox or Chrome, and VoiceOver on iOS); guides in `references/manual/README.md`. The other two final guides (VoiceOver macOS, TalkBack) and the drafts (JAWS, Narrator, voice control) are added only when the audience or a contract asks. A simulated screen reader does not count.
3. **Fill `templates/manual-pass.md`**, one file per release with a section per platform, for the flows and states that changed (`project.languages.audit`); save as `<docs.dir>/manual-pass-<release>.md`; link each tool's guide. Remind: test accounts and data only; turn the reader off after.
4. **Collect.** The tester writes what they hear, not what they expected. Each failure becomes a finding (`references/findings.md`, evidence `manual`) in the **audit and `plan.md`**, closed there. **Never in `known-failures.json`**: the gate cannot reproduce a manual finding, so it would fail as stale.
5. **Statement** (Full; Middle only if one exists): update "Last reviewed" in the statement (`<docs.dir>/statement.md` and `docs.statement`; `project.languages.statement`) and the lines that changed. Change conformance text or known gaps only for what the pass showed.
6. **Log one line** in `ACCESSIBILITY.md`: date, release, tools and platforms, open required findings (manual ones count as open).
7. **Show the file list, wait for OK, write.** Committed: the manual-pass file, the audit and plan, the statement (Full), `ACCESSIBILITY.md`.
