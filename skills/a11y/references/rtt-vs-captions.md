# Real-time text vs captions

**Do this:** if the product has two-way voice calls, plan **real-time text (RTT)**: text sent as it is typed, both directions, next to the voice. Captions do not replace it.

**If you don't:** a person who cannot speak or hear well cannot take part, and the standard's clause is unmet. Until it ships, list it as "not yet available" in the accessibility statement, with a workaround.

- Speech-to-text **captions** help someone who cannot hear. They do not let someone who cannot speak reply.
- WCAG 1.2.4 (live captions) is not intended to require captions for two-way calls between people ([Understanding 1.2.4](https://www.w3.org/WAI/WCAG22/Understanding/captions-live.html)).
- Captions are only a recommendation in EN 301 549 6.1.4 (delay ≤ 2 s if offered).

Clause numbers are EN 301 549 v4.1.1 (see [en-301-549.md](en-301-549.md)).

## What requires RTT

| Clause | Says |
|---|---|
| 6.2.1.1 | Two-way RTT wherever there is two-way voice; no hardware exception for software |
| 6.0.2 | 6.2 applies to a client in a terminal with text handling (accepts and shows text); a phone or laptop qualifies |
| 6.7.1 | Total conversation: voice plus video must also offer RTT (not in v3.2.1) |

## Design constraints

| Clause | Constraint |
|---|---|
| 6.2.1.2 | Voice and text at the same time |
| 6.2.2.x | Text from each source, and sent text, shown with sources indicated; active communicators indicated; audio-activity indicator |
| 6.2.4 | Text out within 500 ms |
| 6.2.5 | Enter and erase text, erasing from the current end (new in v4.1.1) |
| 6.2.7 | Latin-1, the characters of the regions where used, platform emoji, U+FFFD for unsupported or lost characters (new in v4.1.1) |
| 6.2.8 | RTT input in every way the ICT offers general text input (new in v4.1.1) |
| 6.2.9 | Ready whenever voice is; a call can be requested with RTT, answered with RTT, or upgraded to RTT **by any party** (new in v4.1.1) |
| 6.2.6 | Receive and process 90 characters/s from at least 3 sources: multiparty calls only |

## Interoperability

6.2.10 and 6.7.2 apply where the product connects to other ICT for voice. Two clients of one closed system probably do not trigger them (a client may be limited to one communication system, clause 3.1). If an auditor disagrees, document the text transport used.

## Related

6.5.5 audio-activity indicator · 6.5.6 indication of all active communicators including those signing (reworded from v3.2.1's sign-language speaker identification; manual trigger allowed) · 6.5.2–6.5.4 video floors · 6.1.1 and 6.1.2 voice bandwidth · 6.6 is a recommendation ("should").

## EAA angle

The RTT duty in Directive (EU) 2019/882 Annex I §IV(a) falls on **electronic communications services**. Directive (EU) 2018/1972 Art. 2(5) excludes a call that is "merely a minor ancillary feature" of another service. Which applies is a **legal question** for the service provider. Planning RTT anyway is reasonable: the technical standard asks for it.

## Stating the gap

List it as "not yet available", workaround (chat after the call, support address), planned fix. Do **not** call it an Art. 14 disproportionate-burden exception: that needs a documented assessment kept five years and notification to the authority. Remove the line in the same change that ships RTT. See [accessibility-statement.md](accessibility-statement.md).

Sources (clause numbers read in the ETSI PDFs of v4.1.1 and v3.2.1 on 2026-11-25): [EN 301 549 v4.1.1](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf) · [Directive 2019/882](https://eur-lex.europa.eu/eli/dir/2019/882/oj) · [Directive 2018/1972](https://eur-lex.europa.eu/eli/dir/2018/1972/oj) · [Understanding 1.2.4](https://www.w3.org/WAI/WCAG22/Understanding/captions-live.html)

Last checked: 2026-11-25
