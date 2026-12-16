# Manual assistive-technology checks

Automated checks cover only part of the problem. Automation finds only part of the problem (see `../findings.md`). Only a person using the product the way a disabled user would can find the rest: wrong reading order, unclear announcements, focus that gets lost, controls that don't work by voice.

**What to do:** before a release that changes a flow, run the manual pass in `templates/manual-pass.md` on the minimum below: one desktop and one mobile reader, chosen from your audience. The default is NVDA with Firefox or Chrome, and VoiceOver on iOS. One file per release, one section per platform. **What happens if you don't:** the kit can only say "automated checks passed", never "this works with a screen reader".

A simulation (a browser extension, a speech log, an AI that "pretends to be a screen reader") is not a real screen reader. It is fine for a quick look, and it does not count as a manual pass.

## Guides

| Platform | Reader | Browser | Guide |
|---|---|---|---|
| Windows | NVDA (free) | Firefox or Chrome | [nvda.md](nvda.md) |
| macOS | VoiceOver | Safari | [voiceover-macos.md](voiceover-macos.md) |
| iOS | VoiceOver | Safari | [voiceover-ios.md](voiceover-ios.md) |
| Android | TalkBack | Chrome | [talkback.md](talkback.md) |

The four guides above are final. Use VoiceOver on macOS and TalkBack when your audience or a contract asks for them (for example a Mac-heavy audience, or Android users). These five are **drafts**: add them on the same terms, and check the commands on your own setup.

| Tool | Browser | Guide |
|---|---|---|
| JAWS (paid, Windows) | Chrome or Edge | [jaws.md](jaws.md) |
| Narrator (built into Windows) | Edge | [narrator.md](narrator.md) |
| Voice Control (macOS, iOS) | Safari | [voice-control-macos-ios.md](voice-control-macos-ios.md) |
| Voice Access (Android) | Chrome | [voice-access-android.md](voice-access-android.md) |
| Voice access (Windows) | Edge or Chrome | [windows-voice-access.md](windows-voice-access.md) |

Voice control is for people who can't use a keyboard or touch screen. It tests something different from a screen reader: that every control has a visible label that matches its accessible name (WCAG 2.5.3 Label in Name).

### Which browser with which reader

Readers are built and tested against particular browsers; others can behave differently. Use the pairs in the tables. Safari is the browser for VoiceOver on macOS and iOS; Chrome is the one for TalkBack. If you find a problem in a pairing outside the tables, check it in a listed pairing before you report it.

### Browse mode and focus mode (Windows readers)

NVDA and JAWS have two ways of working on a page. In **browse mode** the arrow keys and letter keys (H, B, F…) move through the page and are not sent to it. In **focus mode** keys go to the page, so you can type in a field or use a custom widget. The reader usually switches by itself when focus lands on a form field or a widget. If you have to switch by hand to use something, that is worth reporting. VoiceOver and TalkBack have no such split.

## Order of a pass

1. **Automated**: `walk` and the gate pass (no required findings, or with a known-failures file nothing new and its entries unchanged).
2. **Keyboard only** (no screen reader, no mouse): Tab and Shift+Tab reach everything in a sensible order; focus is always visible; Enter and Space work; no keyboard trap; Esc closes dialogs and focus returns to where it came from; nothing opens or moves focus by itself.
3. **Screen reader**: each platform in the table, one flow at a time. Listen to the whole flow once with your eyes closed or the screen off, then check the states.
4. **Contrast** on the rendered colours (browser dev tools or a contrast checker), including focus indicators and states such as hover, disabled, error.
5. **200% zoom** and 320 px width: nothing cut off or overlapping, nothing that needs scrolling in two directions (except tables, maps and the like).
6. **Display settings**: forced colours on (controls, focus indicator and icons stay visible) and reduced motion on (recommended, 2.3.3 is AAA; pausing autoplay is 2.2.2): parallax, large movement and autoplay stop or are replaced.
7. **Pointer** (2.5.2): pressing alone doesn't complete an action, or it can be aborted or undone, or releasing reverses it.

Keep it short: the point is the flows that changed, in the states that changed. Write what you hear, not what you expected.

## Safety

- Use test accounts and test data. Screen readers read everything aloud, and a speech log can hold personal data.
- Turn the screen reader off when you finish; it changes how the whole computer or phone behaves.

Sources: [Deque: screen reader keyboard shortcuts for forms](https://dequeuniversity.com/screenreaders/forms-guide) (form-control keys across screen readers)

Last checked: 2026-11-25
