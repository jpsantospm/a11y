# Triage: which track?

A few short questions at setup pick how much of the kit applies. The strongest track that fits wins.

## Setup questions (the one batch)

`setup` asks six questions, seven when the flows need a login, in one batch, in the project's `audit` language, in plain words. This section owns them; `modes/setup.md` links here. Skip any the person already answered.

1. **Who uses it?** (pick all that apply) a) the general public or consumers · b) business customers (other companies) · c) our own staff only.
2. **Who runs it?** a) a private company · b) a public body (government, a municipality, a state school or hospital, or a body they fund or control).
3. **Only when 1 is "business customers" and nothing else:** do those customers resell it or put their own brand on it for consumers? (yes / no). That is `resold`.
4. **Which countries or regions is it offered in?** → `markets`. Optional on Middle and Light.
5. **What address does the app run on, and how do you start it?** (the start command is detected when there is a `dev` or `start` script).
6. **"These are the main flows. Right?"** One confirmation of the drafted list (three to five things people most need to do, from routes and E2E test titles, or from the router file when there are no E2E tests: see `modes/setup.md` step 5).
7. **Only when the main flows are behind sign-in:** "Do the main flows need a login? Which environment variable names hold the test user's login? (names only, never values)". Setup drafts `valueEnv` from the names.

Also asked, not counted and not triage: "Keep audit and plan files in the repo?" → `docs.findingsFiles` (`modes/setup.md` step 3); not asked when such a file already exists.

For each question the agent may show its detected or guessed answer next to it, marked as a guess, for the person to confirm or correct.

Deferred, not asked in setup: account state and other data per flow → `walk`; testers and readers → `release`; the statement page and, on Middle, "Does any contract or tender ask for a statement?" → `audit`; CI now → `gate`.

Consumers in the EU are **not asked**: `triage.euConsumers` is derived (true when `markets` has `EU` or an EU member-state code and the audience includes `public`).

## Answers to track

Evaluate top to bottom; the first row that matches wins.

| Run by | Used by | Resold to consumers | Track |
|---|---|---|---|
| Public body | anything, staff included | n/a | **Full** |
| Private | public / consumers (alone or mixed with any other) | n/a | **Full** |
| Private | business only, or business + staff | yes (B2B2C, white-label) | **Full** |
| Private | business only, or business + staff | no | **Middle** |
| Private | staff only | n/a | **Light** |

- `euConsumers` (derived) does not change the track. It adds a reason (the European Accessibility Act may apply).
- A private operator with a public audience and `BR` in `markets` also gets a reason: LBI art. 63 may apply ([law/br.md](law/br.md)). The track does not change.
- An internal tool of a public body is **Full**, not Light. Directive 2016/2102 Art. 1(4)(g) leaves out only intranet and extranet content published before 23 Sep 2019 and not substantially revised since.

## What each track switches on

| Mode | Full | Middle | Light |
|---|---|---|---|
| `setup` | The batch above, with markets | Same, markets optional | Stack, lint, base URL, flows; no markets |
| `audit` | Full audit, legal checklist (the statement is drafted later by `walk`) | Full audit; legal checklist cut to "check contracts and tenders"; the question is recorded, and `walk` drafts a statement only if a contract or tender asks | Recommendations only, no legal checklist |
| `walk` | All flows, all widths | All flows, all widths | Optional; main flows only if asked |
| `gate` | Findings report, CI job (if wanted), definition of done | Same, minus the statement line | Lint-only gate (`--lint-only`), same CI template without the walk block |
| `check` | Lint plus the flows a change touches | Same | Lint only |
| `release` | Manual screen-reader pass; statement review date and changed lines updated | Manual pass; statement only if one exists | Not offered |
| Statement | Yes | Only if a contract or tender asks (the person decides; offered, never required by the kit) | No |

## Light track warning

Show this whenever Light is chosen, and put it at the top of the audit:

> This track is lighter because your users are known staff. But staff change, and an employer has to adapt work for an employee with a disability (Directive 2000/78/EC Art. 5, unless it would be a disproportionate burden). The directive says "equipment", not "software", so applying it to internal tools is our reading, not settled law. In practice: keep this tool fixable, so it can be adapted when someone needs it. Public bodies never get this track.

## When to ask again

- The audience, the operator or the markets change.
- A tool built for staff is opened to customers, or sold or white-labelled.
- `triage.decidedOn` is over 12 months old (`isTriageStale` in [`scripts/static/triage.mjs`](https://github.com/premium-minds/a11y/blob/main/scripts/static/triage.mjs)). Say so and ask for a one-line confirm of the answers ("still true?"); don't silently reuse them.

## Changing the track

- **Stronger:** always allowed.
- **Weaker:** allowed as a recorded override, `triage.override = { by, reason, on }` (who decided, why, when; no track in it), except when the operator is a public body, which never gets a weaker track. `triage.track` is the track in use, so it is the weaker one when an override exists; `<a11y> validate` recomputes the track from the answers and checks `triage.track` against it. The computed track is never stored.

## How it is stored

`triage` in `a11y.config.json` (shape: [`schema/`](https://github.com/premium-minds/a11y/blob/main/schema/a11y.config.schema.json)). `triage.track` is the track in use: the result of `decideTrack({ audience, operator, resold })`, or a weaker one recorded with `triage.override`. Modes read `triage.track` and nothing else; they never re-derive it.

Sources: Directive 2000/78/EC Art. 5 and recital 20; Directive 2016/2102 Art. 1(4)(g) and recitals 34, 38 (checked on EUR-Lex 2026-11-25; recital 38, reasonable accommodation, re-read 2026-11-26).

Last checked: 2026-11-25
