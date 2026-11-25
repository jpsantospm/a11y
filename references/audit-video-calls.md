# Auditing video-call UIs

Use only when the product has real-time video. Otherwise skip it.

**Do this:** run two browser contexts (participant and host) with a fake camera and mic, and check each state on both sides. Findings from reading code alone are "code, confirm in a browser".

**If you don't:** silent state changes and lost focus go unseen, because a call UI swaps whole screens without a page load.

## Method

1. Find out how a call is set up locally; note the data and services it needs. If setup needs database or identity changes, stop and ask the owner.
2. Two Playwright contexts, or two browsers. Chromium flags: `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`.
3. At each state run the usual checks (axe, focus, live regions, names) on both sides.
4. **Setup trap:** a call is often joinable only inside a time window. Seed one that covers the whole day, or the page redirects away.

## States

Waiting area (before the call starts, arrival) · a participant admitted or refused · in call, each phase · a participant away and back · phase changes · end of call · device permission denied.

## What to check

Where focus lands after each screen swap, and ring visibility on a dark background · names for video tiles, self-view and every control · announcements for admission, phase change, participant away/back, end · every control reachable and operable by keyboard · reduced motion · mic/camera toggle state exposed once, not twice · volume or mute control, "who is speaking" cue · what captions or text any transcription gives, and to whom.

## Common findings

| Finding | Criterion |
|---|---|
| Focus ring not drawn, or dark on near-black | 2.4.7 |
| Video tiles unnamed (`aria-label` on a role-less `div`) | 1.1.1, 4.1.2 |
| Admission, participant away/back, phase change, end are silent | 4.1.3 |
| Warning toasts vanish after about 5 s | 2.2.1 |
| No "who is speaking" or remote-muted indicator | EN 301 549 6.5.5 |
| Remote audio autoplays with no volume or mute | 1.4.2 (applies to audio that plays automatically for more than 3 seconds) |
| Focus drops on every screen swap | 2.4.3 |
| Blocked devices shown in one call type, silent in another | 3.3.1, 4.1.3 |
| Transcription helps only one side | usability; see [rtt-vs-captions.md](rtt-vs-captions.md) |
| Voice and video only, no text channel | EN 301 549 6.2 |
| Leaving the page for chat drops the call | usability |

Good patterns: countdown as `role=timer aria-live=off`; outcome as `role=status`; caller's name as text.

## EN 301 549 clause 6 (confirm in a live call)

6.2 real-time text · 6.5.2–6.5.4 video: at least QVGA (320×240), at least 20 fps, voice within 100 ms before or after the video · 6.1.2 voice capture and presentation at least 250–7 000 Hz (6.1.1 asks the documentation to name the specification, covering 100–7 000 Hz).

## Needs a human

Screen-reader run (admission, phase change, participant away/back, toggles) · a deaf or hard-of-hearing person judging caption latency and accuracy · voice control on toggles and Leave · focus ring on a real render · TalkBack and iOS VoiceOver in both orientations · a legal reading of whether clause 6 applies to calls inside a non-telecom product.

Sources: [EN 301 549 v4.1.1 (ETSI)](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

Last checked: 2026-11-25
