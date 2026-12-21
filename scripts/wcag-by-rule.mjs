// @ts-check
// Rule -> WCAG criteria for every linter rule the kit sets up. One module, one copy: the lint reader and the rendered-HTML check both read it.
// A lint error is `required` only when a criterion listed here is within the project's target (`severityFor`, scripts/findings.mjs).
// An empty list means "decided: a best practice, no A/AA criterion", so a reader can tell it was not forgotten.
// `wcag-by-rule.test.mjs` fails when a rule of a configured preset has no entry: map the new rule here, with its source.
//
// Sources, in order: the rule's own docs page (the plugin names the criterion); else the same rule in jsx-a11y, which the Vue, Angular and Svelte
// rules port; else the axe-core rule that checks the same thing (its `wcag…` tags); else WCAG's Understanding documents.
// 4.1.1 is dropped everywhere: WCAG 2.2 removed it.

/** @param {Record<string, readonly string[]>} map @returns {Readonly<Record<string, readonly string[]>>} */
const frozen = (map) => Object.freeze(Object.fromEntries(Object.entries(map).map(([id, criteria]) => [id, Object.freeze([...criteria])])));

// eslint-plugin-jsx-a11y 6.10.2, as cited on each rule's docs page.
const JSX_A11Y = {
  'jsx-a11y/accessible-emoji': ['1.1.1'], // deprecated in 6.10.2
  'jsx-a11y/alt-text': ['1.1.1'],
  'jsx-a11y/anchor-has-content': ['2.4.4', '4.1.2'],
  'jsx-a11y/anchor-is-valid': ['2.1.1'],
  'jsx-a11y/anchor-ambiguous-text': [],
  'jsx-a11y/aria-activedescendant-has-tabindex': [],
  'jsx-a11y/aria-props': ['4.1.2'],
  'jsx-a11y/aria-proptypes': ['4.1.2'],
  'jsx-a11y/aria-role': ['4.1.2'],
  'jsx-a11y/aria-unsupported-elements': ['4.1.2'],
  'jsx-a11y/autocomplete-valid': ['1.3.5'],
  'jsx-a11y/click-events-have-key-events': ['2.1.1'],
  'jsx-a11y/control-has-associated-label': ['1.3.1', '3.3.2', '4.1.2'],
  'jsx-a11y/heading-has-content': ['2.4.6'],
  'jsx-a11y/html-has-lang': ['3.1.1'],
  'jsx-a11y/iframe-has-title': ['2.4.1', '4.1.2'],
  'jsx-a11y/img-redundant-alt': [],
  'jsx-a11y/interactive-supports-focus': ['2.1.1'],
  'jsx-a11y/label-has-associated-control': ['1.3.1', '3.3.2', '4.1.2'],
  'jsx-a11y/label-has-for': ['1.3.1', '3.3.2', '4.1.2'], // deprecated in 6.10.2
  'jsx-a11y/lang': ['3.1.1'],
  'jsx-a11y/media-has-caption': ['1.2.2', '1.2.3'],
  'jsx-a11y/mouse-events-have-key-events': ['2.1.1'],
  'jsx-a11y/no-access-key': [],
  'jsx-a11y/no-aria-hidden-on-focusable': ['4.1.2'], // axe aria-hidden-focus; the docs page cites none, but the same problem blocks in every stack (html-validate hidden-focusable)
  'jsx-a11y/no-autofocus': [],
  'jsx-a11y/no-distracting-elements': ['2.2.2'],
  'jsx-a11y/no-interactive-element-to-noninteractive-role': ['4.1.2'],
  'jsx-a11y/no-noninteractive-element-interactions': ['4.1.2'],
  'jsx-a11y/no-noninteractive-element-to-interactive-role': ['4.1.2'],
  'jsx-a11y/no-noninteractive-tabindex': ['2.1.1'],
  'jsx-a11y/no-onchange': ['3.2.2'], // deprecated in 6.10.2
  'jsx-a11y/no-redundant-roles': [],
  'jsx-a11y/no-static-element-interactions': ['4.1.2'],
  'jsx-a11y/prefer-tag-over-role': [],
  'jsx-a11y/role-has-required-aria-props': ['4.1.2'],
  'jsx-a11y/role-supports-aria-props': ['4.1.2'],
  'jsx-a11y/scope': ['1.3.1'],
  'jsx-a11y/tabindex-no-positive': ['2.4.3'],
};

