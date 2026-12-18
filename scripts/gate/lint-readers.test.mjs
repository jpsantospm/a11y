import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectFormat, lintReportProblem, readLintReport, readLintReportFiles } from './lint-readers.mjs';

const eslint = [{ filePath: '/p/src/A.jsx', messages: [
  { ruleId: 'jsx-a11y/alt-text', severity: 2, message: 'img needs alt', line: 3, column: 5 },
  { ruleId: 'jsx-a11y/no-autofocus', severity: 1, message: 'no autofocus', line: 4, column: 1 },
  { ruleId: 'no-unused-vars', severity: 2, message: 'unused', line: 1, column: 1 },
  { ruleId: 'jsx-a11y/alt-text', severity: 2, message: 'img needs alt', line: 9, column: 5 },
], errorCount: 3, warningCount: 1, fixableErrorCount: 0 }];
const hv = [{ filePath: 'index.html', messages: [
  { ruleId: 'wcag/h37', severity: 2, message: 'missing alt', line: 1, column: 1, selector: 'html > body > img', ruleUrl: 'u' },
  { ruleId: 'prefer-native-element', severity: 1, message: 'use button', line: 2, column: 1, selector: 'div', ruleUrl: 'u' },
] }];

test('format is detected from the content', () => {
  assert.equal(detectFormat(eslint), 'eslint');
  assert.equal(detectFormat(hv), 'html-validate');
});

test('ESLint: error with a cited criterion is required, other messages recommended, no rule filter, ids survive a line shift', () => {
  const fs = readLintReport(eslint, { cwd: '/p' }).findings;
  assert.deepEqual(fs.map((x) => [x.rule, x.severity]), [['jsx-a11y/alt-text', 'required'], ['jsx-a11y/no-autofocus', 'recommended'], ['no-unused-vars', 'recommended'], ['jsx-a11y/alt-text', 'required']]);
  assert.deepEqual(fs[0].wcag, ['1.1.1']);
  assert.deepEqual(fs[1].wcag, []);
  assert.equal(fs[0].checkpoint, 'src/A.jsx');
  assert.equal(new Set(fs.map((x) => x.id)).size, 4);
  const shifted = structuredClone(eslint); shifted[0].messages[0].line = 30;
  assert.equal(readLintReport(shifted, { cwd: '/p' }).findings[0].id, fs[0].id);
});

test('html-validate: wcag rules carry a criterion, others none', () => {
  const fs = readLintReport(hv).findings;
  assert.deepEqual(fs.map((x) => [x.rule, x.severity, x.wcag]), [['wcag/h37', 'required', ['1.1.1']], ['prefer-native-element', 'recommended', []]]);
  assert.ok(fs.every((x) => x.source === 'lint' && x.evidence === 'code'));
});

test('a lint error is required only when a cited criterion is within the target; a warning stays recommended', () => {
  const m = (ruleId, severity) => ({ ruleId, severity, message: 'm', line: 1, column: 1 });
  const report = [{ filePath: 'a.jsx', messages: [m('jsx-a11y/alt-text', 2), m('jsx-a11y/no-autofocus', 2), m('vuejs-accessibility/no-autofocus', 2), m('jsx-a11y/alt-text', 1)] }];
  assert.deepEqual(readLintReport(report).findings.map((x) => x.severity), ['required', 'recommended', 'recommended', 'recommended']);
  // 2.5.8 is a 2.2 AA criterion: outside a 2.1 target
  const w = (ruleId, target) => readLintReport([{ filePath: 'a', messages: [m(ruleId, 2)] }], { target }).findings[0].severity;
  assert.equal(w('jsx-a11y/alt-text', { wcag: '2.0', level: 'A' }), 'required');
  assert.equal(w('jsx-a11y/autocomplete-valid', { wcag: '2.0', level: 'A' }), 'recommended'); // 1.3.5 is 2.1 AA
  assert.equal(w('jsx-a11y/autocomplete-valid', { wcag: '2.1', level: 'AA' }), 'required');
  assert.equal(w('jsx-a11y/autocomplete-valid', undefined), 'required'); // default target 2.2 AA
});

test('readLintReportFiles passes the target to the reader', () => {
  const dir = reportsDir();
  const p = write(dir, 'e.json', [{ filePath: 'a', messages: [{ ruleId: 'jsx-a11y/autocomplete-valid', severity: 2, message: 'm', line: 1, column: 1 }] }]);
  assert.equal(readLintReportFiles([p], { target: { wcag: '2.0', level: 'A' } }).findings[0].severity, 'recommended');
  assert.equal(readLintReportFiles([p]).findings[0].severity, 'required');
});

