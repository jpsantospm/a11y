<!--
Filled by: `scripts/cards.mjs` (`a11y cards`), then the agent, before it creates the tracker card.
Config fields: project.languages.audit (the card's language), docs.rawOutput (where the run lives), kit.commit.
Language: the script writes English; the agent translates the title and the filled text into the audit language.
Placeholders: the script fills every {{name}} it knows. A {{AGENT: ...}} marker is for the agent: replace it with text
from the references (who it affects, how to check, the fix hint), and leave none in the card it creates.
Everything above the first heading is dropped from the draft. The `a11y-key:` line must stay in the card body: the agent searches the tracker for it before creating a card.
-->
# {{title}}

Label: accessibility

**Severity:** {{severity}} ({{count}})
**Rule:** `{{rule}}` · WCAG {{wcag}}

**Who it affects:** {{AGENT: the people who hit this, in one line, from the references}}

**Where**
{{where}}

**How to check:** {{AGENT: the shortest way to see it fail and pass, from the references}}

**Fix hint:** {{AGENT: the usual fix for this rule, from the references}}

**Evidence:** {{evidence}}
**Kit:** {{kit}} · run of {{date}}

a11y-key: {{key}}
