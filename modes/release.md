# release

Manual assistive-technology pass before a release, plus the statement's review date. Not offered on Light: say so in one line and stop. Done when each tester has a filled pass and the dates are updated.

1. **Preconditions.** `walk` and the lint gate pass (or known failures are unchanged); if not, propose `walk` first. Ask: "Which release or build, and which flows changed?"
2. **Testers.** Read `people.atTesters`; ask "Who tests on which platform?" for gaps. Minimum set and guides: `references/manual/README.md`. Add JAWS, Narrator or voice control only if the audience or a contract asks. A simulated screen reader does not count.
3. **Fill `templates/manual-pass.md`**, one copy per tester and platform, for the flows and states that changed (`project.languages.audit`); save as `<docs.dir>/manual-pass-<release>-<platform>.md`; link the tool's guide. Remind: test accounts and data only; turn the reader off after.
4. **Collect.** The tester writes what they hear, not what they expected. Each failure becomes a finding (`references/findings.md`, evidence `browser`), added to the audit; if blocking, to known-failures with a ticket.
5. **Statement** (Full only; Middle has no statement): update "Last reviewed" in `docs.statement` (`templates/statement.md`, `project.languages.statement`). Change conformance text or known gaps only for what the pass showed.
6. **Log one line** in `ACCESSIBILITY.md`: date, release, tools and platforms, open required findings.
7. **Show the file list, wait for OK, write.** Committed: manual-pass files, statement (Full), `ACCESSIBILITY.md`.
