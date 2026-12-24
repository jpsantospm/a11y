# Gate

The known-failures ratchet. It fails the build on a **new `required`** finding, and on a **stale** entry in `known-failures.json` (listed, but its finding is gone; an entry for a `rendered-html` rule now left to axe is only a warning, see § Remove stale entries). The list should only shrink; entries added since a base ref are listed in the output (`--base-ref`). `recommended`, `optional` and `needs-human` findings never fail it. Rules and the reasons for them: `references/failure-baseline-gate.md`.

**The known-failures file is optional.** With no file on disk the gate runs in **report mode**: it shows the findings and compares nothing (see below). The ratchet starts when the file exists.

## Run locally

The gate starts the stack itself (see **The stack** below); nothing needs to be running first. Then:

```sh
npx eslint -c eslint.a11y.config.mjs -f json -o .a11y/eslint-report.json .   # your lint run (the config's stack.lint.command); the gate-only config is in references/stacks.md
a11y gate --config a11y.config.json [--flows main|all|id1,id2] [--lint <report>]... [--evidence mock-data] [--base-ref <ref>] [--no-stack] [--quiet|--verbose]
a11y gate --config a11y.config.json --lint-only --lint <report>...   # no walk, no flows, no browser
```

`--lint` can be repeated (an ESLint report and an html-validate report). The format is detected from the content: ESLint JSON (`eslint -f json`) or html-validate JSON (`html-validate -f json`). A lint **warning** is `recommended`. A lint **error** goes through `severityFor` like every other finding: `required` only when a WCAG criterion it cites is within the project's `target` (default 2.2 AA), otherwise `recommended`, so it does not fail the gate. Each rule's criteria are in `scripts/wcag-by-rule.mjs` (every rule of the linters the kit sets up, or `[]` for a best practice; Svelte's compiler warnings by the code in the message). The gate reads every message in a report. That is why the lint run uses a gate-only config (`eslint.a11y.config.mjs`, `.htmlvalidate.a11y.json`) that holds only accessibility rules: a rule in it that is not about accessibility would be gated too. Other messages with no rule id are skipped. "Definition for rule … was not found" on a rule of a plugin the gate-only config doesn't load (`// eslint-disable` comments for `react-hooks/…`, `@next/next/…`) is skipped too, but never silently: the result prints one line, `Skipped 6 lint messages about rules from plugins this config doesn't load (@next/next, react-hooks).` (message count; plugin names sorted). It is not a finding, changes no exit code, and `--quiet` prints it like the rest of the result. A missing accessibility rule is not skipped: it makes the report invalid.

`--base-ref <ref>` compares the known-failures file with the one at that git ref and prints `Added to known failures since <ref>: <n>` with each new id and its reason. It never changes the exit code. If the file is absent at the ref, every entry counts as added. If git can't read it for another reason, the gate prints `Couldn't compare known failures with <ref>.` and carries on.

A new finding is printed with its `id`, and the gate writes `new-entries.json` (paste-ready entries with an empty `reason`) to the output folder and prints its path. When a run judges fewer entries than the file holds, the summary says so: `Not judged in this run: <n> entries (<a> from flows not walked, <b> from flows not in the config).`

**Progress and colour.** Progress goes to stderr (a spinner on a terminal; when output is not a terminal, each step prints one line when it ends and nothing while it runs): app setup, starting the mock and the app per data state, ready, each flow at each width, the confirming second walk, and stopping the stack. The result goes to stdout, coloured by role (`PASSED` green, `FAILED` and `COULD NOT FINISH` red, warnings yellow; headings bold, only secondary notes dim). Colour is set where each line is built, not from its wording. The words and ✓/✗ stay, so colour is never the only signal. `--quiet` prints only the result; `--verbose` also prints URLs, log paths, timings and the health-check waits ("waiting for <url>"), and adds the detail to the result: the id and selector of each known failure with a position or state selector, and the selector of each unstable entry. Both together is exit `2`. Colour is decided per stream: `NO_COLOR` turns it off, `FORCE_COLOR=1` turns it on (also when piped); `FORCE_COLOR` wins over `NO_COLOR`. `result.txt` is always plain text and always holds the full detail, whatever level stdout uses. Sections of the result are separated by a blank line; the verdict is the last line.

Exit codes:

- `0` pass (last line `FOUND: 0 required, …` in report mode; `PASSED: …`; `SEEDED: <n> known failures` or `DRY RUN: …` for `--seed` runs).
- `1` (`FAILED: …`) a new `required` finding, or a stale entry. In report mode (`FOUND: …`): any `required` finding.
- `2` (`COULD NOT FINISH: …`) no valid result: a report is missing or invalid (a lint message with `fatal: true`, such as a parse error, makes it invalid and names the file; not a list, wrong format, plugin not loaded; an empty list `[]` is a valid, clean result), the config is invalid, a flow failed (its error is printed and the other flows still run), the browser did not start, or the config says the project lints (`stack.lint.tool` is not `none`) but no `--lint` was given.

The gate never passes silently. Every run writes `findings.json`, `result.txt` and the rendered HTML of each scan (`html/<flow>/`) to `<docs.rawOutput>/<date>/gate/` (the CI artifact). A partial run (`--flows`) only judges the entries of the flows it walked. A real run first deletes the old `result.txt`, `findings.json`, `new-entries.json` and `html/` of its folder, so a stale file is never read as this run's verdict. `--seed --dry-run` writes nothing there; its stack logs go to a temp folder.

The output starts with one line per data state group (`State <state|base>: <flow> (<findings>), ...`, and an `error:` line when that state failed; a state that was not walked is one line, `State <state>: not walked, <n> flows`). The last line is always `PASSED`, `FAILED`, `FOUND` (report mode), `COULD NOT FINISH`, or for `--seed` runs `SEEDED: <n> known failures` and `DRY RUN: …`, with the counts (the `COULD NOT FINISH` of a refused seed or a failed second walk carries them too, e.g. `COULD NOT FINISH: not seeding, nothing was written (2 existing entries).`, `COULD NOT FINISH: the second walk failed (1 problem).`); each error names a next step (what to stop, which log or config key to check, which flow to walk alone). If a state fails, the gate still writes the findings and HTML of the states that finished, and exits `2`.

### Report mode (no known-failures file)

When `gate.knownFailures` (default `docs/accessibility/known-failures.json`) does not exist, nothing is compared: there is nothing new or stale. The gate prints what it found and needs no setup or prompt, so another tool can call it as is. The result, in this order:

- `Found <n> required findings in <m> rules:` and one line per rule, most first, with the count and where it occurs (`--verbose` and `result.txt` add each finding's id and selector). Lint findings count like walk findings.
- One line counting the other severities (`Also found: 3 recommended, 1 needs-human (not required).`).
- `No known-failures file at <path>, so nothing was compared. To start a ratchet: preview with --seed --dry-run, then run with --seed.`
- The closing sentence (not proof of accessibility) and the verdict, always last: `FOUND: <n> required, <n> recommended, <n> optional, <n> needs-human.` (plus `, <n> snapshot` when an ARIA snapshot differs).

Exit `1` when there is a `required` finding, `0` when there is none, `2` when the gate could not finish (as always). A caller needs only the last line and the exit code. There is **no second walk**: a required finding seen once counts. A file that exists, even `[]`, is the ratchet below. `--seed` with no file is the explicit way to create it.

### Volatile selectors

Known failures are matched on a normalised target: list positions (`:nth-child()`, `:nth-of-type()`, `:first-child`, `:last-child`, `:only-child` and the `-of-type` forms) and state attributes (`aria-current`, `aria-selected`, `aria-expanded`, `aria-pressed`, `aria-checked`, `data-state`, `data-selected`) are dropped, on both the finding and the entry, so a week-strip tile that is `li[aria-current="date"]` today and `li:nth-child(6)` tomorrow is the same failure. A finding pairs with an entry by equal id first; leftovers pair one-to-one by equal rule + flow + checkpoint + normalised target (only when one side's target is volatile). Existing files keep matching without edits; `seed` derives the key at compare time: a new entry gets the target as found; a paired entry is kept as it is. Pairing is one-to-one, so distinct entries stay distinct (six tile entries need six findings); an extra failure with no entry left in its list is new, as is a different rule, checkpoint or flow. Entries that rely on such a selector are listed in one warning, grouped by rule with the count and where they occur (never a failure); `--verbose` adds each one's id and normalised selector. Setting `stack.clock` is still the better fix. A finding id leaves out ids a framework makes up on each load (React `useId`, React Aria, Radix, Headless UI, Ember, MUI), so a known failure whose id was built from such an id changes once: replace the old entry with the new one.

### ARIA snapshots

`ariaSnapshot` steps (rules: `references/config.md` § Flows) are compared on every walk. A difference is a `required` finding that fails the gate (exit 1) and is printed with a short diff, in its own section ("ARIA snapshot differences"). It is never a known failure: a known-failures entry does not accept it, `--seed` does not seed it, and it never appears in `new-entries.json`. The second walk applies to a difference: it must differ from the file in both walks (what it shows may differ between them), else it is listed as unstable. A missing file (no baseline yet) is not a finding: the result carries one info line, `N ARIA snapshots have no baseline: run with --update-snapshots to create them.`, with no effect on the exit code.

**Snapshots are optional.** When no `*.aria.yml` file exists anywhere under `docs.snapshots`, the walk does not compare, and the gate prints one line, `No ARIA snapshots in <dir>: snapshot compare skipped (write them with --update-snapshots)`, with no effect on the exit code. As soon as one snapshot file exists, a difference is compared for every `ariaSnapshot` step that has a file; a step without one gets the info line. `a11y walk` prints the same line.

`--update-snapshots` (also on `a11y walk`) writes the files instead of comparing, prints `Snapshot created|updated: <file>` for each that changed, and reports no snapshot findings, then `Snapshots: N created, N updated, N pruned, N unchanged.`. Run it locally after an intended change; it is refused when `CI` is set (the gate exits 2, the walk 1). `*.aria.yml` files in a walked flow's folder that no step produces are listed as orphans (not failing); add `--prune-snapshots` (only with `--update-snapshots`) to delete them.

### Confirmed by a second walk

A chat widget or a late-loading region can make a finding come and go (a real run seeded 23 failures where the dry run just before found 24). So before failing on a difference, the gate walks again, once, only the flows that have a new entry or a stale one (managed: through the same per-state stack; with `--no-stack`: against what is running). A new or stale entry fails only if the second walk agrees. An entry that differs between the two walks is **unstable**: it is listed (flow, rule, target) and does not fail. No difference means no second walk. Static (lint) entries are not re-walked. With `--seed` over an existing list (`--force` or `--dry-run`), differing flows are walked again and unstable new findings are left out of the seed; with no list, seeding is as before. Report mode has no second walk.

## The stack

**One rule, here and nowhere else:** the gate starts and stops the stack itself whenever the config has `stack.app.start`; `--no-stack` turns that off and the gate walks against whatever is already running (an external stack, or an app you started by hand). `--lint-only` never starts anything.

Managed mode, in order:

1. The selected flows are grouped by `flows[].data.state`; flows with no state are the base mock group. Setup flows run `after` go with the flow that needs them. A state that is not in `stack.mockBackend.states` stops the run before anything starts.
2. `stack.app.setup` (if any) runs once, in order. A failing command stops the run.
3. For each group: the mock starts (the state's `start`, which replaces `mockBackend.start`; no mock if neither exists; the mock's process gets `A11Y_DATA_STATE=<state>`, which wins over the user's own value, and nothing for the base group; the app does not get it), then the app (`stack.app.start`, with `stack.app.env`, `mockBackend.env` and the state's `env` merged over the process env, later wins; the same env runs `stack.app.setup`), each in its own process group. The gate waits up to 120 s for `mockBackend.ready` and for `stack.app.baseUrl` (2xx or 3xx), walks the group's flows, and stops both. A `goto` is retried up to 3 times when the connection is lost (`ERR_CONNECTION_REFUSED`, `ERR_CONNECTION_RESET`, `ERR_CONNECTION_CLOSED`, `ERR_EMPTY_RESPONSE`, `ERR_SOCKET_NOT_CONNECTED`) or the page answers 504 (not when the step has `expectStatus: 504`). Before each retry it waits up to 30 s for `stack.app.baseUrl` to answer 2xx or 3xx (a cold Vite dev server re-optimizing its dependencies does this); if it does not, the error names the original failure. Each retry shows only as a `warning:` line in the log, not in the result or summary. Other errors and statuses (4xx, 5xx, timeouts, `ERR_ABORTED`) fail as before. Findings from all groups are joined and compared with the known failures as one result, one exit code.
   With `stack.clock`, the mock and the app (and `stack.app.setup`) also start pinned to that time and zone (`TZ`, `A11Y_CLOCK` and a `--import` preload in `NODE_OPTIONS`), and the walk's browser contexts get the same date shift (only `Date`; timers, animations and `performance.now` run in real time). The time is measured from one start time shared by every process and context. The browser is pinned on every walk, also with `--no-stack`; then pin the server's dates yourself, or the two disagree.
4. Logs: `<docs.rawOutput>/<date>/gate/logs/<state|base>-<mock|app>.log` (and `app-setup.log`), so the CI artifact has them. Each run starts its logs empty: `walkPerState` removes its log folder (`logs/`, with `logs/confirm/`; the walk's `walk-logs/`) before it starts, so a log holds only the latest run; within one run files are appended to (several setup commands share `app-setup.log`).

A command that fails to start, a mock or app that never answers, a failing setup command or an unknown state: exit `2`, naming the state and the log file. The message names what went wrong: an app that answers with a redirect loop gives `the app did not come up: redirect loop at <url> (307 → /en/404) after 120 s; log: …` (the first hop, read once with redirects off) and an HTTP error `answered 500 at <url>`; for both the hint points at the app's routing and middleware and says a retry may help (a dev server can serve before its middleware has compiled). Only when nothing answered at all (`ECONNREFUSED`, a timeout, the process exited) does it point at `stack.app.start` (`stack.mockBackend` for the mock). Readiness itself is unchanged: 2xx or 3xx after following redirects. Whatever was started is stopped, also on errors and on SIGINT/SIGTERM/SIGHUP (a closed terminal). SIGKILL cannot be caught: a mock or app left behind by it keeps its port, and the next run refuses to start ("something is already serving"; it names the port and `lsof -i :<port>`); stop it with `a11y stop <group id>` (the process whose `ps` command ends in `a11y-kit-proc`). Each `stack.app.setup` command runs in its own process group and is killed, children included, after 600 s (`STACK_TIMEOUT_MS * 5`, with `STACK_TIMEOUT_MS` = 120 s, in `scripts/http.mjs`); SIGINT/SIGTERM/SIGHUP during setup kill it too. The commands are the project's own, run as given (`sh -c`), with the gate's environment (so a login's `valueEnv` secrets and the names in `stack.app.secretEnv` reach the app; the gate stops before starting anything if one of those is unset, but only when it starts the app itself, not with `--no-stack`). macOS and Linux only.

To stop a gate run, signal the gate process (SIGINT, SIGTERM or SIGHUP): the CLI forwards the signal and the stack is stopped. CI cancellation signals the process group, which does the same.

## What it checks

Per flow × width: axe (WCAG A/AA tags), the dialog keyboard check on scans marked `"dialog": true`, `rendered-html` (html-validate on the page as rendered, html-validate's `a11y` preset plus `heading-level`), and the lint findings. Nothing else runs in the gate (`runChecks(..., { only })`): the heuristic checks (focus visibility, contrast estimates, order, reflow, zoom, spacing, motion) are too noisy for a gate. Run them with the walk.

Before the checks of each scan the gate, like the walk, scrolls through the page and back, so content that appears on scroll and stays (`IntersectionObserver` reveals, lazy sections) is checked. `scroll:` warning lines in the result say what was not scanned; limits and what is not covered are in [`scripts/walk/README.md`](../walk/README.md). After a kit bump, a project with a known-failures file may see new entries: findings that were on the page but never reached. ARIA snapshots can change too: one taken after a scan can hold content the scroll loaded.

The result says so: every result (report, judged, seed; not exit 2) has a line `Checks run: axe, dialog, rendered-html, lint. Not run in the gate: … (run `a11y walk`).`, built from `GATE_CHECKS` and `CHECK_NAMES` in `scripts/walk/check-names.mjs`; `lint` appears only when a lint report was read. A clean gate is not a clean walk.

## In CI

`ci/github-actions.yml` is the one template. Fill it from the config:

```sh
a11y ci --config a11y.config.json [--out .github/workflows/a11y.yml]
```

`fill.mjs` replaces the placeholders (`<A11Y>` (`npx -y <source>#$A11Y_COMMIT a11y`, `<source>` is `kit.source`, default the public mirror, from `kitCommand` in `scripts/kit.mjs`), `<COMMIT>` (once, in the job's `env: A11Y_COMMIT`), `<PROJECT_PATH>`, `<PROJECT_PREFIX>`, `<LOCKFILE>`, `<LINT_COMMAND>` (`stack.lint.command`; a leading `<a11y>` in it becomes the pinned npx command), `<ENV_NAMES>` (one `NAME: ${{ secrets.NAME }}` line per name; the names are the same as the script's, see below), `<NODE_VERSION_FILE>`, `<PM_CACHE>`, `<INSTALL_COMMAND>`, plus `<LINT_ARGS>` and `<LINT_REPORT>`, both derived from the lint command's output file) and deletes the blocks the project does not use (`# a11y:block <name>` … `# a11y:end`, with an optional `# a11y:else` whose part is kept only when the block is deleted; names: `node-from-nvmrc`, `pnpm`, `yarn`, `project-install`, `env`, `lint`, `walk`, `subfolder` (only when the project is not the git root)). A project with no flows gets a lint-only gate.

It reads the project next to the config instead of taking flags:

- **Kit commit.** One number: `kit.commit` in `a11y.config.json` (full 40-character sha; a short sha or none stops the fill; there is no `--commit` flag, so the pin lives in one place). It is written once, as the job's `env: A11Y_COMMIT`; the npx commands, the cache key and the lint command use `$A11Y_COMMIT` / `${{ env.A11Y_COMMIT }}`. To bump: change `kit.commit`, re-run `a11y ci --write --force`. Nothing of the kit is copied or installed into the project. The commit also fixes the versions of the CLI's direct dependencies (they are exact, `playwright-core` included), because npx ignores the kit's lockfiles; their own dependencies follow the ranges they declare, and upgrading a tool is a kit commit.
- **Node.** `.nvmrc` or `.node-version` becomes `node-version-file`; with neither, `node-version: 24`. The kit needs Node 24 or later: when the file states a major below 24 (`20`, `v22.11.0`, `22.x`), `fill.mjs` prints a warning on stderr and still writes the workflow; old LTS codenames such as `lts/iron` are checked, `lts/*` and `node` are not.
- **Monorepo.** When the project folder is not the git root (`git rev-parse --show-toplevel`; no git means the project folder is the root), `--write` saves `<git root>/.github/workflows/a11y-<folder>.yml` (`a11y.yml` stays the name at the root; `--out` overrides). The job gets `defaults.run.working-directory: <project path>` and `on.pull_request.paths: [<project path>/**]`; the `uses:` inputs that ignore the working directory (`node-version-file`, `cache-dependency-path`, the pnpm `package_json_file`, the artifact `path`) are prefixed with the project path. The template has only a `pull_request` trigger, so there is no `push.paths`; add one yourself if you add a push trigger.
- **Lint report path.** `fill.mjs` finds it in the lint command from `-o <file>`, `--output-file <file>`, `> <file>`, or `-f json=<file>` / `--formatter json=<file>` (also in a list such as `-f text,json=<file>`); quoted paths work. Otherwise it uses `a11y-lint-report.json`, so make the command write there.
- **Install.** The lockfile picks the package manager: `package-lock.json` → `npm ci`; `pnpm-lock.yaml` → `pnpm/action-setup` and `pnpm install --frozen-lockfile`; `yarn.lock` with a `.yarnrc.yml` (Yarn 2+) → `corepack enable` and `yarn install --immutable`; `yarn.lock` without one (Yarn 1) → `yarn install --frozen-lockfile`, no corepack (the Ubuntu runners ship Yarn 1.22). The `setup-node` cache matches. A `package.json` with no lockfile stops the fill (commit a lockfile first). No `package.json` (plain HTML) means no install step and no cache. For pnpm, the action reads the pnpm version from `packageManager` in `package.json`; if it is not set, add `version` to the step.
- **App and mock.** The workflow has no step for them: the gate starts them per data state (see **The stack**), so a project whose flows need different mock states works in CI. `stack.app.start` and `stack.app.baseUrl` are required to keep the walk; `stack.app.setup` runs inside the gate, once. Their logs are in `.a11y/`, which the artifact step uploads.

The kit's browser is installed with `<A11Y> install-browser --with-deps`, and `~/.npm/_npx` (where npx keeps the kit download) is cached by `actions/cache`, keyed on the commit (the rest of `~/.npm` is `setup-node`'s `cache`). The lint step has no `|| true`: exit 1 (problems found) is tolerated, exit 2 or more fails the job. One blocking job on hosted Linux; no pre-commit hook.

