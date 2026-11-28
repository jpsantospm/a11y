# Voice Control (macOS, iOS and iPadOS)

> **Draft.** Not yet checked against a real session. Verify the commands on your own setup before relying on them; the four minimum guides in [README.md](README.md) are final.

Apple's voice-command feature for people who can't use hands or touch. Use it with **Safari**. Official: [Use Voice Control on iPhone](https://support.apple.com/guide/iphone/control-iphone-with-your-voice-iph2c21a3c88/ios), [on Mac](https://support.apple.com/guide/mac-help/use-voice-control-mchl2a1a6b9b/mac).

## Turn on and off

- iOS: Settings → Accessibility → Voice Control → Set Up Voice Control, then follow the onscreen steps (Apple's page).
- macOS: System Settings → click Accessibility in the sidebar, then click Voice Control (you may need to scroll down) ([Use Voice Control commands on Mac](https://support.apple.com/guide/mac-help/use-voice-control-commands-mh40719/mac)).
- Pause and resume: say "Stop listening" / "Start listening" (both platforms). Turn it off in the same settings screen, or with Control Center or the Accessibility Shortcut on iOS.
- It is separate from Siri and from VoiceOver. Don't run it together with VoiceOver in a pass.

## Commands for a web check

| Task | Say |
|---|---|
| See each control's name | "Show names" |
| See a number on every control | "Show numbers" (or "Show text numbers") |
| Activate a control by its visible name | "Tap *Sign in*" (iOS) / "Click *Sign in*" (macOS) |
| Activate by number | "Tap 12" / "Click 12" |
| Scroll | "Scroll down" |
| Go back | "Go back" |
| Type | Say "Tap *Email*", then dictate the text |
| Hide the overlays | "Hide names" / "Hide numbers" |

From Apple's Voice Control page: "Show names", "Show numbers", "Show text numbers", "Open Control Center", "Go home", "Tap *item*", "Turn up volume". On macOS the guide gives "Click Done", "Show names" / "Hide names", "Show numbers" / "Hide numbers" and "Scroll down"; "Show commands" lists what you can say.

## What to look for

- Every control can be activated by saying the name you see on it. If you say "Tap Send" and nothing happens because the accessible name is "Submit message", that is a failure of WCAG 2.5.3 Label in Name.
- Controls with no visible text (icon buttons) get a number: check each has a sensible name with "Show names".
- Nothing important hides behind a hover or a gesture only.

Last checked: 2026-11-25
