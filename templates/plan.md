<!--
Filled by: `audit` (first version), updated by `walk` and `check`.
Config fields: flows (id, priority, walkedOn), widths, docs.dir, pr.maxLines, pr.maxFiles, gate.knownFailures.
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

Rules: required before recommended; blocked tasks before everything; each fix card stays within {{pr.maxLines}} lines and {{pr.maxFiles}} files. Fixed findings are removed from `{{gate.knownFailures}}` in the same pull request.

## 3a. Needs a person

| Item | Who | By when |
|---|---|---|
| Screen-reader pass | {{people.atTesters}} | {{date}} |
| {{Content or decision the code cannot settle}} | {{person}} | {{date}} |

## 4. Review

Revisit this plan after each chunk is walked and before each release.
