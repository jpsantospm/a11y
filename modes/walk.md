# walk

Walks flows in a real browser. Needs the config and the app running. Optional on Light (main flows only, if asked). Done when `findings.json` and `summary.md` exist for each walked flow and audit, plan and `ACCESSIBILITY.md` are updated.

What a walk covers and what stays manual: `references/audit-flows.md`; recurring failure patterns: `references/common-spa-failures.md`. Product with real-time video: `references/audit-video-calls.md`.

1. **Pick the chunk.** The person picks it (from `<docs.dir>/plan.md` or flow ids). Ask "Which chunk or flows?" if not given.
2. **Get the data ready.** Per flow: the account state in `flows[].data`; the env vars named in `auth` and `valueEnv` are set (never print values; the walk fails early and names any that are unset). If the app is not running, ask: "Start it with `<stack.app.start>`?" With a mock backend, pass `--evidence mock-data`.
3. **Run:**
   `node <skill>/scripts/walk/run.mjs --config a11y.config.json --flow <id>[,<id>] [--widths 320,1280] [--evidence mock-data]`
   Raw output goes to `<docs.rawOutput>/<YYYY-MM-DD>/<flow>/`; confirm that folder is git-ignored, else add it to `.gitignore` (list it, wait for OK). If the walk errors or reaches no scan, say so and stop; fix the steps or ask.
4. **Read the summary.** Report counts by severity, top items, and what was skipped or not checked, in at most 8 lines. `mock-data` findings: recheck on real data.
5. **Verify before proposing fixes.** For each `required` finding: locate the node, check the tree and the keyboard (`references/findings.md` § Before fixing). `needs-human` items go to the person; no contrast ratios from screenshots.
6. **Update committed files** (list, wait for OK):
   - audit: add findings to § 2, refresh TL;DR counts and verdict (`project.languages.audit`);
   - `<docs.dir>/plan.md`: "Walked on"; set `flows[].walkedOn` in the config, re-run `validate-config.mjs`;
   - `ACCESSIBILITY.md`: state today, known gaps.
7. **Next step:** the next chunk, the top `required` fixes, or `gate` if none exists yet.

All configured widths run by default; reflow runs at 320 (else the narrowest width ≤ 400), zoom and text spacing at the widest width ≥ 1280. The summary names what was skipped. A locator that matches several elements fails: add `nth` or a more specific locator.
