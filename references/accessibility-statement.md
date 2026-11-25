# Accessibility statement for private-sector services

**Do this:** publish a statement as a page in the product, early, marked "partially conformant", with known gaps in plain language and a way to reach support. Keep its text in the repo and update it in the same PR that closes a gap.

**If you don't:** a service in scope of the European Accessibility Act (EAA) fails its information duty. Check the legal basis for your case (see the law references).

There is **no official private-sector statement template** in the EU. The public-sector model (Web Accessibility Directive) does not apply, so the content is designed from what the law and the standard require.

## What the EAA requires (services)

Directive (EU) 2019/882:
- Information on how the service meets the accessibility requirements, in the terms and conditions or an equivalent document (Annex V).
- Available in writing and orally, accessibly, for as long as the service runs.
- Procedures that keep the service compliant as it changes (Annex V(3)).
- Support services, where they exist, give accessibility and assistive-technology compatibility information in accessible modes (Annex I III(d)).

## Standard clauses (EN 301 549)

Clauses 12.2, 12.3, 3.2.6 and 4.2.11 are v4.1.1 clauses: **required once v4.1.1 is cited; recommended now** (status: [en-301-549.md](en-301-549.md)).

| Item | Clause |
|---|---|
| Documentation links to accessibility features, how to use them, how to get support | 12.3 |
| That information and support channel meet the web clause | 12.2 |
| Help in the same place on every page | WCAG 3.2.6 |
| Accessibility features cost no privacy | 4.2.11 |

## Required vs good practice

| Required | Good practice |
|---|---|
| Information duty | Per-criterion status |
| Support channel and feedback route | Dated known-issues list |
| "How we keep it compliant" | Complaints paragraph |
| | 12.2, 12.3, 3.2.6, 4.2.11 (required once v4.1.1 is cited; recommended now) |

Mark each item, so good practice can be cut without breaking compliance.

## How to write it

1. Publish early as **partially conformant**. No conformance claim before fixes.
2. Known gaps in plain language, grouped by task, each with its planned fix. The list shrinks as fixes ship.
3. A gap is **not** an Art. 14 exception. Art. 14 (disproportionate burden) needs a documented assessment kept five years and notification to the authority. "Not yet available, here is a workaround" is a statement of fact.
4. Keep the text in the repo (locale files), reviewed like code.
5. Definition of done asks "does this change the statement?". A release pass confirms it and bumps "last reviewed".
6. Feedback: a `mailto:` link to the support address with an "Accessibility" subject. No form needed.
7. Complaints paragraph: contact the company first, then the supervising authority.
8. A "Help and accessibility" entry in one consistent place on every page, plus a footer link on sign-in pages. It leads to the contact channel and the statement.
9. Features section: only what works today.
10. Build it even if a microenterprise exemption might apply: it is cheap and 3.2.6 asks for consistent help. Only the legal-basis sentence depends on the legal answer.

## Questions for the owner (not for the accessibility expert)

Legal wording and privacy sentences · who owns accessibility support and the promised reply time · whether an accessible web page meets the "orally" duty · whether the microenterprise exemption applies · who informs the authority, and when. Ask as yes/no with a recommendation.

Sources: [Directive 2019/882](https://eur-lex.europa.eu/eli/dir/2019/882/oj) · [EN 301 549 v4.1.1](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf)

Last checked: 2026-11-25
