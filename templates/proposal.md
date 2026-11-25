<!--
Filled by: `audit` (after the audit and plan exist), reviewed by the a11y decider before it goes anywhere.
Config fields: project.name, project.languages.proposal, triage.track, markets, target, people.*, pr.maxLines, pr.maxFiles.
Track: Full = all sections, including risk. Middle = risk is the contracts-and-tenders line. Light = TL;DR, plan, effort, decisions;
  risk is the staff-accommodation line.
-->
# Accessibility proposal: {{project.name}}

Status: draft. For: {{who decides}}. Scope: {{what is in; what is out}}.

## TL;DR

- **Where we stand:** {{compliant or not, one line}}.
- **Risk:** {{one line}}.
- **Required:** {{one line}}. **Optional:** {{one line}}.
- **Can start now:** {{what needs nobody}}.
- **Effort of the required part:** about {{n to n}} days of one person (rough estimate, not measured).
- **Blocked by:** {{answers, content, people}}.
- **We ask you to:** {{approve the plan, answer the questions, decide X}}.

## Risk
<!-- Full: what the law is, since when, who enforces, the fine range from references/law/, whether decisions are published, what a complaint path looks like. Cite and date. Say what we did not find (for example, no fines found yet). Middle: contracts and tenders may require EN 301 549. Light: staff change; an employer must adapt work for a disabled employee, so the tool must be fixable. -->

{{Plain paragraph and a few bullets.}}

## Required and optional

| | What | Why |
|---|---|---|
| Required | {{item}} | {{law or WCAG criterion}} |
| Recommended | {{item}} | {{reason}} |
| Optional (you decide) | {{item}} | {{cost, benefit}} |
| Later | {{item}} | {{reason}} |

## Plan

Each slice is one pull request within {{pr.maxLines}} lines and {{pr.maxFiles}} files. Sizes are estimates: S, M, L.

**Now (nobody needed)**
1. {{slice}} ({{size}})

**After that**
2. {{slice}} ({{size}})

**Always:** manual screen-reader pass before each release; "does this change the statement?" on every UI change.

## Effort

Rough, not measured. Days of one person including tests, review and manual checks.

| Item | Days |
|---|---|
| {{item}} | {{n to n}} |
| **Required total** | **{{n to n}}** |

## What blocks it

| Blocker | Blocks | Who unblocks |
|---|---|---|

## Decisions needed

**{{Role}}**
1. {{Decision}}

Questions to the client or legal: see {{questions.md}}. With no answer we follow our recommendation, except for anything with a cost.

## Fix cards (draft)

Only fixes to what exists, grouped by the files they touch.

**1. {{Title}}** ({{size}}, about {{n}} files): {{findings it closes, by id}}. Acceptance: {{how we know}}.

## Annexes

- A. Audit: {{link}}
- B. Plan: {{link}}
- C. Questions: {{link}}
- D. Draft statement: {{link}}
