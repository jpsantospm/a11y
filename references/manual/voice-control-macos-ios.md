# Voice Control (macOS, iOS and iPadOS)

Apple's voice-command feature for people who can't use hands or touch. Use it with **Safari**. Official: [Use Voice Control on iPhone](https://support.apple.com/guide/iphone/control-iphone-with-your-voice-iph2c21a3c88/ios), [on Mac](https://support.apple.com/guide/mac-help/use-voice-control-mchl2a1a6b9b/mac).

## Turn on and off

- iOS: Settings → Accessibility → Voice Control → Set Up Voice Control, then follow the onscreen steps (Apple's page).
- macOS: System Settings → Accessibility → Voice Control. *To verify the exact path on your macOS version.*
- Off: say "Go to sleep" to pause listening and "Wake up" to resume. Turn it off in the same settings screen. *To verify the wake and sleep phrases against Apple's command list.*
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

From Apple's Voice Control page: "Show names", "Show numbers", "Show text numbers", "Open Control Center", "Go home", "Tap *item*", "Turn up volume". The macOS verbs (Click…, Hide names…) are *to verify*.

## What to look for

- Every control can be activated by saying the name you see on it. If you say "Tap Send" and nothing happens because the accessible name is "Submit message", that is a failure of WCAG 2.5.3 Label in Name.
- Controls with no visible text (icon buttons) get a number: check each has a sensible name with "Show names".
- Nothing important hides behind a hover or a gesture only.

Last checked: 2026-11-25
