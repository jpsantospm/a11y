# EU law: what a product must do

This is guidance, not legal advice; check with a lawyer for your case.

**In short.** If you sell a service to consumers in the EU (a web shop, a subscription, banking, e-books, passenger transport and similar), the European Accessibility Act (EAA) has applied to you since **28 June 2025**. Your service must meet the accessibility requirements (Art. 4(3), Annex I), you must publish how it meets them (Art. 13(2)), and you must tell the national authority if it doesn't (Art. 13(4)). The Act itself names no technical standard version. The technical yardstick used in practice is EN 301 549, which for the web means WCAG 2.1 AA today (v3.2.1). Public bodies follow a separate directive and cover their intranets too. Microenterprises (fewer than 10 staff and turnover or balance sheet of €2 million or less) are exempt for services (Art. 4(5), Art. 3(23)); the provider decides whether that applies. Staff tools are not under the EAA, but employers must still take appropriate measures for a disabled employee where needed (Directive 2000/78/EC Art. 5).

Which rules apply to you is decided by the **service provider** (the business that sells the service), not by the team that builds the app. Questions about exemptions are legal questions: pass them to the provider.

## The EAA (Directive (EU) 2019/882)

### Who it applies to

- **Services in scope** include e-commerce services (defined in Art. 3(30)): for example an online subscription sale needs accessible identification, security, payment and accessibility information. Electronic communications services are in scope too, but calls that are only "a minor ancillary feature" of another service are not (Directive (EU) 2018/1972 Art. 2(5)). Whether a feature is that minor is a legal judgement for the provider.
- **Since 28 June 2025** for services: Member States apply the measures from that date (Art. 31(2) of Directive 2019/882; read on EUR-Lex CELEX:32019L0882, 2026-11-25). The obligation for services is Art. 4(3) with Annex I, Sections III and IV (Art. 4(1) makes it subject to Art. 14).
- **Microenterprise exemption (Art. 4(5)):** microenterprises providing services are exempt from the service requirements of Art. 4(3) (Annex I, Sections III and IV) and the obligations that follow from them. A microenterprise (Art. 3(23)) employs **fewer than 10 persons and has annual turnover or annual balance sheet total of no more than €2 million**. The directive does not say who confirms the exemption applies; that is the provider's call (see above). Build the accessible product anyway if you can: it costs little and customers and contracts often ask for it.
- **Transitional periods (Art. 32):** service contracts agreed before 28 June 2025 may continue without alteration until they expire, but no longer than five years from that date. Until 28 June 2030, service providers may keep using products they lawfully used before that date for similar services. Member States may let older self-service terminals run to the end of their useful life (at most 20 years). Whether your case qualifies is a question for the provider's lawyer.

*Terms:* the law text below says "compliant" / "not compliant" (PT: "conforme"). In the kit's WCAG terms: compliant ↔ *conformant*, not compliant ↔ *not conformant*; the kit's *partially conformant* matches the "partially compliant" status of the public-sector model statement (Implementing Decision (EU) 2018/1523, Annex, "Compliance status": fully / partially / not compliant), which this directive does not itself prescribe.

### What must be done

- Services meet the accessibility requirements in Annex I, Section III (all services) and Section IV (additional ones for specific services), Art. 4(3). Section III includes (d): support services give accessibility and assistive-technology information. Section IV covers electronic communications, including (a) real-time text.
- **Tell users how the service meets the requirements.** Art. 13(2) and Annex V(1): a general description, what is needed to understand how it works, and how the Annex I requirements are met, in the general terms and conditions **or an equivalent document**. Art. 13(2): public, in written and oral format, including in an accessible form, kept while the service runs.
- **Procedures** keep the service compliant as it changes (Art. 13(3)); Annex V(3): information showing that the service delivery process and its monitoring ensure compliance.
- **If the service is not compliant:** take the corrective measures, and **immediately inform the competent national authorities** of the Member States where the service is provided, with details (Art. 13(4)). On a reasoned request, provide information and cooperate (Art. 13(5)).
- **Fundamental alteration or disproportionate burden** (Art. 14): a provider may rely on it only after a documented assessment (criteria in Annex VI), kept **5 years** from the last time the service was provided (Art. 14(3)), renewed when the service changes and at least every five years (Art. 14(5)), with a notification to the authority (Art. 14(8); not for microenterprises). Listing a feature as "not yet available, here is a workaround" is a statement of fact, not an Art. 14 claim.

There is **no official template** for a private-sector accessibility statement in the EU. Annex V says what the information must cover; the kit's statement template is built from that and from EN 301 549 clause 12. Whether the statement counts as the "equivalent document" is for the provider's lawyer.

