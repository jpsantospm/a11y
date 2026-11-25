# Triage: which track?

Three short questions at setup pick how much of the kit applies. The strongest track that fits wins.

## The three questions

Ask them one at a time, in the project's `audit` language. Plain words.

1. **Who uses it?** (pick all that apply)
   - a) The general public or consumers
   - b) Business customers (other companies)
   - c) Our own staff only
2. **Who runs it?**
   - a) A private company
   - b) A public body (government, a municipality, a state school or hospital, or a body they fund or control)
3. **Is it offered to consumers in the EU?** (yes / no)

Ask a follow-up only when 1 is "business customers" and nothing else: **Do those customers resell it or put their own brand on it for consumers?** (yes / no). That is `resold`.

## Answers to track

Evaluate top to bottom; the first row that matches wins.

| Run by | Used by | Resold to consumers | Track |
|---|---|---|---|
| Public body | anything, staff included | n/a | **Full** |
| Private | public / consumers (alone or mixed with any other) | n/a | **Full** |
| Private | business only, or business + staff | yes (B2B2C, white-label) | **Full** |
| Private | business only, or business + staff | no | **Middle** |
| Private | staff only | n/a | **Light** |

- Question 3 does not change the track. It decides whether the EU consumer rules are listed as a reason (the European Accessibility Act) and which markets go in `markets`.
- An internal tool of a public body is **Full**, not Light. Directive 2016/2102 Art. 1(4)(g) leaves out only intranet and extranet content published before 23 Sep 2019 and not substantially revised since.

## What each track switches on

| Mode | Full | Middle | Light |
|---|---|---|---|
| `setup` | All questions; markets; people; statement language | Same, markets optional, no statement questions | Short: stack, lint, people |
| `audit` | Full audit and legal checklist | Full audit; legal checklist cut to "check contracts and tenders" | Recommendations only, no legal checklist |
| `walk` | All flows, all widths | All flows, all widths | Optional; main flows only if asked |
| `gate` | CI job, known failures, definition of done | Same, minus the statement line | Lint-only gate (`--lint-only`, light CI template) |
| `check` | Lint plus the flows a change touches | Same | Lint only |
| `release` | Manual screen-reader pass; statement date updated | Manual pass; no statement update | Not offered |
| Statement | Yes | No (owner's decision, even with a public site) | No |

## Light track warning

Show this whenever Light is chosen, and put it at the top of the audit:

> This track is lighter because your users are known staff. But staff change, and an employer has to adapt work for an employee with a disability (Directive 2000/78/EC Art. 5, unless it would be a disproportionate burden). The directive says "equipment", not "software", so applying it to internal tools is our reading, not settled law. In practice: keep this tool fixable, so it can be adapted when someone needs it. Public bodies never get this track.

## When to ask again

- The audience, the operator or the markets change.
- A tool built for staff is opened to customers, or sold or white-labelled.
- `triage.decidedOn` is over 12 months old (`isTriageStale` in `scripts/static/triage.mjs`). Say so and ask, don't silently reuse it.

## How it is stored

In `a11y.config.json`:

```json
"triage": { "audience": ["public"], "operator": "private", "euConsumers": true, "track": "full", "decidedOn": "2026-11-25" }
```

`track` is the result of `decideTrack({ audience, operator, euConsumers, resold })`. Modes read `triage.track`; they never re-derive it. The user may pick a stronger track than the answers give, never a weaker one.

Sources: Directive 2000/78/EC Art. 5 and recital 20; Directive 2016/2102 Art. 1(4)(g) and recitals 34, 38 (checked on EUR-Lex 2026-11-25).

Last checked: 2026-11-25