### Other CI systems: the script

`ci/a11y-gate.sh` is the second template, filled by the same `fill.mjs` from the same values (same blocks and the same errors; `kit.commit`, package manager, lint command and report, env names, walk or lint-only):

```sh
a11y ci --script --config a11y.config.json [--write [--force] [--out <file>]]
```

It prints a bash script; `--write` saves `a11y-gate.sh` next to `a11y.config.json` (also in a monorepo subfolder), mode 0755, refusing to replace a file unless `--force`; `--out` must stay in the config's folder, because the script changes into its own directory. The script checks that Node is on PATH and recent enough (exit 2) and, when walking, the env names (all missing names listed, exit 2). Both outputs take the names from one function, `ciEnvNames` in `fill.mjs`: only when walking, the `valueEnv` of the `main` flows and the setup flows they run `after`, plus `stack.app.secretEnv` (the gate starts the app itself, so CI must supply its secrets); a lint-only gate lists none. `stack.app.env` values are not written into CI: the gate reads them from the config. The script installs the project, runs the lint command (exit 2 or more fails), installs the browser when walking, then runs the gate and exits with its code. It does not set up Node, cache or upload artifacts: the CI file does (examples for Jenkins, Bitbucket Pipelines and GitLab CI: `skills/a11y/references/ci.md`).

