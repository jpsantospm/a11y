# Screen-reader automation

**Do this:** automate what is cheap and stable (lint, axe). Test real screen readers by hand before each release. Treat any automated screen-reader run as a smoke test, never as proof.

**If you don't:** live-region and focus regressions show up only after release.

Everything below is as of 2026-11; tools are pre-1.0 and change fast.

## Options

| Option | Checks | Verdict |
|---|---|---|
| Playwright `toMatchAriaSnapshot` | Roles, names, states | Yes: cheap, deterministic, Linux CI |
| axe (`@axe-core/playwright`) | Rules on the live DOM | Yes: the per-PR base |
| JSX/Vue/Angular a11y lint | Static markup | Yes: author time |
| Guidepup + real NVDA (Windows runner) | Spoken text, focus | Best real-reader bet, if one is built |
| Guidepup + real VoiceOver (macOS runner) | Same | Not measured here; optional |
| Guidepup + Orca (Linux) | Same | Tiny audience; smoke test only |
| Virtual screen reader | Simulated speech from the DOM | A screen reader simulator for testing; no substitute for real screen readers ([source](https://github.com/guidepup/virtual-screen-reader)) |
| W3C AT Driver | Remote-control protocol for assistive tech | Editor's Draft (W3C Browser Testing and Tools WG); not a standard yet ([source](https://w3c.github.io/at-driver)) |
| Hosted real readers (Assistiv Labs) | NVDA, JAWS, VoiceOver, TalkBack | Paid hosted service that offers JAWS, which Guidepup doesn't automate (Guidepup supports NVDA, VoiceOver, Orca, and its virtual reader) ([support matrix](https://www.guidepup.dev/docs/reference/support-matrix)) |

## Guidepup facts (v0.40.0, 2026-11)

- Drives the real reader (NVDA on Windows, Orca on Linux, VoiceOver on macOS). Its Playwright config runs tests serially and forces headed browsers; the example uses `timeout: 5 * 60 * 1000, retries: 2` ([guidepup-playwright](https://github.com/guidepup/guidepup-playwright)). VoiceOver start-up time and flakiness figures: to verify on your own runner (not confirmed in Guidepup's docs).
- The spoken log is text queued for speech; it does not prove a person heard it. Assert with `toContain`, not equality.
- CI needs a hosted macOS runner, pinned OS and tool versions; a `-latest` label can change macOS under you. On GitHub-hosted runners the macOS rate ($0.062/min) is about 10× the Linux 2-core rate ($0.006/min), per the page below on 2026-11-25.
- Guidepup's setup guide says disabling System Integrity Protection has "serious security implications"; the kit recommends not doing it on a developer laptop.

## Which reader first

WebAIM survey #11 (July–August 2026, 1 780 responses, self-selected screen-reader users): primary desktop reader JAWS 55.0%, NVDA 32.9%, VoiceOver 6.5%, Orca 1.4%. In Europe JAWS and NVDA are about equal (42.8% vs 42.3%). Of respondents who commonly use a mobile reader, 72.2% use VoiceOver. This says nothing about one product's audience.

## Stays manual

iOS VoiceOver on Mobile Safari · macOS/iOS Voice Control (axe covers only the name part, 2.5.3) · TalkBack, JAWS, Narrator · comprehension in the user's language, reading order, braille · real users.

## Layered recommendation

1. Lint + axe on every PR (the kit's gate).
2. Skip the virtual reader unless you want component-level name checks.
3. At most one small non-blocking real-reader job (NVDA + Chromium on Windows first). The kit does not ship one.
4. A manual checklist for the rest (`manual/README.md`).

A team may drop the real-reader job to save cost and run a manual NVDA pass before each release instead. The risk is that regressions surface only then.

Sources: [Guidepup](https://github.com/guidepup/guidepup) · [Playwright aria snapshots](https://playwright.dev/docs/aria-snapshots) · [WebAIM survey #11](https://webaim.org/projects/screenreadersurvey11/) · [W3C AT Driver](https://github.com/w3c/at-driver) · [GitHub Actions runner pricing](https://docs.github.com/en/billing/reference/actions-minute-multipliers) · [Guidepup setup](https://github.com/guidepup/setup) · [Guidepup Playwright](https://github.com/guidepup/guidepup-playwright)

Last checked: 2026-11-25