test('invalid reports are named', () => {
  assert.match(lintReportProblem({}), /not a list/);
  assert.equal(lintReportProblem([]), null); // `[]` is a clean html-validate result
  assert.deepEqual(readLintReport([]).findings, []);
  assert.match(lintReportProblem([{ filePath: 1 }]), /filePath and messages/);
  assert.match(lintReportProblem([{ filePath: 'a', messages: [{ message: "Definition for rule 'jsx-a11y/x' not found" }] }]), /plugin/);
  assert.equal(lintReportProblem(eslint), null);
  assert.equal(lintReportProblem(hv), null);
});

test('a missing rule from another plugin is ignored; a missing accessibility rule is not', () => {
  const msg = (id) => ({ ruleId: id, severity: 2, message: `Definition for rule '${id}' was not found.`, line: 1, column: 1 });
  const other = [{ filePath: 'a.tsx', messages: [msg('react-hooks/exhaustive-deps'), msg('@typescript-eslint/ban-ts-comment'), msg('import/no-unresolved')] }];
  assert.equal(lintReportProblem(other), null);
  assert.deepEqual(readLintReport(other).findings, []);
  for (const id of ['jsx-a11y/alt-text', 'vuejs-accessibility/alt-text', 'svelte/valid-compile', '@angular-eslint/template/alt-text', '@angular-eslint/template/some-new-rule']) {
    assert.match(lintReportProblem([{ filePath: 'a', messages: [msg(id)] }]), /plugin/);
  }
});

test('skipped foreign-plugin messages are counted with their plugins (unique, sorted); none means zero', () => {
  const msg = (id) => ({ ruleId: id, severity: 2, message: `Definition for rule '${id}' was not found.`, line: 1, column: 1 });
  const report = [
    { filePath: 'a.tsx', messages: [msg('react-hooks/refs'), msg('react-hooks/refs'), msg('@next/next/no-html-link-for-pages'), msg('eslint-core-rule')] },
    { filePath: 'b.tsx', messages: [msg('react-hooks/exhaustive-deps'), { ruleId: 'jsx-a11y/alt-text', severity: 2, message: 'Missing alt', line: 2, column: 1 }] },
  ];
  const read = readLintReport(report);
  assert.deepEqual(read.skipped, { count: 5, plugins: ['@next/next', 'react-hooks'] });
  assert.deepEqual(read.findings.map((x) => x.rule), ['jsx-a11y/alt-text']);
  assert.deepEqual(readLintReport(eslint).skipped, { count: 0, plugins: [] });
});

test('a missing a11y plugin rule is still invalid and is not counted as skipped', () => {
  const report = [{ filePath: 'a', messages: [{ ruleId: 'jsx-a11y/alt-text', severity: 2, message: "Definition for rule 'jsx-a11y/alt-text' was not found.", line: 1, column: 1 }] }];
  assert.match(lintReportProblem(report), /plugin/);
  assert.equal(readLintReport(report).skipped.count, 0);
});

