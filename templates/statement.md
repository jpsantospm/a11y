<!--
Filled by: `release` (and `audit` the first time). Page lives in the product, text in the project's own locale files.
Config fields: project.name, project.languages.statement, target, markets, flows, docs.statement, people.accountOwner.
Track: Full = write it. Middle = write it if the product has a public site; otherwise skip. Light = never.
Language: the agent translates this template into project.languages.statement.
Every item is marked [required] or [good practice] so the team can cut good practice without breaking compliance.
No conformance claim before the fixes: start as partially conformant.
-->
# Accessibility statement for {{project.name}}

## About this statement [required]

This statement covers {{product and address}}. It does not cover {{named exclusions, e.g. other apps, partner sites}}.
We assessed only the flows we have walked so far: {{walked flow names in plain words}}. Other parts have not been assessed.

## How accessible is it [required]

{{project.name}} is **partially conformant** with WCAG {{target.wcag}} level {{target.level}} {{and EN 301 549 if EU}}, because of the gaps listed below. Last reviewed: {{YYYY-MM-DD}}.

## Known gaps [good practice]

Grouped by what you are trying to do. Each has what we plan to do.

| What you are trying to do | What does not work yet | Workaround | Planned fix |
|---|---|---|---|
| {{task in plain words}} | {{gap}} | {{workaround or "none yet"}} | {{fix; a date only if the team committed one}} |

A gap listed here is a statement of fact, not a claim of exemption.

## Accessibility features [required]

Only what works today, one line each on how to use it: {{keyboard and screen reader use; zoom to 200% and layout at 320px width; respect for reduced motion, high contrast and text size; language switcher; features in calls, if any}}.

## Privacy [required]

Using accessibility features does not change what we collect. {{Legal wording confirmed by: {{person}}.}}

## Help and feedback [required]

Tell us about a barrier or ask for help: {{mailto link with "Accessibility" as the subject, or form}}. {{Reply time, or leave out if none is promised.}} The same help entry is in {{consistent place, e.g. footer, account page}} on every page.

## If you are not satisfied [good practice]

Write to us first at {{contact}}. If the reply does not solve it, you can complain to {{enforcement body and link for the country: {{country}}}}.
<!-- Enforcement procedure per country: placeholder. Fill from references/law/<country>.md; if there is no file for the country, say so and ask. -->

## How we keep it compliant [required]

{{What runs on every change (automated check, known-failures list), the manual screen-reader pass before each release, and the date of the last review.}} {{Where the law asks us to tell the authority about non-conformity: who does it.}}

## Where this is documented

{{Link from the terms and conditions, if the law allows an equivalent document and the terms link here.}}

Last reviewed: {{YYYY-MM-DD}}.
