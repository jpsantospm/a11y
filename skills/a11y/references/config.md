# The config file: `a11y.config.json`

One file at the project root. It never holds secrets, only the names of environment variables. Check a file with `<a11y> validate [path]` (or `validate --config <path>`).

**The shape is owned elsewhere.** Fields, allowed values, defaults and what is optional by track: [`schema/a11y.config.schema.json`](https://github.com/premium-minds/a11y/blob/main/schema/a11y.config.schema.json) and [`schema/a11y.config.example.json`](https://github.com/premium-minds/a11y/blob/main/schema/a11y.config.example.json). Tracks and the setup questions: [triage.md](triage.md). This file says only, per field, how it gets filled: **detected** (setup reads it from the project and asks only if it can't), **asked** (in setup's one batch), **deferred** (a later mode asks), **derived** or **set by the kit**.

## Kit

| Field | How it gets filled |
|---|---|
| `kit.source` | Optional, never asked: only a person who runs the kit from their own fork sets it. One of `github:owner/repo`, `git+ssh://user@host/path.git`, `git+https://host/path.git` (the forms npm can pin with `#<commit>`; no `#` fragment, the commit is `kit.commit`). Example: `"source": "git+ssh://git@git.example.com/team/a11y.git"`. Default when missing: `github:premium-minds/a11y`. `<a11y>`, the CI workflow, hints and `update-check` all use it. **It decides whose code runs**: a value that differs from the base branch's (or from the default) is shown, old and new, and confirmed before anything runs; the CLI itself does not ask. A `git+ssh` source in CI needs an SSH deploy key with read access |
| `kit.commit` | Set by setup (full 40-character sha): the commit the skill was installed at, else the public repo's current commit. The only place the pin lives: `<a11y>`, the CI workflow (`env: A11Y_COMMIT`, filled by `<a11y> ci`) and `ACCESSIBILITY.md` all use it. To bump it, follow [Bump the kit](https://github.com/premium-minds/a11y#bump-the-kit) (update the skill, then `kit.commit`, CI, `ACCESSIBILITY.md`). `<a11y> update-check` tells when it is behind. `stack.lint.command` may start with `<a11y>` (for example html-validate); `ci` expands it, so it needs no sha |

## Project

| Field | How it gets filled |
|---|---|
| `project.name` | Detected: `name` in `package.json`, else the repo folder name |
| `project.glossaryFile` | Detected: `CONTEXT.md`, `GLOSSARY.md` or `docs/glossary.md`; a path outside the project root (for example `../CONTEXT.md` in a monorepo) is fine; else the UI's screen names are used |
| `project.languages.*` | Detected: `<html lang>` and locale folders; shown in the draft config for the person to correct |

## Triage and markets

| Field | How it gets filled |
|---|---|
| `triage.audience`, `triage.operator` | Asked (skipped when already answered) |
| `triage.resold` | Asked only when business customers are the sole audience |
| `triage.track` | The track in use, the only one the modes read. Worked out from the answers ([`scripts/static/triage.mjs`](https://github.com/premium-minds/a11y/blob/main/scripts/static/triage.mjs)) |
| `triage.override` | `{by, reason, on}`: who chose a weaker track than the answers lead to, why, when. No track in it. Not allowed for a public body |
| `triage.decidedOn` | Set by the kit |
| `markets` | Asked when the track needs it (a hint: `<html lang>`, locale folders) |
| `target` | Derived from `markets`; the person may raise it, never lower it below a market's requirement |

The computed track and whether EU consumers are involved are derived, never stored: `<a11y> validate` recomputes them from the answers and `markets`.

## Stack

| Field | How it gets filled |
|---|---|
| `stack.framework` | Detected from `package.json` dependencies and files (`detect-stack.mjs`) |
| `stack.metaFramework` | Optional, detected: `next`, `nuxt`, `sveltekit` or `react-router` (framework mode, from `@react-router/dev`; plain `react-router` is library mode and not listed) from the dependency. `stack.framework` stays `react`, `vue` or `svelte` |
| `stack.e2e` | Detected: Playwright, Cypress or WebdriverIO and their config files. `runner: "none"` means no e2e runner was found; `walk` and the gate work without one |
| `stack.lint` | `tool` detected. `config` is the gate-only config setup writes (`eslint.a11y.config.mjs`, `.htmlvalidate.a11y.json`), not the project's own; `detect-stack` reports the project's own as detection output (`lint.mainConfig`), never stored. `command` is required when `tool` is `eslint` or `html-validate`: it is what CI runs to produce the report and must run `config` (`<a11y> validate` warns if it doesn't mention it). A preset counts as `present` only when the config text turns it on, not when the package is merely installed; otherwise it is recommended per stack ([stacks.md](stacks.md)) |
| `stack.ci` | Detected: `.github/workflows/`, `.gitlab-ci.yml`; `other` for a Jenkinsfile and the like (detect also prints a top-level `ciFile`, not stored in the config) |
| `stack.app.start` | Detected: the `dev` or `start` script; asked if neither exists. With PHP never taken from `package.json` (those scripts build assets): always asked |
| `stack.app.setup` | Optional. Commands the gate runs, once, after the installs and before the app starts (for Laravel: composer install, `.env`, key, migrate). Suggested per stack, confirmed in setup |
| `stack.app.env` | Optional. Env vars the app and `stack.app.setup` are started with when they differ from the shell, with or without a mock (for example an SMTP-mock flag, empty SMTP settings). Plain, non-secret values, **committed in this file**; secrets go in `secretEnv`. Names follow the `valueEnv` pattern (upper case, digits, `_`). Merge order, later wins: the process env, then `stack.app.env`, then `stack.mockBackend.env`, then the data state's `env`. That is the environment the kit starts `stack.app.start` with. A dotenv file the start command loads in the shell itself (`. ./.env.example && npm run dev`, `source <file>`, or exporting the file's lines) runs after the kit and overrides those keys, and nothing in this file can win against it. Do not source the file in the start command: move the keys the kit must set into `stack.app.env` or the state's `env`, and let the app read the rest another way. Dotenv-style loaders do not have this problem: Vite's env files and the `dotenv` package (without its `override` option) leave variables already set in the process alone. `walk --stack` and the gate warn, names only, when `stack.app.start` itself sets one of these names (not to this field's own value or `$NAME`) or sources a file that sets one (a sourced file always warns, whatever the value: its values are not compared), with the limits listed under `stack.mockBackend.env`; `.env*` files are not scanned for them, and a name also in `mockBackend.env` is reported as a mock name. `<a11y> validate` warns about a name with a non-empty value when a part of it (split on `_`, `-` and camelCase) ends in `KEY`, `SECRET`, `TOKEN`, `PASS`, `PASSWORD` or `PWD` (so `API_KEY`, `DBPASS` and `BYPASS_CACHE` warn, `KEYBOARD_LAYOUT` does not). A name with a framework-public prefix (see `publicEnv`) does not warn; for another public value, such as a provider's published test key, list the name in `stack.app.publicEnv` |
| `stack.app.secretEnv` | Optional. Names (never values) of env vars the app needs from the CI's secrets or the developer's shell. **Checked only when the gate starts the app itself** (it has `stack.app.start` and no `--no-stack`): then it stops before starting anything and lists every name that is unset or empty, together with unset `valueEnv` names. `a11y walk --stack` starts the app too, so it checks them the same way; `a11y walk` without `--stack` and `gate --no-stack` check only the flows' `valueEnv`: a dev server you started reads its own env files. `validate` warns about a name that is also in `stack.app.env` |
| `stack.app.publicEnv` | Optional. Names in `stack.app.env` whose values are public on purpose (for example a provider's published test key). `validate` then does not warn that they look like secrets. Names with a framework-public prefix such as `NEXT_PUBLIC_` and `VITE_` never warn (case-sensitive; the framework builds them into the browser bundle; the full list is `PUBLIC_ENV_PREFIXES` in `scripts/static/validate-config.mjs`, and `PUBLIC_` counts only when `stack.metaFramework` is `sveltekit`). Changes nothing at runtime. `validate` warns about a name not in `stack.app.env` and about one also in `secretEnv`. |
| `stack.app.baseUrl` | Always asked (a port in the dev-server config is only a suggestion) |
| `stack.app.errorText` | Optional. Texts only the app's error page shows, each the **whole text of an element** (exact match, visible elements only: a longer sentence containing it, or a hidden copy, does not count). Asked by `walk` when missing; if one is visible at a scan or after a `waitFor`, the flow errors instead of scanning the error page |
| `stack.mockBackend` | Detected: a `mock` script, Mockoon or MSW files. How a data state is picked: deferred to `walk` |
| `stack.mockBackend.env` | Optional. Env vars the app must be started with to use the mock (names and non-secret values, for example `BACKEND_URL`); **Which `.env*` files set these names:** run `<a11y> env-names` from the app's folder (`--dir <folder>` from elsewhere; it takes the names from this field, or `--names A,B`). It lists, per file, only the names from this field that the file sets (`.env.local: BACKEND_URL`), or one line saying none is set; it prints names only, never a value, and covers `.env.local`, `.env.development` and so on. Templates (a last dot part of `example`, `sample` or `template`, as in `.env.local.example`; not `.env.example.local`) are marked as examples (the app does not load them), and `walk --stack` and the gate do not warn about them. A hit means that file sets the name: tell the person and let them decide (a dotenv loader leaves variables already set alone, see `stack.app.env`). Limits: it looks in the folder the kit starts the app in (the current folder of `walk --stack` and the gate; a start command that `cd`s into a subfolder is not covered), while the CLI by itself defaults to the config's folder (pass `--dir` to match where the app starts); it follows dotenv's rules for one line (a `:` needs whitespace after it; a quote opened and not closed on the line starts a multi-line value, an escaped quote does not end it), but not variable expansion, another folder's files or a framework's own env loading; an entry it cannot read is listed as unreadable. It also reads `stack.app.start`, when it loads a config (not with `--names` alone): a line when the command sets one of these names (`NAME=x npm run dev`, `export NAME=x`, `env`, `cross-env`; not when the value is the config's own value for that name, `$NAME` or `${NAME}`) or sources a file (`. <path>`, `source <path>`, templates included) that sets one, whatever the value (a sourced file's values are not compared; a file that is not a readable regular file gets a line saying it could not be read), because that runs after the kit set the env and can override the mock; names only, and the walk and the gate show the same lines, plus those for the `stack.app.env` names (see that row). Not followed: nested sources, a source after `|`, any source after a `cd` or `pushd` (a `NAME=` word still counts), a path with `$`, `~` or a backtick, commands in parentheses, process substitution, and anything inside a quoted string (`sh -c '…'`, `echo "NAME=x"`; a wholly quoted `"NAME=x"` after `export`, `env` or `cross-env` does count). Never open, read, grep or print `.env*` files yourself (they may hold secrets) |
| `stack.mockBackend.ready` | Optional. A URL that must answer 2xx or 3xx before a walk; the walk stops early if it does not. Any URL that answers so works (a route the mock serves; many mocks answer 404 at `/`); redirects are followed and the final answer must be 2xx or 3xx. No dedicated health route is needed |
| `stack.mockBackend.states` | Optional. Data state name → `{ start?, env?, notes? }`. See [mockBackend.states](#mockbackendstates) |
| `stack.clock` | Optional. `{ "time": "2026-12-02T10:00:00", "timeZone": "Europe/Lisbon" }`; both required. `time` is a local date-time with no offset, read in `timeZone` (an IANA zone). The time starts at that instant when the gate (or a lone walk) starts, shared by every process and context, and keeps moving; it does not freeze. Pins only the date: `Date` (`new Date()`, `Date.now()`) moves to that instant and keeps running, in the browser (zone and `Date`, every context the walk opens) and in every Node process the gate starts: the mock, the app and `stack.app.setup` (`TZ`, `A11Y_CLOCK` and a preload in `NODE_OPTIONS`; an existing `NODE_OPTIONS` is kept). It pins only what the gate starts: with `--no-stack`, or a backend that is not Node, pin the dates there yourself. Pick a recent past instant (days or a few weeks, not months: real sign-in tokens carry real issue and expiry times, and a time far in the future can make them look expired; a cookie with only `Expires` is dated in pinned time by the server but checked against real time by the browser, so a time months back can sign the walk out) and a mid-morning time (so a run does not cross midnight). The local time must exist exactly once in the zone (a DST gap or repeat is an error). Timers, `requestAnimationFrame`, `performance.now` and animations run in real time (the browser clock is not faked, so fades take as long as they do without `stack.clock`), and the walk waits for finite CSS and Web Animations to end (up to 5 s) before each scan. `Intl.DateTimeFormat#format()` called with no date, and code running in browser web workers, still see the real time; so do `Temporal.Now.*` and the `Date` of an `about:blank` iframe the page's script creates and reads through `contentWindow`. |
| `widths` | Not asked |

## Starting and stopping the app and mock

Start each with the kit's CLI, not shell job control (`set -m` fails in an agent's non-interactive shell):

```
<a11y> start --log <file> [--cwd <dir>] [--env K=V ...] -- '<command>'
<a11y> stop <id> [--timeout-ms 5000]
```

`start.mjs` runs the command in its own process group (so `npm`, `npx` and `make` children are stopped with it), appends its output to the log, prints the group id and returns at once. `stop.mjs` sends SIGTERM to that group, waits, then SIGKILL; it exits 0 if the group is already gone, and refuses a group `start.mjs` did not start. macOS and Linux only. Pass the command as one quoted argument. Stop only what you started, when done; never `pkill`. Keep the log: `walk` reads the mock's log to check the app really talks to it. The gate starts its own stack, see https://github.com/premium-minds/a11y/blob/main/scripts/gate/README.md (section "The stack"); use `start`/`stop` yourself for `walk`.

## mockBackend.states

How a flow's `data.state` is turned into a running mock. Defined here once; the schema and `modes/walk.md` link to this section.

- `mockBackend.start` is required and is the default start command.
- A state's `start` **replaces** `mockBackend.start` for that state.
- A state's `env` is **merged over** `mockBackend.env` (the state wins on a clash) and is the environment the app is started with. The full order is: process env, `stack.app.env`, `mockBackend.env`, the state's `env` (later wins).
- When the kit starts the mock for a state (the gate, `walk --stack`), the mock's process gets `A11Y_DATA_STATE=<state name>`, whether it runs `mockBackend.start` or the state's own `start`. If you set `A11Y_DATA_STATE` yourself, the kit's value wins: it names the state being started. A flow with no `data.state` starts the base mock (`mockBackend.start`) and the kit sets nothing, so the variable is whatever your own environment has (usually unset). Only the mock gets it, not the app or `stack.app.setup`; put a name the app needs in `env`. With `--no-stack` or a plain `walk`, you start the mock yourself and set it yourself.
- A state's `start` must not depend on a git-ignored file existing (a seed or fixture someone has to create by hand): generate it in the command if needed.
- To preset a mock's runtime data, generate the data file in the state's (or mock's) `start` command (for example a `node -e` copy into the raw-output folder, one file per state name so states never share one) and point the mock at it.
- One command for every state: set `mockBackend.start` to `node mock/start.mjs` and leave `states` with only `notes` (or `env`). The committed script picks its data from the variable:

  ```js
  // mock/start.mjs: reads the committed data/<state>.json, so nothing git-ignored is needed
  const state = process.env.A11Y_DATA_STATE ?? 'default';
  const data = new URL(`./data/${state}.json`, import.meta.url).pathname;
  // ...start the mock on `data` (for Mockoon: spawn `npx @mockoon/cli start --data ${data}`)
  ```

- The gate starts one stack per state (rule: https://github.com/premium-minds/a11y/blob/main/scripts/gate/README.md, section "The stack").
- The mock starts once per data state and is not restarted between widths or between flows that share the state, with `walk --stack` or the gate. A step that changes data (book, switch plan, cancel) leaves the mock changed for its other widths and for later flows with that state. Put such a step on one width with the step's `widths`, or give the flow its own data state.
- A flow whose `data.state` has no entry: `walk` says so and asks; it never walks with the wrong data. `<a11y> validate` warns when a flow has `data.state` but there is no `mockBackend` or no `states`, or the state is missing.

## Flows

A region that shows data computed from the mock's dates, even a legend or summary, changes with the day. Pin the time first with `stack.clock`. Example: a week legend "Sessions on Monday, Wednesday and Friday" became "Wednesday and Friday" the next Monday.

| Field | How it gets filled |
|---|---|
| `flows[].id`, `story`, `priority` | Drafted from routes and E2E test titles; the person confirms the list in one question |
| `flows[].steps` | Drafted from E2E tests and routes, with at least one `scan`; refined at `walk`. A `goto` may carry `expectStatus` (a number, for example `404`) to scan an error page on purpose: the navigation must answer with exactly that status, and the `errorText` check is skipped for that page. After a `goto` the walk waits for the page to settle (network idle, finite animations finished, DOM quiet 300 ms; each bounded) before the next step. That is not a wait for hydration: for a control that only works once the app has hydrated, follow with a `waitFor` on something rendered only after hydration |
| `steps[]` locators | Names (`name`, `label`, `text`) come from the page itself, never guessed; otherwise the step gets `todo: "<what to check>"` and `walk` asks before running. `exact: true` on role/label/text for short names that a longer one contains (the whole text of an element, case-sensitive) |
| `steps[]` `check`, `uncheck`, `select` | Form controls that assert their state, so a flow does not click a label and walk on. `{ "check": { <locator> } }` and `{ "uncheck": { <locator> } }` take the locator forms of `click` and work on a native or ARIA checkbox, radio or switch; they fail, naming the step, when the element is none of these or does not end up in that state. `uncheck` is for checkboxes and switches: a radio cannot be unchecked. Both work on a visually hidden (`sr-only`) native input inside its `<label>`: when the element at the input's position is that label, the step clicks the label there (not on a link inside it), waits up to 2 s for the state and fails clearly if it is not reached; an overlay over a visible control keeps the normal timeout and Playwright's own error (never `force`). `{ "select": { <locator> }, "option": "<visible label>" }` chooses an option of a native `<select>`; `option` is required, and the label is matched exactly, options that load late are waited for up to 5 s, and a label that is not there fails the step and lists the options. Example: `{ "check": { "label": "I accept the terms" } }`, `{ "select": { "label": "Country" }, "option": "Portugal" }`. A custom (non-native) dropdown is a `click` on the trigger and a `click` on the option |
| `steps[]` `ariaSnapshot` | `{ "ariaSnapshot": { <locator> }, "name": "main-nav" }` pins the accessibility tree of a region, so a valid-but-wrong change (a button renamed, a heading level changed, `aria-current` or `aria-expanded` lost, a landmark removed, a list reordered) fails the gate. `name` is file-safe and unique in the flow. Stored as `<docs.snapshots>/<flow>/<name>.aria.yml` (committed). Without `widths` on the step it runs at the flow's widest width and stores one file; with `widths` it runs at each of them and stores `<name>-<width>.aria.yml`. A difference is a `required` finding (`aria-snapshot-changed`, WCAG 1.3.1 and 4.1.2) that is **never** a known failure. No file yet for a step is not a finding: the walk and the gate print one info line (`N ARIA snapshots have no baseline: run with --update-snapshots to create them.`); a project with no snapshot files at all skips the compare with one line, see `scripts/gate/README.md`: accept a change with `--update-snapshots` (`walk` or `gate`) and review the file in the PR diff. Text is compared exactly: pick a stable region (a nav, a page header, a widget, an open dialog) with the narrowest locator that holds it; a region with live data (dates, counts, user names) fails on every walk. For mock data relative to today ("3 days ago", this week's dates), set `stack.clock`, or snapshot a static region, or use a narrower locator that leaves the moving text out. The locator must match exactly one visible element at each width it runs: 0 or several matches, or a region hidden at that width (an empty tree), is a flow error, not a finding (set `widths`). Names must not end in `-<digits>` (they would collide with the per-width files). A setup flow's (`after`) snapshots are compared only when that flow is walked itself; run as a setup for others, it only signs in. A file under `<docs.snapshots>/<flow>/` that no step produces (after a rename) is listed as an orphan, never a failure; `--update-snapshots --prune-snapshots` deletes it. `--update-snapshots` is refused when `CI` is set (the gate exits 2, the walk 1) |
| `flows[].after` | A setup flow (for example sign-in) run once per width, its login reused. Set when a flow needs a signed-in account. A setup flow run `after` by others must `waitFor` something present in every data state (for example the nav), not a state-specific heading. **Sign-in through an identity provider** (OIDC redirect, for example Keycloak): the `after` flow `goto`s the app's sign-in, fills the provider's form on the provider's own origin (locators work on any origin) and returns to the app. Its `waitFor` (which waits for the page's `load` first, also after the provider's redirect back to the app, so a link that CSS hides at this width is not counted twice) must name something only the app shows once signed in (the nav, the user menu): the provider's page can share landmarks such as `main`. The provider's page language follows what the run sends, since the context's `Accept-Language` goes to every origin: the single tag of the run's locale `acceptLanguage` (it sets the context locale), the list as written, or with no locale the system's default locale (Playwright's default), so write the form's labels in that language. Names of the login variables go in `valueEnv`, never the values or the config |
| `flows[].widths`, `steps[].widths` | Limit where a flow or step runs (a mobile-only menu); set during drafting |
| `flows[].data.state` / `setup` | Left out of the setup draft; set by `walk`, asked per flow. Route params the agent cannot know stay a placeholder for `walk` to fill |
| env var names (`valueEnv`) | Asked in setup when the flows need a login; otherwise deferred to `walk`. Names only, never values |
| `flows[].walkedOn` | Set by the agent in walk mode, after the person OKs the change, once a walk covered the flow (the CLI never edits the config; a CLI-only walk is not recorded until then) |
| `flows[].locales`, top-level `locales` | See § Locales |

## Locales

For a site in several languages, write each flow once. The top-level `locales` object has one entry per locale tag; a flow that lists tags in its `locales` is walked as it is and once more per tag, as `<id>@<tag>` (`home` and `home@pt`). The plain run is unchanged, so its known failures and snapshots keep matching. The localized run is an ordinary flow for everything else: findings, evidence folder, ARIA snapshot files (`<docs.snapshots>/home@pt/`), known failures, `--flows` / `--flow` (`home` selects the plain run and every locale it lists, `home@pt` only the localized one; `main` and `all` include both) and `priority`.

A locale needs at least one of:

| Field | Effect on the localized run |
|---|---|
| `pathPrefix` (starts with `/`) | Put before every `goto` path: `/` becomes `/pt`, `/contacts` becomes `/pt/contacts`. An absolute URL is left alone. |
| `cookie` (`name`, `value`) | Set for the app's host (`stack.app.baseUrl`) in the run's browser context. |
| `acceptLanguage` | The run's `Accept-Language`. One tag (`pt-PT`) sets the context's locale (header and `navigator.language`); a list with q-values (`pt-PT,pt;q=0.9`) is sent as the header as written. |
| `text` | Accessible names as written in the flow → as the locale shows them. A step's locator `name`, `label` or `text`, and a `select` step's `option`, that is exactly a key is replaced; anything not in the map is used as written. Regex or partial matching is not supported. `fill` values, `scan` and `ariaSnapshot` names and `press` keys are never translated. |

Cookie and header are set on the run's context, so they also apply to the setup flows (`after`) it runs. A setup flow that lists the locale too is used in its localized form (`home@pt` runs `after` `login@pt`, so it is prefixed and translated, and so on along an `after` chain); one that does not list it runs as it is, in the locale's context (cookie and header, no prefix or translation). A setup flow shared by `home@pt` and `home@nl` signs in once per locale and width. Each locale adds a full walk of the flow per width, setup flows included, so CI time grows with the locales. `validate` warns about a `text` key that no step of a flow listing that locale uses, and about a locale no flow lists.

```json
{
  "locales": {
    "pt": {
      "pathPrefix": "/pt",
      "acceptLanguage": "pt-PT",
      "text": { "Reject": "Rejeitar", "Contacts": "Contactos" }
    }
  },
  "flows": [
    {
      "id": "home",
      "story": "A visitor reads the home page and opens the contacts page",
      "priority": "main",
      "locales": ["pt"],
      "steps": [
        { "goto": "/" },
        { "click": { "role": "button", "name": "Reject" } },
        { "scan": "Home" },
        { "click": { "role": "link", "name": "Contacts" } },
        { "waitFor": { "role": "heading", "name": "Contacts", "level": 1 } },
        { "scan": "Contacts" }
      ]
    }
  ]
}
```

`home` walks `/` and `/contacts`; `home@pt` walks `/pt`, clicks "Rejeitar", and opens the "Contactos" link and page. Brand names that are the same in both languages need no entry.

## People, documents, gate

| Field | How it gets filled |
|---|---|
| `people.a11yDecider`, `people.accountOwner`, `people.contact`, `people.replyTime`, `people.reviewInterval` | Optional in setup; asked by `release` the first time it runs |
| `people.atTesters[]` | Deferred to `release` |
| `docs.accessibilityMd`, `docs.dir` | Detected: an existing `ACCESSIBILITY.md`, `docs/` |
| `docs.statement` | Deferred to `walk` (Full, or Middle when a contract or tender asks): where the statement lives, if it exists: a URL (a public page, possibly covering several apps) or a tracker card reference while it is being decided; free text. Required when `docs.statementInRepo` is `false` (Full; Middle with `docs.statementRequired`) |
| `docs.statementInRepo` | Optional boolean, default `true`, set by hand (walk offers it beside its "Is there a statement page already? Where?" question). `false`: the team keeps the statement outside this repo (at `docs.statement`); `walk` never drafts `statement.md` and lists the gaps that changed for whoever owns it, `release` asks for a review where it lives, and `ACCESSIBILITY.md` links `docs.statement` only. `validate` errors when it is `false` without `docs.statement` on Full, and on Middle with `docs.statementRequired` true |
| `docs.rawOutput` | Not asked |
| `docs.snapshots` | Not asked. Default `docs/accessibility/snapshots`; see `ariaSnapshot` under Flows |
| `docs.findingsFiles` | Optional boolean, default `false`. `true`: audit, walk and release keep writing `<docs.dir>/audit-<date>.md`, `plan.md` and `manual-pass-<release>.md`; `false`: findings become tracker cards and those files are not written. Not asked: a project that already has such files counts as opted in (the agent's rule; `validate` does not check it) |
| `docs.statementRequired` | Optional boolean, no default. Middle: the answer to "Does any contract or tender ask for an accessibility statement?", asked by `audit`, read by `walk`, which drafts `statement.md` only when `true`. Unset means not asked yet (the agent asks). Full drafts the statement whatever this says (unless `docs.statementInRepo` is false); Light never does |
| `tracker` | Optional `{ "kind": "github" \| "gitlab" \| "jira" \| "huly" \| "bitbucket" \| "other", "project": "owner/repo or key" }`, no other keys. Asked the first time cards are offered, then recorded. The agent creates the cards with the harness's own tools; the kit has no tracker code and the file never holds credentials. `kind` is a closed list so the skill can pick the right tool and wording; a tracker not listed is `other` |
| `gate.knownFailures` | Not asked. Where the optional file lives (without it the gate reports; `gate` offers to create it once); default `docs/accessibility/known-failures.json`. Entries match on a normalised target (no list positions or state attributes): rules in `scripts/gate/README.md` § Volatile selectors |
| `gate.ci` | Deferred to `gate`: "Add CI now?", asked once; the answer is recorded here (`true` or `false`), and a `false` is not asked again |
| `gate.lightOnPhp` | Optional. Asked on Light + PHP, where there is no lint gate: `walk` (gate on the main flows), `pest` (`assertNoAccessibilityIssues()`) or `none` |

Detection output that is not config: `detect-stack` also returns `htmlDir` (where the `.html` files are, for plain HTML) and `lint.mainConfig`.
