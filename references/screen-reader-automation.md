# Screen-reader automation

**Do this:** automate what is cheap and stable (lint, axe, aria snapshots). Test real screen readers by hand before each release. Treat any automated screen-reader run as a smoke test, never as proof.

**If you don't:** live-region and focus regressions show up only after release.

Everything below is as of 2026-11; tools are pre-1.0 and change fast.

## Options

| Option | Checks | Verdict |
|---|---|---|
| Playwright `toMatchAriaSnapshot` | Roles, names, states | Yes: cheap, deterministic, Linux CI |
| axe (`@axe-core/playwright`) | Rules on the live DOM | Yes: the per-PR base |
| JSX/Vue/Angular a11y lint | Static markup | Yes: author time |
| Guidepup + real NVDA (Windows runner) | Spoken text, focus | Best real-reader bet, if one is built |
| Guidepup + real VoiceOver (macOS runner) | Same | Slow and flaky; optional |
| Guidepup + Orca (Linux) | Same | Tiny audience; smoke test only |
| Virtual screen reader (jsdom) | Simulated speech from the DOM | A simulation: no modal behaviour |
| W3C AT Driver | Standard remote-control protocol | Not ready |
| Hosted real readers (Assistiv Labs) | NVDA, JAWS, VoiceOver, TalkBack | Paid service; the only route to automated JAWS |

## Guidepup facts (v0.40.0, 2026-11)

- Drives the real reader (VoiceOver through AppleScript). VoiceOver start takes about 25 s, up to 70 s, per test. Its own example config uses 5 retries, one worker, headed browsers.
- The spoken log is text queued for speech; it does not prove a person heard it. Assert with `toContain`, not equality.
- CI needs a hosted macOS runner, pinned OS and tool versions; a `-latest` label can change macOS under you. macOS minutes cost about 10× Linux on GitHub.
- Never disable SIP on a developer laptop.

## Which reader first

WebAIM survey #11 (July–August 2026, 1 780 responses, self-selected screen-reader users): primary desktop reader JAWS 55.0%, NVDA 32.9%, VoiceOver 6.5%, Orca 1.4%. In Europe JAWS and NVDA are about equal (42.8% vs 42.3%). On mobile VoiceOver is 72.2%. This says nothing about one product's audience.

## Stays manual

iOS VoiceOver on Mobile Safari · macOS/iOS Voice Control (axe covers only the name part, 2.5.3) · TalkBack, JAWS, Narrator · comprehension in the user's language, reading order, braille · real users.

## Layered recommendation

1. Lint + axe on every PR.
2. Aria snapshots of a few structural contracts (`h1`, landmarks, form labels, dialog name).
3. Skip the virtual reader unless you want component-level name checks.
4. At most one small non-blocking real-reader job (NVDA + Chromium on Windows first).
5. A manual checklist for the rest.

A team may drop the real-reader job to save cost and run a manual NVDA pass before each release instead. The risk is that regressions surface only then.

Sources: [Guidepup](https://github.com/guidepup/guidepup) · [Playwright aria snapshots](https://playwright.dev/docs/aria-snapshots) · [WebAIM survey #11](https://webaim.org/projects/screenreadersurvey11/) · [W3C AT Driver](https://github.com/w3c/at-driver) · [GitHub Actions minute multipliers](https://docs.github.com/en/billing/reference/actions-minute-multipliers)

Last checked: 2026-11-25
