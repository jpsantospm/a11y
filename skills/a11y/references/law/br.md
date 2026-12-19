# Brazil: LBI art. 63 and the federal eMAG

This is guidance, not legal advice; check with a lawyer for your case.

**In short.** Brazil has **no EU-style regime** here (the EAA and its supervisors do not apply). The duty comes from the Lei Brasileira de Inclusão (LBI, Lei 13.146/2015) **art. 63**: websites kept by companies with a seat or commercial representation in Brazil, and by government bodies, must be accessible "conforme as melhores práticas e diretrizes de acessibilidade adotadas internacionalmente". It names no standard or version, and no sanction of its own. The Ministério Público Federal (MPF) said on 2026-06-10 that the federal government has not defined the technical parameters, which makes inspection and punishment unworkable. Enforcement today is by court action (ação civil pública). A bill that would add fines (PL 981/2022) is **pending, not law**. The kit recommends the target **WCAG 2.2 AA** (NBR 17225, a voluntary ABNT standard, is the Brazilian benchmark; its WCAG 2.2 base is **to verify**); add **eMAG 3.1** for federal-executive work. Several markets: [eu.md](eu.md).

## What must be done

- **Art. 63 LBI:** accessibility is mandatory on "sítios da internet" kept by companies with seat or commercial representation in Brazil, or by government bodies, so people with disabilities reach the information (planalto text read 2026-12-19; no amendment found). § 1: sites must show an accessibility symbol prominently. The text says "sítios da internet" only; it names no apps. Whether apps are covered is **to verify** (a court decision or a regulation that says so).
- **No named standard.** Art. 63 and Decreto 5.296/2004 art. 47 name no standard, version or level. No regulating decree for art. 63 was found, and the MPF's 2026 action says none exists. **To verify:** a DOU search (in.gov.br, "artigo 63" "13.146", decreto or portaria, July to December 2026) before the kit says "no regulation exists".
- **Government sites:** Decreto 5.296/2004 art. 47 makes accessibility mandatory on public-administration portals and sites, for users with visual impairment (full access to the information); art. 48 ties public financing to it. No "revogado" tag on the planalto page; whether a later act revoked it is **to verify** (the "Vide/Revogado" box on planalto or LexML).
- **Federal executive (eMAG 3.1, April 2014, based on WCAG 2.0):** the gov.br eMAG page says Portaria SLTI nº 3, of 7 May 2007, made it mandatory for sites and portals of the federal administration within SISP. The portaria's PDF could not be read: the exact scope wording is **to verify** (read the portaria on gov.br). It does not bind private companies, states or municipalities by itself (inference; confirm with the portaria text). eMAG drops the A/AA/AAA levels and allows no exceptions. No newer version found.
- **ABNT NBR 17225:2025** (first edition 11 March 2025, "Acessibilidade em conteúdo e aplicações web – Requisitos"): **voluntary**. No law, decree, portaria or normative instruction found that makes it mandatory. The MPF itself says Brazil "já possui instruções … na norma NBR 17.225/2025", but the federal government "ainda precisa tornar tais parâmetros obrigatórios". The MPF, and the court in its case (per a search snippet, not read in the decision), use it as the technical reference: a benchmark in practice, not a legal requirement. **To verify:** a DOU search for acts citing "NBR 17225" (January 2025 to December 2026).
- **WCAG base of NBR 17225:** WCAG 2.2, 146 items (96 requirements for levels A and AA, 50 recommendations), per secondary sources and earlier notes. **To verify against the standard itself** (read it free at abntcolecao.com.br/mpf/grid.aspx, or buy it at abntcatalogo.com.br): WCAG version, edition, status, the item counts and any clause saying it does not replace law. Native mobile apps have their own standard, **NBR 17060** (2022); both are linked from gov.br.
- **Practical target:** because no law names a standard, the kit recommends WCAG 2.2 AA (backward compatible with 2.0 and 2.1 AA), NBR 17225 as the Brazilian benchmark, and eMAG 3.1 on top for federal-executive work. This is a recommendation, not a legal text.

## Who checks and what it costs

