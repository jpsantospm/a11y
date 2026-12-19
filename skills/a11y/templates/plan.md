<!--
Filled by: `audit`, only when `docs.findingsFiles` is true; updated by `walk`. Walk progress itself lives in `flows[].walkedOn`.
Config fields: flows (id, priority, walkedOn), widths, docs.dir, gate.knownFailures (optional).
Track: Full and Middle = all sections. Light = skip "Backlog with dates" and keep the fix order short.
-->
# Accessibility plan: {{project.name}}

Created {{YYYY-MM-DD}} from {{audit file}}. Updated {{YYYY-MM-DD}}.

## 1. Walk chunks

One chunk = one or more flows walked in one go. Run with `walk <chunk>`.

| Chunk | Flows | Priority | Why this order | Walked on |
|---|---|---|---|---|
| 1 | {{flow ids}} | main | {{most used / blocks sign-in}} | {{date or "not yet"}} |
| 2 | {{flow ids}} | main | | |

## 2. Backlog (not walked yet, with dates)

| Flow | Why it waits | Walk by |
|---|---|---|
| {{flow id}} | {{reason}} | {{YYYY-MM-DD}} |

A flow with no date is not in the plan.

## 3. Fix order

1. {{Group of findings, e.g. "forms and labels"}}: {{n}} findings, {{required / recommended}}, about {{size}}. Ticket: {{link}}.
2. {{Group}}.

Rules: required before recommended; blocked tasks before everything. With a known-failures file (`{{gate.knownFailures}}`), a fixed finding is removed from it in the same change (gate findings only); without one, the gate's `FOUND:` count going down is the proof. Manual findings (evidence `manual`) are listed here and closed here.

## 3a. Needs a person

| Item | Who | By when |
|---|---|---|
| Screen-reader pass | {{people.atTesters}} | {{date}} |
| {{Content or decision the code cannot settle}} | {{person}} | {{date}} |

## 4. Review

Revisit this plan after each chunk is walked and before each release.
