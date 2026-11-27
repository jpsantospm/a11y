# walk

Walks flows in a real browser. Needs the config and the app running. Optional on Light (main flows only, if asked). Done when `findings.json` and `summary.md` exist for each walked flow and audit, plan and `ACCESSIBILITY.md` are updated.

What a walk covers and what stays manual: `references/audit-flows.md`; recurring failure patterns: `references/common-spa-failures.md`.

1. **Pick the chunk.** The person picks it (from `<docs.dir>/plan.md` or flow ids). Ask "Which chunk or flows?" if not given.
2. **Get the data ready, one batch per chunk.** Ask once for the whole chunk, listing every flow and what is missing for it (only what the config doesn't hold yet): "What state must the account be in?" (`flows[].data`: a mock state or a seed) and "Which environment variables hold the test login?" (names only, never values; the walk fails early and names any that are unset). A flow that needs a signed-in account names a setup flow in `after` (for example `sign-in`): it runs once per width and its login is reused, and flows sharing an `after` share its answers, so ask them once. If the app is not running, ask: "Start it with `<stack.app.start>`?" Note the PID of what you start and stop only that process when done, never by name. With a mock backend, pass `--evidence mock-data`. Write the answers into the config (list, wait for OK).
3. **Run:**
   `node <skill>/scripts/walk/run.mjs --config a11y.config.json --flow <id>[,<id>] [--widths 320,1280] [--evidence mock-data]`
   Raw output goes to `<docs.rawOutput>/<YYYY-MM-DD>/<flow>/`; confirm that folder is git-ignored, else add it to `.gitignore` (list it, wait for OK). Before each scan the walk waits for the page to settle; a step or flow can limit its `widths`. A flow that fails keeps its findings and records its error in `summary.md`, and the other flows still run: report which failed and fix the steps or ask.
4. **Read the summary.** Report counts by severity, top items, what was skipped or not checked, and any flow that errored, in at most 8 lines. `mock-data` findings: recheck on real data.
5. **Verify before proposing fixes.** For each `required` finding: locate the node, check the tree and the keyboard (`references/findings.md` § Before fixing). `needs-human` items go to the person; no contrast ratios from screenshots.
6. **Update committed files** (list, wait for OK):
   - audit: add findings to § 2 and refresh the TL;DR counts (`project.languages.audit`);
   - `<docs.dir>/plan.md`: "Walked on"; set `flows[].walkedOn` in the config, re-run `validate-config.mjs`;
   - `ACCESSIBILITY.md`: state today, known gaps;
   - **statement** (Full; Middle only when a contract or tender asks, per `audit`): after the first walked chunk, if `<docs.dir>/statement.md` does not exist, ask "Is there a statement page already? Where?" (`docs.statement`, optional) and draft `templates/statement.md` → `<docs.dir>/statement.md` from the findings and the law file for each market: partially conformant, scoped to the flows walked so far, a feedback contact and reply time (`people.contact`, `people.replyTime`, left out if unset), the enforcement procedure (`project.languages.statement`). Later chunks refresh the flows, gaps and date. Suggest a page such as `/accessibility`; publishing it is a normal product change for the team.
7. **Next step:** the next chunk, the top `required` fixes, or `gate` if none exists yet.

Widths: the config's `widths` (default 320 and 1280). Reflow runs at 320 (else the narrowest width ≤ 400); zoom and text spacing at the widest width ≥ 1280. The summary names what was skipped. A locator that matches several elements fails: add `nth` or a more specific locator.