### Who checks and what it costs

Each Member State names its own authorities, sets its own fines and writes its own procedure. The directive only requires them to exist. See the country file (for Portugal: [pt.md](pt.md)).

### Local extras

Anything beyond the directive (extra statement content, complaint channels, consumer-law links) is national. Check the country file.

## EN 301 549: the technical standard

The reference used today is EN 301 549 v3.2.1 (WCAG 2.1 AA). v4.1.1 (WCAG 2.2 AA) is published but not yet cited in the Official Journal. Status and what changes in v4.1.1: [../en-301-549.md](../en-301-549.md); that file is the only place the status is kept.

What the kit does meanwhile: it aims at **WCAG 2.2 AA (v4.1.1)**, and uses **WCAG 2.1 AA (EN 301 549 v3.2.1, the version used in practice today)** as its working floor. That is the kit's choice, not a legal finding: the Act names no version. Because 2.2 AA includes everything in 2.1 AA (apart from the removed 4.1.1), one checklist covers both.

## Public sector (Directive (EU) 2016/2102)

Public bodies' websites and apps must meet the directive's accessibility requirements (Art. 4); content that meets EN 301 549 is presumed to conform (Art. 6). They must also publish an accessibility statement (Art. 7(1)). **Intranets and extranets are covered** if published, or substantially revised, after **23 September 2019** (Art. 1(4)(g) excludes only those published before that date). Recital 34 lets Member States extend this to other workplace intranets. Public bodies are therefore never "internal tool, no rules". Checked on EUR-Lex 2026-11-25 (Art. 4, Art. 6).

## Staff tools (Directive 2000/78/EC Art. 5)

For an internal tool used only by a private company's own staff, the EAA and 2016/2102 don't apply. But employers "shall take appropriate measures, where needed in a particular case, to enable a person with a disability to have access to, participate in, or advance in employment… unless such measures would impose a disproportionate burden". Recital 20 names "adapting premises and equipment". The directive never says "software", so internal tools are covered **by inference** from "equipment". Practical result: the duty is per person and per case, so the kit recommends keeping an internal tool fixable for when someone needs it. CJEU, 11 Apr 2013, joined C-335/11 and C-337/11 (HK Danmark): Art. 5 "must be interpreted as meaning that a reduction in working hours may constitute one of the accommodation measures"; whether the burden is disproportionate is for the national court ([EUR-Lex](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:62011CJ0335)). That is employment law, not the EAA; it shows accommodation isn't limited to premises and equipment.

## Several markets

How to combine them (decision for the kit):

**The product: one checklist, one gate.** Take the **highest WCAG version and level any market asks for**, plus the **union of non-WCAG extras** any market asks for (for example EN 301 549 clause 6 for calls, clause 12 for documentation and support). The kit never lowers the target below a market's requirement; the user may raise it.

**The organisation: per country.** The statement, contact point, complaints route, regulator, notification and fines are decided country by country. Items shared by several countries (the statement text, the support address) are done once and reused.

**Conflicts: one line each.** When two markets ask for different things, the kit writes the conflict in one line, proposes the option that serves accessibility best and satisfies both, and asks the user to confirm.

## A market with no file

If a market has no file in `references/law/`:

1. Say so plainly: "the kit has no verified legal file for X".
2. Use **WCAG 2.2 AA** as the baseline for the product.
3. List the legal side as **questions for a lawyer or the service provider** (who supervises, what must be published, what are the fines), not as answers.
4. Don't copy another country's rules by analogy. Facts found so far for the US are in [primary-sources.md](primary-sources.md), clearly marked as not a full country file. Brazil has its own file, [br.md](br.md).

## Worldwide

If the user says "worldwide", ask **which markets** they actually sell to. If the answer is "everywhere", use **EU + US** as the working set: the EU file here, and the US facts in [primary-sources.md](primary-sources.md) with the "no full file" warning.

## Sources

- Directive (EU) 2019/882 (EAA): [CELEX 32019L0882](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L0882), Art. 3, 4, 13, 14, 31, 32 and Annex V re-read in full on 2026-11-25.
- Directive (EU) 2016/2102: [CELEX 32016L2102](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016L2102), 2026-11-25.
- Directive 2000/78/EC: [CELEX 32000L0078](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32000L0078), 2026-11-25.
- Directive (EU) 2018/1972 Art. 2(5).
- Implementing Decision (EU) [2021/1339](https://eur-lex.europa.eu/eli/dec_impl/2021/1339/oj).
- EN 301 549 v3.2.1 and v4.1.1: sources in [../en-301-549.md](../en-301-549.md).
- More in [primary-sources.md](primary-sources.md).

Last checked: 2026-11-25
