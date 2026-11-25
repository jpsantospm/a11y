# Target size

**Do this:** make every pointer target at least 24×24 CSS px (required at AA). The kit recommends aiming for 44×44 on touch.

**If you don't:** people with tremor, large fingers or on a moving vehicle miss the control, and the page fails WCAG 2.2 criterion 2.5.8.

| Size | Status |
|---|---|
| 24×24 CSS px | **Required**, WCAG 2.2 AA, 2.5.8 Target Size (Minimum) |
| 44×44 CSS px | Recommended; WCAG 2.5.5 Target Size (Enhanced), AAA |
| About 48 device-independent px | web.dev: "a minimum recommended touch target size is around 48 device independent pixels" |

## Exceptions to 2.5.8

- **Spacing:** a smaller target passes if a 24-px circle centred on it overlaps no other target or its circle.
- **Equivalent:** the same function is available through another control that is large enough.
- **Inline:** the target is in a sentence, or its size is constrained by the line-height of non-target text.
- **User agent control:** the size is determined by the browser and not modified by the author.
- **Essential:** a particular presentation is essential or legally required.

## Practical notes

- The clickable area counts, not only the visible icon: pad the element rather than shrinking the hit area.
- Check at 320 and 1280 px (the default widths).
- A text link in a sentence is exempt (inline exception); a row of icon buttons is not.
- Also see 2.5.7 Dragging Movements: give a non-drag alternative (AA in 2.2).

Sources: [Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) · [Understanding 2.5.5](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html) · [web.dev: accessible tap targets](https://web.dev/articles/accessible-tap-targets)

Last checked: 2026-11-25
