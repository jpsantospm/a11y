# Voice access (Windows 11)

Microsoft's built-in voice control. Use it with **Edge** or Chrome. Official: [Use voice access to control your PC & author text with your voice](https://support.microsoft.com/en-us/topic/use-voice-access-to-control-your-pc-author-text-with-your-voice-4dcd23ee-f1b9-4fd1-bacc-862ab611f55d), plus its "Voice access command list".

## Turn on and off

- Settings → Accessibility → Speech → Voice access. First run downloads a speech model and shows a short setup. *To verify the path on your Windows build.*
- Or press Windows logo key+Ctrl+S. *To verify.*
- Pause and resume with "Voice access sleep" / "Voice access wake up" (*to verify the phrases*); turn it off from the toolbar at the top of the screen or the same settings page.
- It's separate from Narrator. Don't run both in a pass.

## Commands for a web check

*All phrases below are to verify against Microsoft's "Voice access command list".*

| Task | Say |
|---|---|
| Show a number on each control | "Show numbers" |
| Activate by number | "Click 12" |
| Activate by name | "Click *Sign in*" |
| Scroll | "Scroll down" |
| Go back | "Go back" |
| Type | Click the field, then speak the text |
| Hide the numbers | "Hide numbers" |
| List commands | "What can I say?" |

## What to look for

Same as Voice Control and Voice Access: each control answers to its visible name (WCAG 2.5.3), icon-only controls are reachable by number, nothing depends on hover. Numbers re-appear when the page changes; a dialog should keep numbers inside the dialog.

## Gotchas

- Language support varies; check that your test language is supported before reporting recognition problems.
- It needs a microphone and (for the first setup) a connection to download the model.

Last checked: 2026-11-25