// eslint-plugin-vuejs-accessibility 2.6.3. Its docs pages cite no criterion (except H65 in `form-control-has-label`): each rule ports a jsx-a11y rule and takes its criteria.
const VUEJS_ACCESSIBILITY = {
  'vuejs-accessibility/alt-text': ['1.1.1'],
  'vuejs-accessibility/anchor-has-content': ['2.4.4', '4.1.2'],
  'vuejs-accessibility/aria-props': ['4.1.2'],
  'vuejs-accessibility/aria-role': ['4.1.2'],
  'vuejs-accessibility/aria-unsupported-elements': ['4.1.2'],
  'vuejs-accessibility/click-events-have-key-events': ['2.1.1'],
  'vuejs-accessibility/form-control-has-label': ['1.3.1', '3.3.2', '4.1.2'], // H65 (title as the label), the technique for these criteria
  'vuejs-accessibility/heading-has-content': ['2.4.6'],
  'vuejs-accessibility/iframe-has-title': ['2.4.1', '4.1.2'],
  'vuejs-accessibility/interactive-supports-focus': ['2.1.1'],
  'vuejs-accessibility/label-has-for': ['1.3.1', '3.3.2', '4.1.2'],
  'vuejs-accessibility/media-has-caption': ['1.2.2', '1.2.3'],
  'vuejs-accessibility/mouse-events-have-key-events': ['2.1.1'],
  'vuejs-accessibility/no-access-key': [],
  'vuejs-accessibility/no-aria-hidden-on-focusable': ['4.1.2'], // as jsx-a11y
  'vuejs-accessibility/no-autofocus': [],
  'vuejs-accessibility/no-distracting-elements': ['2.2.2'],
  'vuejs-accessibility/no-onchange': ['3.2.2'],
  'vuejs-accessibility/no-redundant-roles': [],
  'vuejs-accessibility/no-role-presentation-on-focusable': [], // axe `presentation-role-conflict` is a best practice
  'vuejs-accessibility/no-static-element-interactions': ['4.1.2'],
  'vuejs-accessibility/role-has-required-aria-props': ['4.1.2'],
  'vuejs-accessibility/tabindex-no-positive': ['2.4.3'],
};

// angular-eslint 22.8.0 template rules. The docs pages cite a criterion only for `mouse-events-have-key-events` (its link points at the Keyboard
// understanding doc, 2.1.1); the rest port the jsx-a11y rule of the same name.
const ANGULAR_ESLINT_TEMPLATE = {
  '@angular-eslint/template/alt-text': ['1.1.1'],
  '@angular-eslint/template/click-events-have-key-events': ['2.1.1'],
  '@angular-eslint/template/elements-content': ['2.4.4', '2.4.6', '4.1.2'], // buttons, anchors and headings need text: jsx-a11y anchor-has-content + heading-has-content
  '@angular-eslint/template/interactive-supports-focus': ['2.1.1'],
  '@angular-eslint/template/label-has-associated-control': ['1.3.1', '3.3.2', '4.1.2'],
  '@angular-eslint/template/mouse-events-have-key-events': ['2.1.1'],
  '@angular-eslint/template/no-autofocus': [],
  '@angular-eslint/template/no-distracting-elements': ['2.2.2'],
  '@angular-eslint/template/no-positive-tabindex': ['2.4.3'], // an accessibility rule outside the template-accessibility preset
  '@angular-eslint/template/role-has-required-aria': ['4.1.2'],
  '@angular-eslint/template/table-scope': ['1.3.1'], // jsx-a11y `scope`; H63
  '@angular-eslint/template/valid-aria': ['4.1.2'], // jsx-a11y aria-props + aria-proptypes
};

