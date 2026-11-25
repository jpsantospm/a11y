# VoiceOver on macOS

Built into macOS. Use it with **Safari**. Official guide: [VoiceOver User Guide for Mac](https://support.apple.com/guide/voiceover/welcome/mac).

## Turn on and off

- Command+F5 toggles VoiceOver (on a Mac with Touch ID: hold Command and quickly press Touch ID three times; or ask Siri "Turn on VoiceOver"). Source: [Turn VoiceOver on or off](https://support.apple.com/guide/voiceover/turn-voiceover-on-or-off-vo2682/mac).
- Or: System Settings → Accessibility → VoiceOver.
- First start opens a tutorial; run it once.
- Open **VoiceOver Utility** (VO+F8) to turn on the **Caption Panel** (shows what is spoken as text) and set the verbosity.

## The VO key

"VO" is the VoiceOver modifier. By default it is **Control+Option** or **Caps Lock** (Apple's guide). Below, VO means either.

## Commands for a web check

Keys marked VO use the modifier above. Safari's "Press Tab to highlight each item on a webpage" setting is in Safari → Settings → Advanced ([Safari Advanced settings](https://support.apple.com/guide/safari/advanced-ibrw1075/mac)); it swaps the behaviour of Tab and Option-Tab.

| Task | Keys |
|---|---|
| Read next / previous item | VO+Right / VO+Left |
| Interact with a group (go in) / stop interacting | VO+Shift+Down / VO+Shift+Up |
| Activate | VO+Space |
| Read from here | VO+A |
| Open the rotor (headings, links, landmarks, form controls) | VO+U, then Left/Right to pick a list, Up/Down to pick an item |
| Jump by element type | Use the rotor above, or single-key Quick Nav (VO+Q to turn on or off; then e.g. B for next button, 1 for next Heading 1) |
| Move focus with Tab | Tab (only reaches controls, not text) |
| Repeat last spoken phrase | VO+Z |
| Stop speech | Control |
| Make VoiceOver ignore the next key press | VO+Tab |

Keys checked against Apple's [Navigation commands](https://support.apple.com/guide/voiceover/navigation-commands-cpvokys04/mac), [Interaction commands](https://support.apple.com/guide/voiceover/interaction-commands-cpvokys07/mac), [Web commands](https://support.apple.com/guide/voiceover/web-commands-vo27972/mac) and [Quick Nav](https://support.apple.com/guide/voiceover/quick-nav-vo27943/mac) pages.

## Gotchas

- Safari's default skips links and buttons when you press Tab; the Safari setting above changes that. Reading with VO+Right is not affected.
- Web navigation has two modes, DOM order and grouping items (VoiceOver Utility → Web → Navigation). In group mode you interact with a list to move through its items ([Apple](https://support.apple.com/guide/voiceover/by-dom-or-group-mode-vo2711/mac)).
- VoiceOver may need a moment after a page change before it reads new content; a live region that never speaks is a finding.
- Chrome and Firefox on macOS are not the reference browsers for VoiceOver.

Last checked: 2026-11-25
