# Design decisions

The decisions every part of the kit relies on. Change one here first, then the code and text that depend on it.

## Language and tone

- The kit is in English and uses neutral terms: flow, screen, account state, service provider, account owner. It never uses a project's domain words.
- What the kit writes into a project uses the project's words (from `glossaryFile`, otherwise the UI's own screen names) and the language set in `languages` for that output. Templates are in English with `{{placeholders}}`; the agent translates when it fills them.
- Plain language. A person sees few questions, short outputs and a "read more" link. Detail lives in `references/`.
- References put the practical answer first ("what you must do, what happens if you don't") and the detail and clause numbers underneath, cite official sources, and end with `Last checked: YYYY-MM-DD`. A legal file older than 6 months triggers a warning.

## Repo layout

| Path | Holds |
|---|---|
| `SKILL.md` | Entry point: short; points to `modes/` |
| `modes/<mode>.md` | `setup`, `audit`, `walk`, `gate`, `check`, `release` |
| `schema/a11y.config.schema.json`, `schema/a11y.config.example.json` | The project config |
| `references/*.md` | Plain-language references |
| `references/law/` | `eu.md` (core + combining markets), `pt.md`, `primary-sources.md` |
| `references/manual/` | Screen-reader and voice-control setup per platform |
| `templates/` | Files the kit fills in for a project |
| `scripts/static/` | Stack detection, lint config |
| `scripts/walk/` | The Playwright walk |
| `scripts/gate/` | The known-failures ratchet, CI templates (full and light) |
| `scripts/findings.mjs` | The one severity rule, shared by walk, lint and gate |
| `evals/` | Evals and fixture projects |

Scripts are Node ESM (`.mjs`), Node ≥ 20, no build step. Unit tests use `node:test` (`npm test`). Dependencies are declared in the root `package.json`; in a project, the scripts use the project's own `@playwright/test` and `@axe-core/playwright` when present.

## Config: `a11y.config.json`

One file at the project root. Setup detects what it can and asks only for the rest. Secrets never go in it: only names of environment variables.

```jsonc
{
  "version": 1,
  "project": { "name": "Example", "glossaryFile": "docs/glossary.md", "languages": { "default": "en", "audit": "en", "proposal": "pt-PT", "statement": "pt-PT", "github": "en" } },
  "triage": { "audience": ["public"], "operator": "private", "euConsumers": true, "track": "full", "decidedOn": "2026-11-25" },
  "markets": ["EU", "PT"],
  "target": { "wcag": "2.2", "level": "AA" },
  "stack": {
    "framework": "react",              // react | vue | angular | svelte | html | other
    "e2e": { "runner": "playwright", "config": "playwright.config.ts" },   // playwright | cypress | webdriverio | none
    "lint": { "tool": "eslint", "config": "eslint.config.js" },
    "ci": "github-actions",            // github-actions | gitlab | other | none
    "app": { "start": "npm run dev", "baseUrl": "http://localhost:5173" },
    "mockBackend": { "start": "npm run mock", "notes": "how a data state is picked" }
  },
  "widths": [320, 390, 1280],
  "flows": [
    {
      "id": "sign-in",
      "story": "A returning customer signs in and reaches their home screen",
      "priority": "main",              // main | backlog (required, no default)
      "data": { "state": "signed-up", "setup": "seed script, then log in" },
      "auth": { "userEnv": "A11Y_USER", "passwordEnv": "A11Y_PASSWORD" },
      "steps": [
        { "goto": "/login" },
        { "scan": "login form" },
        { "fill": { "label": "Email" }, "valueEnv": "A11Y_USER" },
        { "fill": { "label": "Password" }, "valueEnv": "A11Y_PASSWORD" },
        { "click": { "role": "button", "name": "Sign in" } },
        { "waitFor": { "role": "heading", "level": 1 } },
        { "scan": "home" },
        { "click": { "role": "button", "name": "Open menu" } },
        { "scan": "menu open", "dialog": true },
        { "press": "Escape" }
      ],
      "walkedOn": null
    }
  ],
  "people": { "a11yDecider": "", "accountOwner": "", "atTesters": [{ "name": "", "platform": "macOS", "reader": "VoiceOver" }] },
  "docs": { "accessibilityMd": "ACCESSIBILITY.md", "dir": "docs/accessibility", "statement": "", "rawOutput": ".a11y/" },
  "gate": { "knownFailures": "docs/accessibility/known-failures.json", "ci": true },
  "pr": { "maxLines": 600, "maxFiles": 25 }   // optional; no default: set only if the project has a size rule
}
```