// html-validate 11.29.0: its `html-validate:a11y` preset (rendered HTML and the vanilla lint config) plus `heading-level`.
// Its docs pages give a conformance level, not a criterion: the criterion comes from the matching axe-core rule or the technique the page names.
const HTML_VALIDATE = {
  'area-alt': ['1.1.1', '2.4.4', '4.1.2'], // axe area-alt; H24
  'aria-allowed-attr': ['4.1.2'], // axe aria-allowed-attr
  'aria-hidden-body': ['4.1.2'], // axe aria-hidden-body
  'aria-hidden-html': ['4.1.2'], // same check as aria-hidden-body, on <html>
  'aria-label-misuse': ['4.1.2'], // axe aria-prohibited-attr
  'deprecated-rule': [], // about html-validate's own rules, not about the page
  'dialog-name': ['4.1.2'], // axe aria-dialog-name
  'empty-heading': ['2.4.6'], // page: level AA, G130 (descriptive headings)
  'empty-title': ['2.4.2'], // axe document-title; H25
  'heading-level': [], // page says level A, but skipped levels are advisory (G141), and axe `heading-order` is a best practice
  'hidden-focusable': ['4.1.2'], // axe aria-hidden-focus
  'meta-refresh': ['2.2.1'], // page cites 2.2.1 Timing Adjustable (3.2.5 and 2.2.4 are level AAA)
  'multiple-labeled-controls': ['1.3.1', '4.1.2'], // a label tied to several controls names none of them reliably
  'no-abstract-role': ['4.1.2'], // axe aria-roles: an abstract role is not a valid role
  'no-autoplay': [], // no criterion: it cannot tell a muted video (not 1.4.2, which is about audio) from one with sound; axe no-autoplay-audio checks real audio over 3 s without a control, and keeps 1.4.2
  'no-deprecated-aria-attr': [],
  'no-dup-id': [], // 4.1.1, removed in WCAG 2.2
  'no-implicit-button-type': [], // HTML correctness; the kit turns it off
  'no-redundant-aria-label': [],
  'no-redundant-for': [],
  'no-redundant-role': [],
  'prefer-native-element': [],
  'svg-focusable': [], // off in the preset
  'text-content': ['4.1.2'], // only its "accessible text" case (an empty <button>: axe button-name); `htmlValidateCriteria` drops it for the other two cases
  'unique-landmark': [], // axe landmark-unique is a best practice
  'valid-autocomplete': ['1.3.5'], // axe autocomplete-valid; same as jsx-a11y autocomplete-valid
  'wcag/h30': ['2.4.4'],
  'wcag/h32': ['3.2.2'],
  'wcag/h36': ['1.1.1'],
  'wcag/h37': ['1.1.1'],
  'wcag/h63': ['1.3.1'],
  'wcag/h67': ['1.1.1'],
  'wcag/h71': ['1.3.1', '3.3.2'],
};