- **No administrative supervisor and no fine under art. 63.** The text has no sanction clause and names no authority.
- **Court route:** LBI art. 79 § 3: the Defensoria Pública and the Ministério Público "tomarão as medidas necessárias à garantia dos direitos previstos nesta Lei". Art. 98 (changing Lei 7.853/1989 art. 3): collective and diffuse actions may be filed by the Ministério Público, the Defensoria Pública, the Union, states, municipalities, the Federal District, and associations set up over a year ago (ação civil pública).
- **Pending case:** ação civil pública nº 5017981-57.2026.4.03.6100 (Justiça Federal, São Paulo), filed by an MPF office against the Union (MPF page, 2026-06-10). It asks the court to order regulation of art. 63 in 60 days, a transition plan for the Union's own sites, and collective moral damages of at least R$ 144 million. Conjur (secondary, 2026-07-08) reports a liminar: a 180-day transition plan for federal sites, with a daily fine of R$ 10,000. **To verify:** the liminar text in the case file (the MPF page speaks of 120 days for the plan; the report says 180). It is a case against the Union, not a rule for private companies.
- **Criminal route, unclear:** LBI art. 88 punishes practising, inducing or inciting discrimination because of disability (1 to 3 years, and a fine; the judge may order pages on the internet taken down, § 3). **To verify:** whether an inaccessible site can count as discrimination under art. 88 (no decision found; the text needs intent).
- **Consumer law (CDC, Lei 8.078/1990):** **to verify.** Not read. Confirm CDC arts. 6, 14 and 39 on planalto, and a court decision about a website.
- **Court decisions on website inaccessibility:** none read. A TRF3 acórdão citing art. 63 appeared in search and could not be opened: **to verify.**
- **Pending, not law: PL 981/2022** (Senate). The Senate committee CCT approved it on 2 December 2026 in a terminative decision; it goes to the Câmara unless an appeal to the Senate floor is filed. It amends the LBI to cover sites and apps (mobile included), with a complaint channel and sanctions of "multa de até 10% do faturamento, suspensão ou proibição de funcionamento" ([Rádio Senado](https://www.senado.leg.br/radio/1/noticia/2026/12/02/cct-aprova-proposta-que-torna-obrigatoria-acessibilidade-em-sites-e-aplicativos)). The details (warning before the fine, authority set later by regulation, in force 180 days after publication) come from a trade-press report: **to verify** in the bill text on senado.leg.br. Re-check its status before relying on it.

## Local extras

- **Accessibility symbol (art. 63 § 1):** sites "devem conter símbolo de acessibilidade em destaque". What counts as the symbol is **to verify**.
- **Financing:** art. 64 LBI: observing art. 63 is a condition for financing under art. 54 III (public financing or tax-waiver projects).
- **Statement:** no Brazilian rule on an accessibility statement was found. The kit's statement stays good practice. Kit advice (no rule found): its complaints paragraph points to the company's own channel, then to the Ministério Público or the Defensoria Pública.
- **Not read yet (to verify):** Lei 14.129/2021 (Governo Digital) art. 3 I, "serviços digitais, acessíveis inclusive por dispositivos móveis" (third-party copies only); Lei 12.527/2011 art. 8 § 3 VIII; Decreto 12.198/2024; whether IN SGD/ME nº 94/2022 (ICT procurement) requires accessibility.
- **Copyright:** gov.br links NBR 17225 to a third-party PDF. Do not copy or redistribute the standard.

## Sources

- LBI, Lei 13.146/2015: [planalto.gov.br](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm) (arts. 3, 4, 54, 55, 63, 64, 79, 88, 93, 98, 127 read on 2026-12-19; the site blocks scripted fetches).
- Decreto 5.296/2004: [planalto.gov.br](https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/decreto/d5296.htm) (arts. 47, 48 read on 2026-12-19).
- eMAG 3.1: [emag.governoeletronico.gov.br](https://emag.governoeletronico.gov.br).
- MPF, 2026-06-10: [mpf.mp.br](https://www.mpf.mp.br/o-mpf/unidades/pr-sp/noticias/mpf-exige-que-a-uniao-defina-regras-para-garantir-acessibilidade-em-sites-publicos-e-privados).
- NBR 17225: [NIC.br release, 2025-03-11](https://nic.br/noticia/releases/desenvolvida-com-coordenacao-do-ceweb-br-nova-norma-da-abnt-estabelece-requisitos-para-melhorar-a-acessibilidade-de-sites); [Ceweb.br](https://ceweb.br/projetos/norma-abnt/); ABNT's own catalogue could not be read.
- Secondary: [Conjur, 2026-07-08](https://conjur.com.br/2026-jul-08/uniao-deve-implementar-adaptacoes-de-acessibilidade-nos-sites-federais-2) (liminar).
- PL 981/2022: Rádio Senado link above.
- How to check these: [primary-sources.md](primary-sources.md).

Last checked: 2026-12-19
