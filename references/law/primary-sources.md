# Primary sources: how to check legal facts

This is guidance, not legal advice; check with a lawyer for your case.

**In short.** Legal facts come from the official text, with the date you read it. Summaries, trackers and blog posts help you find the text; they are not the answer.

## Rules

1. **EU acts:** EUR-Lex. **National law:** the official gazette or consolidated law (Portugal: Diário da República and dgsl.pt).
2. **Write the date checked** next to each fact. Law and status change.
3. **Mark secondary sources** (summaries, mirrors, trackers, blogs) as secondary. A secondary quote is provisional until verified.
4. **Re-check status facts before presenting them**, especially Official Journal citations of standards.
5. If you can't verify something, write **"to verify"**. Never fill the gap with a guess.

## Practical notes

- **EUR-Lex sometimes blocks scripted fetches.** The `/legal-content/EN/TXT/HTML/?uri=CELEX:…` page worked on 2026-11-25; if it is blocked, read it in a real browser.
- **ELI and CELEX links are stable.** CELEX numbers: year + type letter (L = directive) + number, e.g. `32019L0882` is Directive 2019/882. URL pattern: `https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32019L0882`. ELI pattern: `https://eur-lex.europa.eu/eli/dec_impl/2021/1339/oj`.
- **The ETSI PDFs of EN 301 549 v3.2.1 and v4.1.1 were downloadable and readable with `pdftotext` on 2026-11-25** (clause numbers in the kit were checked there). If a PDF is ever unreadable, say which copy you used instead.
- Status pages of public bodies (ETSI, the European Commission's AccessibleEU, national disability authorities) are good for dates; trackers are secondary.
- National law: compare the consolidated text with the Official Journal text for rectifications (a cross-reference can be off by one letter).

## Sources used in these files

| Topic | Source | Checked |
|---|---|---|
| EAA | [Directive (EU) 2019/882](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32019L0882) | 2026-11-24 |
| Calls (electronic communications) | Directive (EU) 2018/1972 Art. 2(5) | 2026-11-24 |
| Public sector | [Directive (EU) 2016/2102](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016L2102) | 2026-11-25 |
| Employers | [Directive 2000/78/EC](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32000L0078) | 2026-11-25 |
| EN 301 549 v3.2.1 citation | [Implementing Decision (EU) 2021/1339](https://eur-lex.europa.eu/eli/dec_impl/2021/1339/oj) | 2026-11-25 |
| EN 301 549 v4.1.1 | [ETSI PDF](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf) | 2026-11-25 |
| v4.1.1 status | [AccessibleEU, 7 Sep 2026](https://accessible-eu-centre.ec.europa.eu/content-corner/news/european-accessibility-standard-en-301-549-has-been-updated-2026-09-07_en); [ETSI press release, 17 Nov 2026](https://www.etsi.org/newsroom/press-releases/etsi-advances-digital-accessibility-across-europe-with-two-standards/) (announces EN 301 549 4th edition and EN 303 919; no OJ date); NDA Ireland not re-read: to verify | 2026-11-25 |
| Portugal | DL 82/2022 and DL 433/82 on [dgsl.pt](https://www.dgsl.pt); Diário da República (incl. Rect. 5/2023); Portaria 220/2023 on anacom.pt; [IDiPD form (ex-INR, I.P.)](https://idipd.mtsss.gov.pt/formulario-de-queixa-e-reclamacao-sobre-acessibilidade-a-produtos-e-servicos) | 2026-11-24 |

To re-check in January 2027: whether EUR-Lex or the Commission's list of harmonised standards now cites EN 301 549 v4.1.1 "in support of Directive (EU) 2019/882".

## Countries without a file yet: facts found so far

**Not a full country file.** These are the facts found while verifying claims on 2026-11-25. They don't say who enforces what, what fines apply, or what a business must publish. Treat the legal side as questions for a lawyer.

### United States

- **ADA Title II** (state and local governments), 28 CFR 35.200: WCAG 2.1 A + AA from **26 Apr 2027** for entities with population of 50,000 or more, and **26 Apr 2028** for smaller ones and special districts. The dates were moved by one year by an interim final rule, 91 FR 20902, 20 Apr 2026; comments closed 22 Jun 2026, so a final rule may still change them. Sources: [eCFR](https://www.ecfr.gov/current/title-28/part-35/subpart-H), [FR 2026-07663](https://www.federalregister.gov/d/2026-07663).
- **ADA Title III** (businesses open to the public): no web standard in the rule. The DOJ calls WCAG and Section 508 "helpful guidance" ([ada.gov, 2022, non-binding](https://www.ada.gov/resources/web-guidance/)).
- **Section 508** (federal), 36 CFR 1194 E205.4 / E207.2: WCAG **2.0** A + AA. E205.3 covers official-business "Intranet content designed as a Web page" ([Access Board](https://www.access-board.gov/ict/)).

### Brazil

- **LBI (Lei 13.146/2015) art. 63:** "É obrigatória a acessibilidade nos sítios da internet mantidos por empresas com sede ou representação comercial no País ou por órgãos de governo… conforme as melhores práticas e diretrizes de acessibilidade adotadas internacionalmente" ([planalto.gov.br](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm)). It names no version or level.
- **eMAG 3.1**, based on WCAG 2.0: eMAG 3.1 (April 2014); Portaria nº 3 of 7 May 2007 made it mandatory for Brazilian government sites and portals within SISP ([eMAG](https://emag.governoeletronico.gov.br)).
- **ABNT NBR 17225:2025** (web content and apps): 146 items: 96 requirements (WCAG levels A and AA) and 50 recommendations (AAA), based on WCAG 2.2; first edition 11 Mar 2025 (read in the ABNT document; [Ceweb.br](https://ceweb.br/projetos/norma-abnt/)). **Unverified** whether any law makes it mandatory; ABNT says its documents are voluntary unless cited in regulation.

Last checked: 2026-11-25
