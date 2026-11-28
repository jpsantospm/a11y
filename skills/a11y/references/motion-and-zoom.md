# Motion, zoom and reflow

**Do this:** let users pause moving content, honour reduced-motion, and make sure the page works at 320 px wide, 200% zoom and with user text spacing.

**If you don't:** moving content can make people ill or distract them, and zoomed text gets clipped or forces sideways scrolling.

## Motion

- **Pause, stop, hide** (2.2.2): anything that moves, blinks or scrolls for more than 5 seconds, or updates automatically, has a control.
- **Three flashes** (2.3.1): nothing flashes more than three times per second.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` removes parallax, large movement and autoplay. Replace, don't hide: show a still image plus the text alternative. (2.3.3 Animation from Interactions is AAA: recommended.)
- **Audio** (1.4.2): audio that plays automatically for over 3 seconds can be paused or muted.
- **Time limits** (2.2.1): warn before expiry and allow extending.

## Zoom and reflow

- **Resize text** (1.4.4): up to 200% with no loss of content or function. Do not block zoom in the viewport meta.
- **Reflow** (1.4.10): at 320 CSS px wide (400% zoom at 1280) no horizontal scroll, except content that needs two dimensions (data tables, maps, diagrams).
- **Text spacing** (1.4.12): with line height 1.5, paragraph spacing 2×, letter spacing 0.12×, word spacing 0.16× the font size, nothing clips or overlaps. Avoid fixed heights and single-line ellipsis on text that matters.
- **Orientation** (1.3.4): do not lock to portrait or landscape.
- **Content on hover or focus** (1.4.13): dismissable, hoverable, persistent.

Needs eyes: overlap after zoom or spacing cannot be fully found by script.

Sources: [Understanding 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) · [Understanding 1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) · [Understanding 1.4.12](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html)

Last checked: 2026-11-25
