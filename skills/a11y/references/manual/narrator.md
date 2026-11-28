# Narrator (Windows)

> **Draft.** Not yet checked against a real session. Verify the commands on your own setup before relying on them; the four minimum guides in [README.md](README.md) are final.

Built into Windows. Use it with **Edge**. Official: [Complete guide to Narrator](https://support.microsoft.com/en-us/windows/complete-guide-to-narrator-e4397a0d-ef4f-b386-d8ae-c172f109bdb1).

## Turn on and off

- Windows logo key+Control+Enter toggles Narrator. ([Appendix B](https://support.microsoft.com/en-us/accessibility/windows/narrator/appendix-b-narrator-keyboard-commands-and-touch-gestures)).
- Or Settings → Accessibility → Narrator.
- The **Narrator key** is **Caps Lock or Insert** by default (Microsoft's guide). Below, Narrator = either.
- Turn speech off (the caption stays): Narrator+Shift+S ([Appendix B](https://support.microsoft.com/en-us/accessibility/windows/narrator/appendix-b-narrator-keyboard-commands-and-touch-gestures)).

## Commands for a web check (scan mode)

Narrator's **scan mode** works like browse mode: it is on by default for web pages and toggles with Narrator key+Space. Scan mode also turns on automatically in Chrome and Firefox, and turns off by itself in edit fields ([Chapter 3](https://support.microsoft.com/en-us/accessibility/windows/narrator/chapter-3-using-scan-mode)).

| Task | Keys |
|---|---|
| Toggle scan mode | Narrator+Space |
| Next / previous item | Down / Up arrow (scan mode) |
| Next heading / landmark / link / button / form field | H / D / K / B / F (scan mode; Shift reverses; 1 to 9 jump by heading level) |
| Read from here | Narrator+R (Narrator+Down starts from the beginning of the document) |
| Stop speech | Ctrl |
| Activate | Enter or Space |
| List of landmarks / headings / links | Narrator+F5 / F6 / F7 ([Chapter 5](https://support.microsoft.com/en-us/accessibility/windows/narrator/chapter-5-navigation)) |
| Narrator commands list (Help) | Narrator+F1 ([Appendix B](https://support.microsoft.com/en-us/accessibility/windows/narrator/appendix-b-narrator-keyboard-commands-and-touch-gestures)). Narrator+1 toggles input learning, not Help |

## Gotchas

- Narrator's keys changed between Windows versions; check the guide for your build.
- Narrator is the easiest way to run a quick screen-reader pass on a Windows PC that has no NVDA, but it is not the minimum set: users with a reader mostly use NVDA or JAWS.
- Use Edge: it's the browser Narrator is tested against.

Last checked: 2026-11-25
