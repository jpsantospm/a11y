# JAWS (Windows)

> **Draft.** Not yet checked against a real session. Verify the commands on your own setup before relying on them; the four minimum guides in [README.md](README.md) are final.

Paid screen reader from Freedom Scientific. Many organisations and public-sector users have it. Use it with **Chrome** or **Edge**. Official: [Freedom Scientific JAWS documentation](https://support.freedomscientific.com/Downloads/JAWS) (keystroke list: "JAWS Keystrokes"). A free 40-minute evaluation mode exists; after it ends you need to reboot to get another session ([JAWS FAQ](https://www.freedomscientific.com/training/jaws/frequently-asked-questions/)).

## Turn on and off

- Start it from the Start menu, the desktop icon or the Run dialog; JAWS can also start automatically with Windows. Freedom Scientific says you can assign a shortcut key to the desktop icon ([lesson 2.1](https://support.freedomscientific.com/teachers/lessons/2.1_Objectives.htm)). *To verify: whether Control+Alt+J is set by default; check https://support.freedomscientific.com/teachers/lessons/Contents-2.1.htm (Module 2, "Create a Shortcut Key").*
- Quit: Insert+F4 ("Shut Down JAWS"), then confirm.
- The **JAWS key** is Insert (or Caps Lock in the laptop layout). Below, JAWS = that key.

## Commands for a web check

Keys checked against Freedom Scientific's [JAWS Hotkeys](https://www.freedomscientific.com/training/jaws/hotkeys/) page. Single-letter navigation is the same as NVDA's, a JAWS convention NVDA copied.

| Task | Keys |
|---|---|
| Read all (Say All) | Insert+Down arrow |
| Say from the cursor | Insert+Page Up |
| Stop speech | Control |
| Next heading / landmark (region) | H / Q (R is the next item of the same type) |
| Next link / button / form field | Tab (U / V: unvisited / visited link) / B / F |
| List of headings / links / form fields | Insert+F6 / Insert+F7 / Insert+F5 |
| Next list / table | L / T |
| Forms mode (type in fields) on/off | Turns on by itself when Tab, Shift+Tab or the arrows land in a field (Auto Forms Mode, on by default; change it in Quick Settings, Insert+V: Auto, Semi-Auto or Manual). Enter turns it on by hand; Numpad Plus turns it off ([Quick Start Guide](https://support.freedomscientific.com/content/documents/manuals/jaws/jaws-quick-start-guide.txt), [Surf's Up: Forms](https://support.freedomscientific.com/SurfsUp/9-Forms.htm)) |
| Say window title | Insert+T |
| Virtual PC Cursor on/off | Insert+Z ([Freedom Scientific blog](https://blog.freedomscientific.com/you-ask-we-answer-four-questions-about-using-microsoft-teams-with-jaws/)) |

## Gotchas

- JAWS' "forms mode" is its focus mode: if a field doesn't switch to it by itself (see the table), that is worth a note.
- Results can differ from NVDA on the same page (tables, live regions, custom widgets). When they disagree, check the semantics first, not the reader.
- Without a licence you cannot run a long session; plan the pass in short blocks.

Last checked: 2026-11-25
