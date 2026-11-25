# VoiceOver on macOS

Built into macOS. Use it with **Safari**. Official guide: [VoiceOver User Guide for Mac](https://support.apple.com/guide/voiceover/welcome/mac).

## Turn on and off

- Command+F5 toggles VoiceOver (on a MacBook with Touch ID: press Command and hold Touch ID three times). *To verify: key combinations against Apple's "Turn VoiceOver on or off" page.*
- Or: System Settings → Accessibility → VoiceOver.
- First start opens a tutorial; run it once.
- Open **VoiceOver Utility** (VO+F8) to turn on the **Caption Panel** (shows what is spoken as text) and set the verbosity.

## The VO key

"VO" is the VoiceOver modifier. By default it is **Control+Option** or **Caps Lock** (Apple's guide). Below, VO means either.

## Commands for a web check

Keys marked VO use the modifier above. *To verify: Safari's "Press Tab to highlight each item" setting (Safari → Settings → Advanced), against Apple's docs.*

| Task | Keys |
|---|---|
| Read next / previous item | VO+Right / VO+Left |
| Interact with a group (go in) / stop interacting | VO+Shift+Down / VO+Shift+Up |
| Activate | VO+Space |
| Read from here | VO+A |
| Open the rotor (headings, links, landmarks, form controls) | VO+U, then Left/Right to pick a list, Up/Down to pick an item |
| Jump by element type | Use the rotor above, or Quick Nav (*to verify the keys*) |
| Move focus with Tab | Tab (only reaches controls, not text) |
| Repeat last spoken phrase | VO+Z |
| Stop speech | Control |
| Make VoiceOver ignore the next key press | See Apple's page of that name (*to verify the key*) |

*To verify: every key in this table against Apple's "Navigation commands" and "Web commands" pages (they were not readable when this was written).*

## Gotchas

- Safari's default skips links and buttons when you press Tab; the Safari setting above changes that. Reading with VO+Right is not affected.
- Group mode: with web content grouped, VO+Right moves between groups; interact to enter. *To verify.*
- VoiceOver may need a moment after a page change before it reads new content; a live region that never speaks is a finding.
- Chrome and Firefox on macOS are not the reference browsers for VoiceOver.

Last checked: 2026-11-25