Base branch, first set and not empty: `A11Y_BASE_REF`, `CHANGE_TARGET` (Jenkins), `BITBUCKET_PR_DESTINATION_BRANCH` (Bitbucket), `CI_MERGE_REQUEST_TARGET_BRANCH_NAME` (GitLab). It must pass `git check-ref-format --branch` (else exit 2); the script fetches it with `--depth=1` and passes `--base-ref origin/<branch>`. None set: no `--base-ref`. A failed fetch is a warning on stderr and the gate runs without `--base-ref` (it only lists added known failures; the exit code does not change). pnpm and Yarn 2+ need `corepack` on PATH (exit 2 otherwise).

## Seed (legacy projects)

After the first audit (the gate starts the stack; with `--no-stack`, start it yourself). Seed with the same flow selection CI runs (`--flows main`), so nothing is seeded that CI would call stale:

```sh
a11y gate --config a11y.config.json --flows main --lint <report> --seed --dry-run
```

The dry run prints the summary (count by rule, and by flow) and writes nothing. `--dry-run` only works with `--seed`; without it the gate exits `2`. When the person has agreed, run the same command without `--dry-run`. It prints the same summary and writes `gate.knownFailures` (default `docs/accessibility/known-failures.json`) with the current `required` findings, instead of failing. It refuses to overwrite a file that already has entries unless you add `--force`; with `--force`, entries whose id survives keep their `reason`, `ticket` and any other fields you added. Then edit each entry: a real `reason` and a `ticket`. The file is optional: a project that has none gets report mode (see above) and needs no seed; a new project that wants the ratchet from day one creates it with `--seed`, or by hand as `[]`.

