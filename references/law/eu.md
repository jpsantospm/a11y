# EU law: what a product must do

**In short.** If you sell a service to consumers in the EU (a web shop, a subscription, banking, e-books, passenger transport and similar), the European Accessibility Act (EAA) has applied to you since **28 June 2025**. Your product must be accessible, you must publish how it meets the requirements, and you must tell the national authority if it doesn't. The technical yardstick is EN 301 549, which for the web means **WCAG 2.1 AA today**. Public bodies follow a separate directive and cover their intranets too. Staff tools are not under the EAA, but employers must still adapt work for a disabled employee.

Which rules apply to you is decided by the **service provider** (the business that sells the service), not by the team that builds the app. Questions about exemptions are legal questions: pass them to the provider.

## The EAA (Directive (EU) 2019/882)

### Who it applies to

- **Services in scope** include e-commerce services (Art. 3(23)): for example an online subscription sale needs accessible identification, security, payment and accessibility information. Electronic communications services are in scope too, but calls that are only "a minor ancillary feature" of another service are not (Directive (EU) 2018/1972 Art. 2(5)). Whether a feature is that minor is a legal judgement for the provider.
- **Since 28 June 2025** for services (Art. 4(5)).
- **Microenterprise exemption:** services provided by a microenterprise are exempt. A microenterprise has **fewer than 10 staff and turnover or balance sheet of €2 million or less**. The provider must confirm it applies. Build the accessible product anyway if you can: it costs little and customers and contracts often ask for it.
- **Transitional periods** (for example contracts signed before the date, self-service terminals): not in the sources checked for this kit. **To verify** on EUR-Lex (Directive 2019/882 Art. 32) before telling anyone how long they have.

### What must be done

- Services meet the accessibility requirements in Annex I, sections III and IV (Art. 4(5)). Section III includes (d): support services give accessibility and assistive-technology information. Section IV covers electronic communications, including (a) real-time text.
- **Tell users how the service meets the requirements** (Annex V): how it meets them, how it works, and (3) how compliance is monitored. Put it in the general terms and conditions **or an equivalent document**, available in writing and orally, in an accessible form.
- **Procedures** keep the service compliant as it changes (Art. 13).
- **If the service is not compliant, inform the competent authorities immediately**, with details and the corrective measures (Art. 13(4)).
- **Fundamental alteration or disproportionate burden** (Art. 14): a provider may claim it only with a written assessment, kept **5 years**, and a notification to the authority. Listing a feature as "not yet available, here is a workaround" is a statement of fact, not an Art. 14 claim.

There is **no official template** for a private-sector accessibility statement in the EU. Design it from the list above and from EN 301 549 clause 12.

### Who checks and what it costs

Each Member State names its own authorities, sets its own fines and writes its own procedure. The directive only requires them to exist. See the country file (for Portugal: [pt.md](pt.md)).

### Local extras

Anything beyond the directive (extra statement content, complaint channels, consumer-law links) is national. Check the country file.

## EN 301 549: the technical standard

**Current reference for the EAA: EN 301 549 v3.2.1 (2021)**, whose web clause is WCAG 2.1 AA. v3.2.1 is cited in the Official Journal by Implementing Decision (EU) [2021/1339](https://eur-lex.europa.eu/eli/dec_impl/2021/1339/oj) **under the Web Accessibility Directive (public sector)**. The KB research on 2026-11-24 found no act citing a version "in support of" the EAA; this is the open point to **re-check** (see below).

**v4.1.1 was published by ETSI in September 2026** and is based on WCAG 2.2. It is **not yet cited in the Official Journal** (checked 2026-11-24/25, secondary status pages). Expected citation: 16 Dec 2026 (NDA Ireland) or 22 Jan 2027 (a tracker, secondary). **Re-check on EUR-Lex in January 2027**, and before any claim of conformity.

What the kit does meanwhile: it aims at **WCAG 2.2 AA (v4.1.1)** and treats **WCAG 2.1 AA (v3.2.1)** as the legal floor. Because 2.2 AA includes everything in 2.1 AA, one checklist covers both.

What changes in v4.1.1, in short (clause text read on the Government of Canada's verbatim reproduction, because the ETSI PDF was not readable):

- Clause 9 (web) maps WCAG 2.2 A/AA one to one (new: 2.4.11, 2.5.7, 2.5.8, 3.2.6, 3.3.7, 3.3.8). **4.1.1 Parsing is removed.**
- New **9.7**: a page must not block or override the user's display preferences (forced colours, contrast, text size and so on) unless essential. Never lock zoom (`maximum-scale=1`). Automated tools don't test it.
- Clause **12.3** (documentation and support) replaces v3's "effective communication": if there is an official web page about the service, its documentation links (directly or onward) to information on accessibility features, how to use them and how to get support. A footer link is the standard's own example. **12.2**: information and support must themselves meet clause 9.
- **4.2.11**: accessibility features must not cost the user privacy.
- **5.3**: biometrics must never be the only means of identification (matters if passkeys or WebAuthn are used).
- Clause 6 (calls): new total-conversation and real-time-text rules; 6.6 is downgraded to a recommendation. Relevant only for products with calls.

## Public sector (Directive (EU) 2016/2102)

Public bodies' websites and apps must meet EN 301 549 and publish an accessibility statement. **Intranets and extranets are covered** if published, or substantially revised, after **23 September 2019** (Art. 1(4)(g) excludes only those published before that date). Recital 34 lets Member States extend this to other workplace intranets. Public bodies are therefore never "internal tool, no rules". Checked on EUR-Lex 2026-11-25.

## Staff tools (Directive 2000/78/EC Art. 5)

For an internal tool used only by a private company's own staff, the EAA and 2016/2102 don't apply. But employers "shall take appropriate measures, where needed in a particular case, to enable a person with a disability to have access to, participate in, or advance in employment… unless such measures would impose a disproportionate burden". Recital 20 names "adapting premises and equipment". The directive never says "software", so internal tools are covered **by inference** from "equipment". Practical result: the duty is per person and per case, so an internal tool must be fixable when someone needs it. Not checked: CJEU C-335/11 (HK Danmark) on how broad "accommodation" is.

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
4. Don't copy another country's rules by analogy. Facts found so far for the US and Brazil are in [primary-sources.md](primary-sources.md), clearly marked as not a full country file.

## Worldwide

If the user says "worldwide", ask **which markets** they actually sell to. If the answer is "everywhere", use **EU + US** as the working set: the EU file here, and the US facts in [primary-sources.md](primary-sources.md) with the "no full file" warning.

## Sources

- Directive (EU) 2019/882 (EAA): [CELEX 32019L0882](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32019L0882), read in a browser 2026-11-24.
- Directive (EU) 2016/2102: [CELEX 32016L2102](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016L2102), 2026-11-25.
- Directive 2000/78/EC: [CELEX 32000L0078](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32000L0078), 2026-11-25.
- Directive (EU) 2018/1972 Art. 2(5).
- Implementing Decision (EU) [2021/1339](https://eur-lex.europa.eu/eli/dec_impl/2021/1339/oj).
- EN 301 549 v4.1.1: [ETSI PDF](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf); status: [AccessibleEU, 7 Sep 2026](https://accessible-eu-centre.ec.europa.eu/content-corner/news/european-accessibility-standard-en-301-549-has-been-updated-2026-09-07_en).
- More in [primary-sources.md](primary-sources.md).

Last checked: 2026-11-25
