<!--
Filled by: `audit`, only when `docs.findingsFiles` is true (saved as docs/accessibility/audit-YYYY-MM-DD.md), findings added by `walk`. Otherwise the same TL;DR and findings go in the reply.
Config fields: project.name, project.languages.audit, triage.track, markets, target, flows, widths, docs.dir.
Track: Full = legal/compliance checklist in § 4. Middle = replace § 4 with the one contracts-and-tenders line.
  Light = no § 4; keep the staff-accommodation line in the TL;DR.
Findings table adapted from jakubkrehel/skills better-accessibility reporting.md (MIT, 672ae44). No Block/Approve verdict here: a per-PR verdict belongs to `check`.
-->
# Accessibility audit: {{project.name}}, {{YYYY-MM-DD}}

## TL;DR

- **Conformant?** {{Conformant / Partially conformant / Partially conformant, provisional / Not conformant / Not claimed (rules: `modes/audit.md` § Verdict). One sentence on why, against WCAG {{target.wcag}} {{target.level}}. A source-only audit (no walk yet): "Not claimed: only the source was read." Walk output exists but no `walkedOn`: "Not claimed: N flows walked with the CLI, none confirmed in walk mode; run walk mode to record them." N = config flows with walk output (`<id>@<locale>` counts toward `<id>`; `gate/` does not).}}
- **What non-conformance can entail:** {{Full: fines and a published decision, complaints to the regulator, lost customers, in the markets named. Middle: contracts and tenders may require EN 301 549. Light: employers must take appropriate measures for a disabled employee where needed in a particular case, unless it is a disproportionate burden (Directive 2000/78/EC Art. 5); the kit recommends keeping this tool fixable.}}
- **What first:** {{the 1 to 3 fixes or steps that matter most, in plain words}}.
- Counts: required {{n}} · recommended {{n}} · optional {{n}} · needs-human {{n}}. Walked {{n of n}} flows.

## 1. How to read this

Severity order: **required** (fails a WCAG A/AA criterion, blocks a task, or a law asks for it) → **recommended** → **optional** → **needs-human** (a check that cannot decide alone). Evidence: `browser` (seen in the walk), `code` (read in source only), `mock-data` (recheck on real data), `manual` (found by a person). A finding entered by hand is `manual` and stays in this audit and the plan: it never goes in `known-failures.json`.

## 2. Findings

Group by severity, one row per root cause, listing every place it appears. `Where` is a flow and checkpoint, or `path:line` for code findings.

### Required

| Severity | Evidence | Where | Problem | Fix | Why (criterion, user impact) |
|---|---|---|---|---|---|
| required | {{browser / code / mock-data / manual}} | {{flow / checkpoint or path:line}} | {{what is wrong}} | {{what to change}} | {{WCAG x.x.x, who is affected}} |

### Recommended

| Severity | Evidence | Where | Problem | Fix | Why |
|---|---|---|---|---|---|

### Optional

| Severity | Evidence | Where | Problem | Fix | Why |
|---|---|---|---|---|---|

### Needs human

| Severity | Evidence | Where | Problem | Fix | Why |
|---|---|---|---|---|---|
| needs-human | {{evidence}} | {{where: example targets}} | {{rule and reason, finding and element counts, from the walk summary's "Needs a person" table}} | {{who checks and how}} | {{why a tool cannot tell}} |

One row per rule and reason (a row of that table), never one per finding; `findings.json` holds the full list.

## 3. Static checks

{{Lint and HTML/CSS results in two or three lines; link raw output.}}

## 4. Legal and compliance
<!-- Full track only. Middle: keep only the contracts-and-tenders line. Light: delete this section. -->

**Full**
- [ ] Which law applies to us and since when ({{markets}}): {{answer, link to references/law/}}
- [ ] Are we in scope, or exempt (for example a microenterprise)? {{answer and who confirmed}}
- [ ] Accessibility statement published, with a feedback channel: {{With `docs.statementInRepo` false: "yes / no; it is kept at `docs.statement`". Otherwise: "yes / no; if no, the draft is in `docs/accessibility/statement.md`"}}
- [ ] The information duty (terms or an equivalent document, in writing and orally): {{status}}
- [ ] Procedures to keep the service conformant, and how we tell the authority of non-conformity: {{status}}
- [ ] Support channel that gives accessibility information: {{status}}
- [ ] Who handles complaints, and the regulator's route if we fail: {{named}}
- [ ] Legal files last checked: {{date}} (warn if older than 6 months)

**Middle** (replaces the list above): Check contracts and tenders: a contract or tender may require EN 301 549 (read its text). {{Result.}} Does any contract or tender ask for an accessibility statement? {{answer; if yes, a draft statement is written}}

## 5. What we did not check

- Flows not walked: {{list}}
- Account states not tried: {{list}}
- Not covered by automation: screen-reader use, voice control, cognitive load, content quality (alt text, reading level), real data, third-party screens: {{list}}
- Screen-reader and voice-control pass: {{done on date / not done}}
- Widths run: {{widths}}; zoom 200% and text spacing at the widest width (at least 1280).
- Legal reading: this is guidance, not legal advice.
- Anything else: {{list}}

Automated checks find only part of the problem; see `references/findings.md`.

## 6. Next

Plan: {{link to plan.md}}. Proposal: {{link, if one was written}}.
