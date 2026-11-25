# check

For one UI card or pull request. Short output. Done when every item has a result and says what ran.

1. **Scope.** Ask only if unclear: "Which card or branch?" List changed files (`git diff --name-only <base>...HEAD`). With no branch (a list of changed files, or uncommitted work), use the files given, or `git diff --name-only HEAD`, and say that no base was available. Read `ACCESSIBILITY.md`.
2. **New UI, before build: design review.** If no code exists yet, review the design against `references/` (`keyboard.md`, `focus.md`, `forms.md`, `target-size.md`, `motion-and-zoom.md`): states, focus order, labels, 320px behaviour, what is announced. At most 10 lines; stop there.
3. **Lint.** Run the project's lint to JSON, convert with `node <skill>/scripts/static/lint-to-findings.mjs`, report findings in changed files only.
4. **Flows.** From the config, find the flows whose routes or components the change touches (ask "Does this touch `<flow>`?" only when unsure) and walk them: `node <skill>/scripts/walk/run.mjs --flow <ids>`, as `modes/walk.md` steps 2–5 (what a walk covers: `references/audit-flows.md`). A new or changed flow without a config entry and a `scan`: draft the entry, ask to add it. Light: lint only, no walk. Recurring failure patterns in React/Vue code: `references/common-spa-failures.md`.
5. **Gate**, if it exists: `node <skill>/scripts/gate/gate.mjs --flows <touched>` (Light: `--lint-only`). A fix deletes its own known-failures entries.
6. **Definition of done.** Go through `<docs.dir>/dod.md` (the copy `gate` wrote; else `templates/dod.md`): each line ticked, or why not applicable.
7. **Does this change the statement?** Answer yes or no. Yes (closes or opens a gap, adds or removes a feature): update `ACCESSIBILITY.md` and, on Full, the statement in the same PR. List files, wait for OK.
8. **Report:** what ran, results, what was not checked, verdict, and size against `pr.maxLines` / `pr.maxFiles`.