## Remove stale entries

When a fix lands the gate lists the entry as stale. Delete that entry from the file in the same PR as the fix. Never add an entry to make a red build green without a reason and a ticket.

An entry whose finding is still found (same id) but is no longer `required` is not stale. That happens after a kit update when the finding's rule has no WCAG criterion in your target. The gate prints a warning (`N known failures are no longer required (their findings have no WCAG criterion in your target): they no longer gate; remove them from <file>.`) with each finding's current severity and the exit code is not affected. Remove those entries when convenient: they gate nothing now.

The same goes for an entry for a `rendered-html` rule the walk now leaves to axe (`AXE_COVERED` in `scripts/walk/rendered-html.mjs`: `wcag/h37` → `image-alt`, `valid-autocomplete` → `autocomplete-valid`, …), when its finding is gone after a kit bump: the entry is **retired**, not stale. The gate warns (`N known failures are for rendered-html rules now left to axe (wcag/h37 → image-alt, …): remove them from <file>.`), lists each entry, and the exit code is not affected and no second walk starts. The same problem's axe entry is the one that keeps gating. Never retired, so stale when their finding is gone: an entry of the `static` flow (html-validate on source, which axe does not replace) and an entry whose rule has the same name in axe (`area-alt`, `aria-allowed-attr`, `aria-hidden-body`, `meta-refresh`), which may be axe's own. The same retiring (a warning that lists each entry, exit code unaffected, no second walk) applies to three more page-walk entries whose finding is gone after a kit bump: html-validate findings inside `<noscript>` (now one needs-human item per page), `wcag/h32` (now needs-human, and none for a form with no field a person can change) and `keyboard-trap` (the check changed: radio groups count once, and focus that reaches the browser is no trap; the warning does not say what it became). Each group has its own warning text. A `static` entry is never retired. `--seed` writes only current `required` findings, so it never writes a retired entry.

## What it does NOT check

- No screen readers (no NVDA, JAWS, VoiceOver, TalkBack), no voice control, no switch access. These are a manual pass per release (`references/manual/`).
- No paid tools.
- Not whether alt text, link text or error messages are good, nor captions, plain language or cognitive load.
- Only the flows and states in the config. Automated checks cover only part of the problem (see `references/findings.md`). A green gate is not proof of accessibility.

## Tests

`npm test`. The gate tests inject findings; no browser, no network. `ci/fill.test.mjs` fills the template for React + Playwright, plain HTML, npm/pnpm/yarn and a Laravel config (with `stack.app.setup`) and checks the YAML parses with no placeholder left.
