<!-- Filled by the `release` mode of the a11y skill when `docs.findingsFiles` is true (otherwise it is the checklist given in the reply): one file per release, with one section per platform (`## <platform>` below, repeated). Fill the placeholders in the project's language (`project.languages.audit`). Commands per tool: references/manual/. -->

# Manual pass: {{release}}

Minimum: one desktop and one mobile reader chosen from the audience (default NVDA + Firefox/Chrome, VoiceOver iOS). Repeat the block below as `## {{platform}}` for each platform tested.

## {{platform}}

- Tester: {{tester}}
- Date: {{date}}
- Tool and version: {{reader}} {{version}}
- Browser and version: {{browser}} {{browser_version}}
- Device / OS: {{device_os}}
- Build or URL tested: {{build}}
- Test data: {{test_account_and_state}}

## Flows to check

Do the steps in this order for each flow and each state listed. Tick when it passes; write a finding when it doesn't.

### {{flow_name}}: {{state}}

1. **Automated**: `walk` and lint ran for this build. Result: {{automated_result}}
   - [ ] No new required findings
2. **Keyboard only** (no screen reader)
   - [ ] Tab / Shift+Tab reach every control, in a sensible order
   - [ ] Focus is always visible
   - [ ] Enter and Space activate the controls they should
   - [ ] No keyboard trap
   - [ ] Dialogs: focus moves in, Esc closes, focus returns to the control that opened it
   - [ ] Nothing opens or moves focus by itself
3. **Screen reader** ({{reader}})
   - [ ] The page title and the main heading say where I am
   - [ ] Headings, landmarks and lists let me jump to the parts of the page
   - [ ] Reading order matches the visual order
   - [ ] Every control has a name, a role and, where it applies, a state
   - [ ] Form fields: label, required, hint and error are announced
   - [ ] Changes after an action (success, error, loading) are announced without moving focus away
   - [ ] Link purpose (2.4.4): clear from the link text, or from the text plus its programmatically determined context (same sentence, paragraph, list item or table cell)
   - [ ] Images: informative ones have a useful description, decorative ones are skipped
   - [ ] I can finish the task using only what I hear
4. **Contrast** on the rendered colours
   - [ ] Text, icons and borders of controls, focus indicator, in every state (hover, disabled, error)
5. **200% zoom** and 320 px width
   - [ ] Nothing cut off, hidden or overlapping; no two-direction scrolling (except tables and the like)
6. **Display settings**
   - [ ] Forced colours (`references/en-301-549.md` clause 9.7; Windows contrast themes, or Chrome DevTools "Emulate CSS forced-colors: active"): controls, focus indicator and icons stay visible
   - [ ] Reduced motion (recommended, 2.3.3 is AAA; pausing autoplay is 2.2.2; `references/motion-and-zoom.md`; OS setting, or DevTools "Emulate CSS prefers-reduced-motion: reduce"): parallax, large movement and autoplay stop or are replaced
7. **Pointer**
   - [ ] Pointer (2.5.2): pressing alone doesn't complete an action, or it can be aborted or undone, or releasing reverses it

#### Announced as

What the reader said, word for word, for each element that matters. Add rows as needed.

| Element | Expected | Announced as | OK? |
|---|---|---|---|
| {{element}} | {{expected_announcement}} | {{announced_as}} | {{yes_no}} |

#### Findings

| Finding (evidence: manual) | Where (flow, step) | Severity (required / recommended / optional) | WCAG criterion or task blocked | Ticket |
|---|---|---|---|---|
| {{finding}} | {{where}} | {{severity}} | {{criterion}} | {{ticket}} |

(Repeat the "Flows to check" block for each flow and state.)

## Result

- [ ] Pass: no required findings open
- [ ] Pass with open findings: each is in the audit and `plan.md` or a tracker card (evidence `manual`). They are not added to `known-failures.json`, which holds only what the gate finds
- [ ] Fail

## Release log entry

One line per pass, added to `ACCESSIBILITY.md` (§ 2, last manual pass); the findings go to cards (or the audit in `{{docs.dir}}`). The line is always kept:

```
{{date}} | {{release}} | {{platform}} | {{reader}} {{version}} + {{browser}} | {{tester}} | {{pass|pass-with-open-findings|fail}} | {{n_required}} required, {{n_recommended}} recommended | flows: {{flow_ids}}
```