// Svelte's accessibility checks come as compiler warnings, and `svelte/valid-compile` reports every one under that single rule id, with the
// warning code at the end of the message (`… (a11y_missing_attribute)`). So these are keyed by code. Codes (Svelte 5, underscores; Svelte 3 and 4 wrote them with hyphens, `wcagFor` normalises).
// The Svelte docs name no criterion: each takes the jsx-a11y rule it mirrors.
const SVELTE_A11Y = {
  a11y_accesskey: [],
  a11y_aria_activedescendant_has_tabindex: [],
  a11y_aria_attributes: ['4.1.2'], // jsx-a11y aria-unsupported-elements
  a11y_autocomplete_valid: ['1.3.5'],
  a11y_autofocus: [],
  a11y_click_events_have_key_events: ['2.1.1'],
  a11y_consider_explicit_label: ['2.4.4', '4.1.2'], // a link or button with no text of its own
  a11y_distracting_elements: ['2.2.2'],
  a11y_figcaption_index: [], // HTML structure
  a11y_figcaption_parent: [],
  a11y_hidden: [], // a heading with aria-hidden: no criterion cited
  a11y_img_redundant_alt: [],
  a11y_incorrect_aria_attribute_type: ['4.1.2'], // jsx-a11y aria-proptypes
  a11y_incorrect_aria_attribute_type_boolean: ['4.1.2'],
  a11y_incorrect_aria_attribute_type_id: ['4.1.2'],
  a11y_incorrect_aria_attribute_type_idlist: ['4.1.2'],
  a11y_incorrect_aria_attribute_type_integer: ['4.1.2'],
  a11y_incorrect_aria_attribute_type_token: ['4.1.2'],
  a11y_incorrect_aria_attribute_type_tokenlist: ['4.1.2'],
  a11y_incorrect_aria_attribute_type_tristate: ['4.1.2'],
  a11y_interactive_supports_focus: ['2.1.1'],
  a11y_invalid_attribute: ['2.1.1'], // jsx-a11y anchor-is-valid
  a11y_label_has_associated_control: ['1.3.1', '3.3.2', '4.1.2'],
  a11y_media_has_caption: ['1.2.2', '1.2.3'],
  a11y_misplaced_role: ['4.1.2'], // jsx-a11y aria-unsupported-elements covers role too
  a11y_misplaced_scope: ['1.3.1'], // jsx-a11y scope
  a11y_missing_attribute: ['1.1.1', '2.4.1', '2.4.4', '3.1.1', '4.1.2'], // img alt, iframe title, anchor href, html lang: one code for all of them
  a11y_missing_content: ['2.4.4', '2.4.6', '4.1.2'], // empty anchor or heading
  a11y_mouse_events_have_key_events: ['2.1.1'],
  a11y_no_abstract_role: ['4.1.2'],
  a11y_no_interactive_element_to_noninteractive_role: ['4.1.2'],
  a11y_no_noninteractive_element_interactions: ['4.1.2'],
  a11y_no_noninteractive_element_to_interactive_role: ['4.1.2'],
  a11y_no_noninteractive_tabindex: ['2.1.1'],
  a11y_no_redundant_roles: [],
  a11y_no_static_element_interactions: ['4.1.2'],
  a11y_positive_tabindex: ['2.4.3'],
  a11y_role_has_required_aria_props: ['4.1.2'],
  a11y_role_supports_aria_props: ['4.1.2'],
  a11y_role_supports_aria_props_implicit: ['4.1.2'],
  a11y_structure: [], // Svelte 3 and 4 name for the figcaption checks
  a11y_unknown_aria_attribute: ['4.1.2'],
  a11y_unknown_role: ['4.1.2'],
};

export const WCAG_BY_RULE = frozen({ ...JSX_A11Y, ...VUEJS_ACCESSIBILITY, ...ANGULAR_ESLINT_TEMPLATE, ...HTML_VALIDATE });
export const SVELTE_A11Y_CRITERIA = frozen(SVELTE_A11Y);
export const SVELTE_COMPILE_RULE = 'svelte/valid-compile';

/**
 * The WCAG criteria a lint message cites: by rule id, or for `svelte/valid-compile` by the compiler warning code at the end of the message.
 * A rule or code with no entry (a non-accessibility Svelte warning, a rule outside the kit's configs) cites none.
 * @param {string} ruleId @param {string} [message] @returns {readonly string[]}
 */
export function wcagFor(ruleId, message = '') {
  if (ruleId === SVELTE_COMPILE_RULE) {
    const code = /\(([a-z0-9_-]+)\)\s*$/i.exec(message)?.[1]?.replaceAll('-', '_');
    return code && Object.hasOwn(SVELTE_A11Y_CRITERIA, code) ? SVELTE_A11Y_CRITERIA[code] : []; // own keys only: `constructor` is not a code
  }
  return Object.hasOwn(WCAG_BY_RULE, ruleId) ? WCAG_BY_RULE[ruleId] : [];
}
