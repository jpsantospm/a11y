# check

For one UI card or pull request. Short output. Done when every item has a result and says what ran.

1. **Scope.** Ask only if unclear: "Which card or branch?" List changed files (`git diff --name-only <base>...HEAD`). Read `ACCESSIBILITY.md`.
2. **New UI, before build: design review.** If no code exists yet, review the design against `references/` (keyboard, focus, forms, target size, motion and zoom): states, focus order, labels, 320px behaviour, what is announced. At most 10 lines; stop there.
3. **Lint.** Run the project's lint to JSON, convert with `scripts/static/lint-to-findings.mjs`, report findings in changed files only.
4. **Flows.** From the config, find the flows whose routes or components the change touches (ask "Does this touch `<flow>`?" only when unsure) and walk them: `scripts/walk/run.mjs --flow <ids>`, as `modes/walk.md` steps 2–5. A new or changed flow without a config entry and a `scan`: draft the entry, ask to add it. Light: lint only, no walk.
5. **Gate**, if it exists: `scripts/gate/gate.mjs --flows <touched>`. A fix deletes its own known-failures entries.
6. **Definition of done.** Go through `templates/dod.md` (or the project's copy): each line ticked, or why not applicable.
7. **Does this change the statement?** Answer yes or no. Yes (closes or opens a gap, adds or removes a feature): update `ACCESSIBILITY.md` and, on Full, the statement in the same PR. List files, wait for OK.
8. **Report:** what ran, results, what was not checked, verdict, and size against `pr.maxLines` / `pr.maxFiles`.
