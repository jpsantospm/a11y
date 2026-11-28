# Voice Access (Android)

> **Draft.** Not yet checked against a real session. Verify the commands on your own setup before relying on them; the four minimum guides in [README.md](README.md) are final.

Google's voice-command feature. Use it with **Chrome**. Official: [Get started with Voice Access spoken commands](https://support.google.com/accessibility/android/answer/6151848).

## Turn on and off

- Needs the Voice Access app from Google Play on most devices; it's built in on some. Languages: English, Spanish, German, Italian, French, Portuguese, Japanese (Google's page).
- Version 17.0 or higher: Settings → Accessibility → Voice Access → turn on **Voice Access shortcut**. A floating button appears; tap it to start or stop listening.
- Other ways to start: say "Hey Google, start Voice Access" (if "Hey Google" is on), or the notification tray.
- Pause: say "Stop listening" or tap the shortcut. Turn off: Settings → Accessibility → Voice Access → off (removing the shortcut also turns it off in 17.0+).

## Commands for a web check

| Task | Say |
|---|---|
| Show a number on each control | "Show numbers" (not on by default; stays visible until you say "Hide numbers"; "Show labels" suggests names) ([Voice Access commands](https://support.google.com/accessibility/android/answer/6151854)) |
| Activate by name | "Tap *Sign in*" |
| Activate by number | "Tap 12" |
| Scroll | "Scroll down" / "Scroll up" |
| Go back / go home | "Go back" / "Go home" |
| Type in the field | "Tap *Email*", then speak the text |
| Stop listening | "Stop listening" |
| Show the list of commands | "What can I say?" or "Show all commands" |

## What to look for

Same as Voice Control: each control answers to its visible name (WCAG 2.5.3), and icon-only controls are reachable by number and have a sensible accessible name. Check that nothing requires a drag, or a multi-finger or path-based gesture, without another way (WCAG 2.5.7 Dragging Movements, 2.5.1 Pointer Gestures).

## Gotchas

- Voice Access runs on top of TalkBack's accessibility tree, but not together with it in a pass; turn TalkBack off.
- Noisy rooms make it fail: use a quiet room, or you will report recognition errors as page bugs.

Last checked: 2026-11-25
