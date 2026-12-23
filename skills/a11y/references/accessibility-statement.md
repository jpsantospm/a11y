# Accessibility statement for private-sector services

This is guidance, not legal advice; check with a lawyer for your case.

**Do this:** publish a statement as a page in the product, early, marked "partially conformant", with known gaps in plain language and a way to reach support. Keep its text in the repo and update it in the same PR that closes a gap (if the team keeps it elsewhere, `docs.statementInRepo: false`, tell its owner instead).

**If you don't:** a service in scope of the European Accessibility Act (EAA) may fail its information duty (Art. 13(2), Annex V). Whether a page like this meets it is for the provider's lawyer; see the law references.

There is **no official private-sector statement template** in the EU. The public-sector model (Web Accessibility Directive) does not apply, so the content is designed from what the law and the standard require.

## What the EAA requires (services)

Directive (EU) 2019/882 (the law says "compliant" / "not compliant"; in the kit's WCAG terms, *conformant* / *not conformant*):
- Information on how the service meets the accessibility requirements, in the terms and conditions or an equivalent document (Art. 13(2), Annex V(1)).
- Public, in written and oral format, including in an accessible form, kept for as long as the service runs (Art. 13(2)).
- Procedures that keep the service compliant as it changes (Art. 13(3)); information showing how delivery and its monitoring ensure compliance (Annex V(3)).
- If the service is not compliant: corrective measures and telling the competent authorities (Art. 13(4)).
- Support services, where they exist, give accessibility and assistive-technology compatibility information in accessible modes (Annex I III(d)).

## Standard clauses (EN 301 549)

Clauses 12.2, 12.3 and 4.2.11 are EN 301 549 v4.1.1 clauses, and 3.2.6 is a WCAG 2.2 criterion (Level A). Meeting v4.1.1 gives a presumption of conformity only once it is cited in the Official Journal (EAA Art. 15); until then the kit recommends them (status: [en-301-549.md](en-301-549.md)).

| Item | Clause |
|---|---|
| Documentation links to accessibility features, how to use them, how to get support | 12.3 |
| That information and support channel meet the web clause | 12.2 |
| Help in the same place on every page | WCAG 3.2.6 |
| Accessibility features cost no privacy | 4.2.11 |

## Core vs optional

The template marks each section **[core]** or **[optional]**, so optional sections can be cut without breaking the core. `[core]` is what the kit recommends you always keep; where a law asks for a section, the line next to it cites the article. The kit marks only four things as core:

| Core (the kit's reading of Art. 13 and Annex V) | Optional |
|---|---|
| Conformance status (partially conformant, against which standard, last reviewed) | Scope, per-criterion status, dated known-issues list |
| Contact and feedback route | Features list, privacy sentence, "where this is documented" |
| Enforcement procedure (where to complain if we don't reply) | 12.2, 12.3, 3.2.6, 4.2.11 (the kit recommends them now) |
| How we keep it conformant (Art. 13(3) and Annex V(3); how it is described here is up to the provider) | |

The enforcement-procedure section follows the public-sector statement model; for a private service it is the kit's recommendation, and the country file says who to name.

## How to write it

1. Publish early as **partially conformant**. No conformance claim before fixes.
2. Known gaps in plain language, grouped by task, each with its planned fix. The list shrinks as fixes ship.
3. A gap is **not** an Art. 14 exception. Art. 14 (disproportionate burden) needs a documented assessment kept five years and notification to the authority. "Not yet available, here is a workaround" is a statement of fact.
4. Keep the text in the repo (locale files), reviewed like code.
5. Definition of done asks "does this change the statement?". A release pass confirms it and bumps "last reviewed".
6. Feedback: a `mailto:` link to the support address with an "Accessibility" subject. No form needed.
7. Complaints: "Write to us first" once, above any heading, then one paragraph per confirmed country in `markets` ("If our reply does not solve it, you can complain to …", naming the body the country file gives, usually the supervising authority). Country headings only when more than one paragraph is written. `EU` is not a country: ask which member states, one paragraph each, never an "EU" heading, then offer to replace `EU` in the config's `markets` with their codes (on the person's OK). No file in `law/` for a country: say so and ask. A country is confirmed when its file leaves no open question about whether the duty applies, or the person has confirmed it; an unconfirmed one (such as Brazil while the art. 63 question in [law/br.md](law/br.md) is open) gets no paragraph; with no confirmed country, keep only the first sentence. Open questions go to the person in the `walk` or `release` summary, never into the public statement.
8. A "Help and accessibility" entry in one consistent place on every page, plus a footer link on sign-in pages. It leads to the contact channel and the statement.
9. Features section: only what works today.
10. Build it even if a microenterprise exemption might apply: it is cheap, and WCAG 3.2.6 (Consistent Help) asks for help in a consistent place. Only the legal-basis sentence depends on the legal answer.
11. Languages: `project.languages.statement` is one value. When the markets need different languages (also pt-PT vs pt-BR), write the main text in that language and ask the person whether a version per language is needed, listing which. The kit maintains one statement file; other language versions belong to the team, and `release` reminds them to update them when the statement changes.

## Questions for the owner (not for the accessibility expert)

Legal wording and privacy sentences · who owns accessibility support and the promised reply time · whether an accessible web page meets the "orally" duty · whether the microenterprise exemption applies · who informs the authority, and when. Ask as yes/no with a recommendation.

Sources: [Directive 2019/882](https://eur-lex.europa.eu/eli/dir/2019/882/oj) · [EN 301 549 v4.1.1](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf)

Last checked: 2026-11-25
