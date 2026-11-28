# NVDA (Windows)

Free, open source, from NV Access. Use it with **Firefox** or **Chrome**; Edge also works. Official: [NVDA User Guide](https://download.nvaccess.org/documentation/userGuide.html), download at [nvaccess.org](https://www.nvaccess.org/download/).

## Turn on and off

- On: Control+Alt+N (when installed), or start it from the Start menu.
- Off: NVDA+Q, then Enter.
- The **NVDA key** is Insert by default (Numpad Insert and the extended Insert); Caps Lock can be added in settings. Below, NVDA = that key.
- Portable copy: no install needed, so you can use it on a colleague's PC.
- Open **Speech Viewer** (NVDA menu → Tools → Speech Viewer) to see on screen everything NVDA says. Useful for filling the "announced as" column.

## Commands for a web check (desktop layout)

| Task | Keys |
|---|---|
| Read everything from here | NVDA+Down arrow |
| Read next / previous line | Down / Up arrow |
| Stop speech | Control |
| Next / previous heading | H / Shift+H; level 1–6 with the digit key |
| Next landmark | D |
| Next link / button / form field | K / B / F |
| Next list / table | L / T |
| List of headings, links, landmarks, buttons, form fields | NVDA+F7 (Elements List) |
| Next focusable item | Tab |
| Switch browse mode ↔ focus mode | NVDA+Space |
| Read the focused window or dialog / its title | NVDA+B / NVDA+T |
| Next key is passed through to the page | NVDA+F2 |
| Input help (say what a key does) | NVDA+1 |

Commands from the NVDA User Guide and Deque's NVDA shortcut sheet. Laptop layout differs (NVDA+A reads from here).

## Gotchas

- **Browse vs focus mode:** NVDA switches to focus mode by itself on form fields and ARIA widgets and plays a sound. If you must switch by hand to use something, report it.
- Letter keys (H, B, F…) work only in browse mode; they type in focus mode.
- Firefox and Chrome can announce the same page differently; check the main flows in both if you have time, and the pair listed in the README at minimum.
- Add-ons and a customised profile change speech: test with a fresh or default profile.

Last checked: 2026-11-25
