<!--
Filled by: `walk` drafts it after the first walked chunk (Full; Middle only if `docs.statementRequired` is true, asked by `audit`), into docs/accessibility/statement.md; `release` updates "Last reviewed" and the lines that changed. Page lives in the product, text in the project's own locale files; publishing it is a normal product change.
Config fields: docs.statementRequired, project.name, project.languages.statement, target, markets, flows, docs.statement, people.accountOwner.
Written only with `docs.statementInRepo` not false (otherwise the statement is kept at `docs.statement` and this template is not used).
Track: Full = write it. Middle = only if `docs.statementRequired`. Light = never.
Language: the agent translates this template into project.languages.statement. That is one value: when the markets need different languages (also pt-PT vs pt-BR), write the main text in that language and ask the person whether a version per language is needed, listing which; there is no config field for that. The kit maintains this one statement file; other language versions belong to the team, and `release` reminds them to update them when it changes.
Only four sections are [core]: conformance status, contact/feedback, enforcement procedure, how we keep it conformant. The rest is [optional], so the team can cut it. [core] is what the kit recommends you always keep; where a law asks for a section, the line next to it cites the article. This is a template, not legal advice; check with a lawyer for your case. [core] marks the kit's reading of Directive (EU) 2019/882 Art. 13 and Annex V (the enforcement section is the kit's recommendation for private services), not a legal finding.
No conformance claim before the fixes: start as partially conformant.
-->
# Accessibility statement for {{project.name}}

## About this statement [optional]

This statement covers {{product and address}}. It does not cover {{named exclusions, e.g. other apps, partner sites}}.
We assessed only the flows we have walked so far: {{walked flow names in plain words}}. Other parts have not been assessed.

## How accessible is it [core]

{{project.name}} is **partially conformant** with WCAG {{target.wcag}} level {{target.level}} {{and EN 301 549 if EU}}, because of the gaps listed below. Last reviewed: {{YYYY-MM-DD}}.

## Known gaps [optional]

<!-- Kept in this file from the latest walk results, the flows not walked and the open manual findings; never link the audit. -->

Grouped by what you are trying to do. Each has what we plan to do.

| What you are trying to do | What does not work yet | Workaround | Planned fix |
|---|---|---|---|
| {{task in plain words}} | {{gap}} | {{workaround or "none yet"}} | {{fix; a date only if the team committed one}} |

A gap listed here is a statement of fact, not a claim of exemption.

## Accessibility features [optional]

Only what works today, one line each on how to use it: {{keyboard and screen reader use; zoom to 200% and layout at 320px width; respect for reduced motion, high contrast and text size; language switcher; features for real-time communication, if the product has it}}.

## Privacy [optional]

Using accessibility features does not change what we collect. {{Legal wording confirmed by: {{person}}.}}

## Help and feedback [core]

Tell us about a barrier or ask for help: {{people.contact as a mailto link with "Accessibility" as the subject, or the form URL}}. {{people.replyTime, or leave out if none is promised.}} The same help entry is in {{consistent place, e.g. footer, account page}} on every page.

## If you are not satisfied [core]

Write to us first at {{people.contact}}.

{{Only when more than one country paragraph is written: "### {{country name}}" above each.}}

{{One paragraph per confirmed country: "If our reply does not solve it, you can complain to {{enforcement body and link}}."}}
<!-- Confirmed countries only, from `markets`, each filled from references/law/<country>.md; if there is no file for a country, say so and ask. `EU` is not a country: ask which member states, one paragraph each, never an "EU" heading, then offer to replace `EU` in the config's `markets` with their codes (on the person's OK). A country is confirmed when its file leaves no open question about whether the duty applies, or the person has confirmed it; an unconfirmed one (such as Brazil while the art. 63 question in br.md is open) gets no paragraph. No confirmed country: keep only the "Write to us first" sentence. Open questions go to the person in the walk or release summary, never into the statement: no placeholder, no bare heading. -->

## How we keep it conformant [core]
<!-- Directive (EU) 2019/882 Art. 13(3) and Annex V(3): information showing that the service delivery process and its monitoring ensure compliance. -->

{{What runs on every change (automated check), the manual screen-reader pass before each release (include this only once a release has run one), and the date of the last review.}} {{Where the law asks us to tell the authority about non-conformity: who does it.}}

## Where this is documented [optional]

{{Link from the terms and conditions, if the law allows an equivalent document and the terms link here.}}

Last reviewed: {{YYYY-MM-DD}}.
