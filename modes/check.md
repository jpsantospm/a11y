# check

For one UI card or pull request. Short output. Done when every item has a result, says what ran, and ends in one verdict.

## No `a11y.config.json`

A spot check: no flows, gate or baseline. Say so in one line, then:

1. **Scope.** The changed files, as in step 1 below (the files given, else `git diff --name-only HEAD` plus new files, `git ls-files --others --exclude-standard`). If there are none, say "No changed files found" and ask which files or folder to check; review nothing until the person answers.
2. **Detect.** `node <skill>/scripts/static/detect-stack.mjs` (`stack`, `lint.mainConfig`, `htmlDir`, `hints`; `htmlDir` is for plain-HTML projects only, else "none").
3. **Lint.** If `hints[<id>].state` is `present` for the stack, run the project's own lint on the changed files and report only those. Otherwise name the recommended plugin (`references/stacks.md`) and install nothing.
4. **Review the changed code.** Read `references/keyboard.md`, `focus.md`, `forms.md`, `target-size.md` and `motion-and-zoom.md` in full, then review the changed code against them, and name the references read in the "what ran" line: at most 10 lines, each with its WCAG criterion (`references/findings.md`), or "APG" for a recommended pattern key WCAG doesn't require (`references/keyboard.md`). A finding needs evidence in the code read; what can't be confirmed from it (CSS not found, size or focus style unknown) goes in the "not checked" line, not among the findings. Problems in lines the change didn't touch go under "Already there (not in this change)", still with a criterion; they don't decide the verdict.
5. **A running page.** Ask once, optional: "Is it running at a URL?" If so, `node <skill>/scripts/walk/run.mjs --url <url>`. It writes to a temp folder, not the project. It runs axe and the rendered-HTML check on that one page, as it is now: no flow steps, no sign-in, no dialog, keyboard, reflow, zoom or text-spacing checks. Read its `Checks run:` and `Not run:` lines and report them. It needs the kit's packages and browser (`npm ci --prefix <skill>`, `npx --prefix <skill> playwright install chromium`): if they are missing, say so and ask before installing; without them, skip this step and say it was not run.
6. **Verdict** in the format of *With a config*, step 7 (Report and verdict), labelled "spot check".
7. **Show what was detected**, a few lines: stack, lint tool, main lint config, preset state, html dir (plain-HTML projects only; else "none").
8. **Recommend `setup`** in one line: it adds flows, a CI gate, a baseline and the statement.
9. **Offer to save the detection** so `setup` doesn't redo it. List the file (`.a11y/detected.json`, git-ignored) and the `.gitignore` line (`.a11y/`, if missing), and wait for OK. Nothing else is written.

## With a config

1. **Scope.** Ask only if unclear: "Which card or branch?" List changed files (`git diff --name-only <base>...HEAD`). With no branch (a list of changed files, or uncommitted work), use the files given, or `git diff --name-only HEAD` plus new files (`git ls-files --others --exclude-standard`), and say that no base was available. No changed files: say so and ask which files or folder to check. Read `ACCESSIBILITY.md`.
2. **New UI, before build: design review.** If no code exists yet, read `references/keyboard.md`, `focus.md`, `forms.md`, `target-size.md` and `motion-and-zoom.md` in full, then review the design against them: states, focus order, labels, 320px behaviour, what is announced. At most 10 lines; stop there.
3. **Lint on the changed files.** Run the stack's lint (`stack.lint.command`, a11y rules) and report findings in changed files only. Lint that matched no file (0 files linted, or "File ignored") did not run: list it under "not checked" with the likely cause (for example no `files` pattern for `.jsx`), and don't give **OK to merge** on lint alone. No lint configured: say so in one line and name the stack's plugin from `references/stacks.md`; install nothing. With a config there is no "spot check" label, no Detected block and no `setup` recommendation.
4. **Flows.** From the config, find the flows whose routes or components the change touches (ask "Does this touch `<flow>`?" only when unsure). A new or changed flow without a config entry and a `scan`: draft the entry, ask to add it.
   - **App not running:** the gate and the walk need it. Ask: "Start it with `<stack.app.start>`?" (run `stack.app.setup` first if set). If the person says no, or it can't start (packages missing), list the gate and the walk under "not run" with the command that would fix it; install nothing.
   - **With a gate:** run it once on the touched flows, `node <skill>/scripts/gate/gate.mjs --config a11y.config.json --flows <touched> --lint <report>` (Light: `--lint-only`). A fix deletes its own known-failures entries. Adding a known failure needs the person's OK: show the entry (id, reason) and wait; never add one just to turn the gate green. Do not walk the same flows again; a **full walk only if the person asks** (`modes/walk.md`).
   - **Without a gate:** walk them, `node <skill>/scripts/walk/run.mjs --config a11y.config.json --flow <ids>`, as `modes/walk.md` steps 2–5. Light: lint only, no walk.
   Recurring failure patterns: `references/common-spa-failures.md`.
5. **Definition of done.** Go through `<docs.dir>/dod.md` (the copy `gate` wrote; else `templates/dod.md`): each line ticked, or why not applicable.
6. **Does this change the statement?** Answer yes or no. Yes (closes or opens a gap, adds or removes a feature): update `ACCESSIBILITY.md` and, on Full, the statement in the same change. List files, wait for OK.
7. **Report and verdict:** what ran, results, what was not checked, then one of **OK to merge** or **fix first**, with the blocking `required` findings listed. Only findings in lines the change touched, or a red gate, block; list the rest under "Already there (not in this change)". (A green check is not a conformance claim.)