- **Steps** use Playwright's user-facing locators: `{ "role", "name", "level" }`, `{ "label" }`, `{ "text" }`, `{ "testId" }`, each with an optional `nth` (0-based). A locator that matches more than one element without `nth` fails the walk; it never picks the first silently. CSS selectors only as `{ "css": "…" }`, as a last resort. Actions: `goto`, `click`, `fill` (with `value` or `valueEnv`), `press`, `waitFor`, `scan`.
- **`scan`** is a checkpoint: all checks run on the page as it is at that step ("scan after interaction"). `"dialog": true` adds the dialog keyboard check (focus inside, Esc closes, focus returns). Every flow has at least one scan.
- **Pinned values:** `triage.audience` is `public | business | staff`; `triage.operator` is `private | public-body`; `target.wcag` is `2.0 | 2.1 | 2.2`; `markets` are `EU` or an ISO 3166-1 alpha-2 code; flow ids are kebab-case; every `*Env` name is UPPER_SNAKE.
- **`stack.lint.tool`** may be `"none"`. **`stack.app.baseUrl`** is always asked, never guessed.
- **`widths`** default to 320 (reflow, WCAG 1.4.10), 390 and 1280. Reflow runs at 320 (else the narrowest width ≤ 400); zoom 200% and text spacing at the widest width ≥ 1280. The summary names what was skipped.
- **Optional by track:** Light → `markets`, `flows` and `stack.app` are optional. Middle → `markets` is optional. `pr` is optional on every track and has no default. `validate-config` also checks EU member-state codes, and that `triage.track` is not weaker than the triage answers give.
- **Env names:** every `*Env` name is listed in the CI templates as `<ENV_NAMES>` (setup fills it from the flows' `auth` and `valueEnv`); `walk` fails early, naming any that are unset.
- **`target`** is derived from `markets` (highest WCAG version and level any market asks; EU today = WCAG 2.1 AA via EN 301 549 v3.2.1, kit default 2.2 AA). The user may raise it, never lower it below a market's requirement.

## Target

The kit aims at WCAG 2.2 AA by default. WCAG 2.1 AA (EN 301 549 v3.2.1) is the EU legal floor until v4.1.1 is cited.

## Triage: three tracks

- **Full**: public or consumer-facing, or any public body (intranets and extranets included). Audit, legal checklist, statement, gates, release pass.
- **Middle**: business customers only. Audit and gates, no accessibility statement; the legal checklist is cut to "check contracts and tenders" (EN 301 549 is often required in them). Owner's decision: the statement is a Full-track item, even if the product has a public site.
- **Light**: a private company's internal tool for its own staff. Recommendations and the lint-only gate (`gate.mjs --lint-only`, alias `--no-walk`, with the light CI template `github-actions.light.yml`); no statement and no legal checklist. Always says: staff change, and an employer must adapt work for a disabled employee (Directive 2000/78/EC Art. 5), so the tool must be fixable when that happens. Public bodies never get Light.
- **`resold` is an input**, asked only when business customers are the sole audience: B2B2C or white-label means Full.
- **`euConsumers` never changes the track.** It adds a reason (the European Accessibility Act may apply) and feeds `markets`.
- **A user may choose a stronger track, never a weaker one.**
- **Light track:** the walk is optional and `release` is not offered. **Middle:** no accessibility statement.
- **Mixed cases:** the strongest track that applies wins. B2B2C (a business resells or white-labels it to consumers) is Full. Questions are asked again when the audience or markets change, or when `triage.decidedOn` is over 12 months old.

## Findings

Every check (walk, lint, gate) produces findings in one shape:

```json
{
  "id": "sha1 of flow|checkpoint|rule|stable target (lint: file|rule|occurrence)",
  "flow": "sign-in", "checkpoint": "login form", "width": 390,
  "source": "axe | aria-snapshot | structure | keyboard | dialog | contrast | reflow | zoom | spacing | order | label | lint",
  "rule": "color-contrast", "wcag": ["1.4.3"],
  "severity": "required | recommended | optional | needs-human",
  "impact": "critical | serious | moderate | minor | null",
  "target": "css path or locator", "message": "one line", "evidence": "browser | code | mock-data", "url": "/login"
}
```

- **Severity** (the order every report uses): **required** = fails a WCAG A/AA criterion at the target, or blocks a task, or a law asks for it; **recommended** = best practice or AAA, or makes the task noticeably harder; **optional** = nice to have; **needs-human** = a check that can't decide on its own (never claim a contrast ratio from a screenshot). A finding is only "required" if it cites the criterion or the task it blocks ("criteria, not conventions").
- **Evidence:** `browser` (seen in the walk), `code` (read in source only), `mock-data` (seen against mock data; recheck on real data).
- **Lint findings** use `flow: "static"`, `checkpoint` = the file, `target` = `file:line:col`; `width`, `url` and `impact` are null. Their id is file + rule + occurrence number, so adding a line above does not change it (line:col lives only in `target`).
- **Stable ids:** axe ids use a normalised target (no generated ids, indexes or hashed class names), so a re-run gives the same id.
- **Merging:** findings with the same id at several widths become one, keeping the narrowest width.
- **One severity rule:** `scripts/findings.mjs` decides severity for walk, lint and gate alike; nothing else maps impact or criterion to severity.
- **Severity is relative to `target`:** a criterion above the project's target (for example a WCAG 2.2 rule when the target is 2.1) is `recommended`, not `required`. Default target is 2.2 AA.
- Raw walk output goes to `<docs.rawOutput>/<YYYY-MM-DD>/<flow>/` (`findings.json`, `summary.md`) and gate output to `<docs.rawOutput>/<YYYY-MM-DD>/gate/`; that folder is git-ignored in the project.

## Gate

- `known-failures.json` holds the findings accepted for now: `{ "id", "flow", "checkpoint", "rule", "target", "severity", "reason", "addedOn", "ticket" }`.
- The gate fails on a **new** finding (not in the file) with severity `required` or `recommended`, and on a **stale** entry (in the file but not found any more: remove it, so the list only shrinks). `optional` and `needs-human` never fail the gate.
- Legacy projects seed the file from the first audit (`--seed`, which refuses to overwrite a non-empty file unless `--force`); new projects start empty.
- **Light** runs the gate with `--lint-only`: lint findings only, no browser.
- If a tool produces no valid report, the gate fails: it never passes silently. Tool versions are pinned.
- Aria snapshots live at `<dir of gate.knownFailures>/aria/<flow>.aria.yml`, and `--seed` also writes `static` (lint) entries.
- No screen-reader CI, no paid tools.

## How the kit behaves

- Every mode that writes committed files lists them first (path, one line, committed or git-ignored) and waits for OK; the user can drop items.
- It never says it checked what it didn't. Automated checks cover only part of the problem: the kit says so, with the line kept in `references/findings.md` (the UK GDS 2017 test).
- `ACCESSIBILITY.md` (for contributors and agents) and the accessibility statement (a page in the product, for users and the regulator) are separate, filled from the same data; a change that closes a gap updates both.

## Credits

Material copied or closely adapted from another project is listed in `THIRD_PARTY.md` with source, commit and licence. `mgifford/accessibility-skills` is AGPL-3.0: ideas only, never its text.
