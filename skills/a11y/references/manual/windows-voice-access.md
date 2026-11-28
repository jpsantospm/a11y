# Voice access (Windows 11)

> **Draft.** Not yet checked against a real session. Verify the commands on your own setup before relying on them; the four minimum guides in [README.md](README.md) are final.

Microsoft's built-in voice control. Use it with **Edge** or Chrome. Official: [Use voice access to control your PC & author text with your voice](https://support.microsoft.com/en-us/topic/use-voice-access-to-control-your-pc-author-text-with-your-voice-4dcd23ee-f1b9-4fd1-bacc-862ab611f55d), plus its "Voice access command list".

## Turn on and off

- Settings → Accessibility → Speech → Voice access. First run shows a welcome screen and downloads a speech model (needs an internet connection for that step) ([Set up voice access](https://support.microsoft.com/en-us/accessibility/windows/voice-access/set-up-voice-access)).
- Or open Windows search, type "voice access" and select Open. (Windows logo key+Ctrl+S starts the older Windows Speech Recognition, not voice access.)
- Pause and resume with "Voice access sleep" / "Voice access wake up"; say "Turn off voice access" or use the same settings page to close it.
- It's separate from Narrator. Don't run both in a pass.

## Commands for a web check

Phrases from Microsoft's [Voice access command list](https://support.microsoft.com/en-us/accessibility/windows/voice-access/voice-access-command-list).

| Task | Say |
|---|---|
| Show a number on each control | "Show numbers" |
| Activate by number | "Click 12" or just "12" |
| Activate by name | "Click *Sign in*" |
| Scroll | "Scroll down" |
| Go back | "Press Alt Left" (the command list has "Press <key1> <key2>"; it has no browser "Go back" command) |
| Type | Click the field, then speak the text |
| Hide the numbers | "Hide numbers" or "Cancel" |
| List commands | "What can I say" or "Show all commands" |

## What to look for

Same as Voice Control and Voice Access: each control answers to its visible name (WCAG 2.5.3), icon-only controls are reachable by number, nothing depends on hover. Numbers re-appear when the page changes; a dialog should keep numbers inside the dialog.

## Gotchas

- Language support varies; check that your test language is supported before reporting recognition problems.
- It needs a microphone and (for the first setup) a connection to download the model.

Last checked: 2026-11-25