test('readLintReportFiles adds up the skips of every file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-skip-'));
  const one = (name, id) => { const p = join(dir, name); writeFileSync(p, JSON.stringify([{ filePath: 'a', messages: [{ ruleId: id, severity: 2, message: `Definition for rule '${id}' was not found.`, line: 1, column: 1 }] }])); return p; };
  try {
    const { skipped } = readLintReportFiles([one('1.json', 'react-hooks/refs'), one('2.json', 'import/order')]);
    assert.deepEqual(skipped, { count: 2, plugins: ['import', 'react-hooks'] });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('every message of the gate-only report is read, whatever the plugin names its rules', () => {
  const ids = ['@angular-eslint/template/alt-text', '@angular-eslint/template/click-events-have-key-events', 'svelte/valid-compile', 'vuejs-accessibility/alt-text', 'jsx-a11y/alt-text'];
  const report = [{ filePath: 'src/x', messages: ids.map((ruleId, i) => ({ ruleId, severity: 2, message: 'm', line: i + 1, column: 1 })) }];
  const fs = readLintReport(report).findings;
  assert.deepEqual(fs.map((x) => x.rule), ids);
  assert.ok(fs.every((x) => x.source === 'lint'));
  assert.deepEqual(fs.map((x) => x.severity), ['recommended', 'recommended', 'recommended', 'recommended', 'required']); // only the jsx-a11y map cites criteria
});

test('messages without a rule id (parse errors) are still skipped', () => {
  const report = [{ filePath: 'a.js', messages: [{ ruleId: null, severity: 2, message: 'Parsing error', line: 1, column: 1 }] }];
  assert.deepEqual(readLintReport(report).findings, []);
});

test('rules whose docs cite no WCAG criterion map to none', async () => {
  const { JSX_A11Y_CRITERIA } = await import('./lint-readers.mjs');
  assert.deepEqual(JSX_A11Y_CRITERIA['jsx-a11y/aria-activedescendant-has-tabindex'], []);
});

test('jsx-a11y criteria follow each rule docs page (6.10.2)', async () => {
  const { JSX_A11Y_CRITERIA: C } = await import('./lint-readers.mjs');
  assert.deepEqual(C['jsx-a11y/control-has-associated-label'], ['1.3.1', '3.3.2', '4.1.2']);
  assert.deepEqual(C['jsx-a11y/iframe-has-title'], ['2.4.1', '4.1.2']);
  assert.deepEqual(C['jsx-a11y/label-has-associated-control'], ['1.3.1', '3.3.2', '4.1.2']);
  assert.deepEqual(C['jsx-a11y/media-has-caption'], ['1.2.2', '1.2.3']);
  assert.deepEqual(C['jsx-a11y/no-noninteractive-tabindex'], ['2.1.1']);
  assert.deepEqual(C['jsx-a11y/no-noninteractive-element-interactions'], ['4.1.2']);
  assert.deepEqual(C['jsx-a11y/no-static-element-interactions'], ['4.1.2']);
  assert.deepEqual(C['jsx-a11y/anchor-is-valid'], ['2.1.1']);
  assert.deepEqual(C['jsx-a11y/scope'], ['1.3.1']); // docs also cite 4.1.1, which WCAG 2.2 removed
});

test('a fatal message (parse error) makes the report a problem, naming file and message', () => {
  const report = [{ filePath: 'src/a.jsx', messages: [{ ruleId: null, fatal: true, severity: 2, message: 'Parsing error: Unexpected token', line: 1, column: 1 }] }];
  assert.match(lintReportProblem(report), /src\/a\.jsx.*Parsing error/);
});

const reportsDir = () => mkdtempSync(join(tmpdir(), 'lint-reports-'));
const write = (dir, name, content) => { const p = join(dir, name); writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content)); return p; };
const thrown = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('expected a throw'); };

test('readLintReportFiles: reads and checks every file, returns the findings', () => {
  const dir = reportsDir();
  const a = write(dir, 'a.json', eslint), b = write(dir, 'b.json', hv);
  const { findings } = readLintReportFiles([a, b]);
  assert.deepEqual(findings, [...readLintReport(eslint).findings, ...readLintReport(hv).findings]);
  assert.deepEqual(readLintReportFiles([write(dir, 'clean.json', [])]), { findings: [], skipped: { count: 0, plugins: [] } });
});

test('readLintReportFiles: one error names the path of a file with bad JSON', () => {
  const bad = write(reportsDir(), 'bad.json', '{not json');
  const e = thrown(() => readLintReportFiles([bad]));
  assert.equal(e.problems.length, 1);
  assert.ok(e.problems[0].startsWith(`${bad}: `));
  assert.equal(e.message, e.problems.join('; '));
});

test('readLintReportFiles: a missing file and a wrong shape each name their path', () => {
  const dir = reportsDir();
  const missing = join(dir, 'missing.json'), shape = write(dir, 'shape.json', {});
  const e = thrown(() => readLintReportFiles([missing, shape]));
  assert.equal(e.problems.length, 2);
  assert.ok(e.problems[0].startsWith(`${missing}: `));
  assert.equal(e.problems[1], `${shape}: ${lintReportProblem({})}`);
});

test('readLintReportFiles: problems are collected across a mix of good and bad files', () => {
  const dir = reportsDir();
  const good = write(dir, 'good.json', eslint), bad = write(dir, 'bad.json', 'x'), missing = join(dir, 'gone.json');
  const e = thrown(() => readLintReportFiles([bad, good, missing]));
  assert.equal(e.problems.length, 2);
  assert.ok(e.problems[0].startsWith(`${bad}: `));
  assert.ok(e.problems[1].startsWith(`${missing}: `));
  assert.ok(!e.problems.some((p) => p.includes(good)));
});
