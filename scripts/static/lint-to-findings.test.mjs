import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintToFindings, lintReportProblem, RULE_CRITERIA } from './lint-to-findings.mjs';

const sample = [{
  filePath: '/proj/src/Login.tsx',
  messages: [
    { ruleId: 'jsx-a11y/alt-text', severity: 2, message: 'img elements must have an alt prop.', line: 12, column: 5 },
    { ruleId: 'jsx-a11y/no-autofocus', severity: 1, message: 'No autofocus.', line: 3, column: 2 },
    { ruleId: 'no-unused-vars', severity: 1, message: 'unused', line: 1, column: 1 },
    { ruleId: null, severity: 2, message: 'Parsing error', line: 1, column: 1 },
  ],
}];

test('keeps only jsx-a11y rules and uses the findings shape', () => {
  const f = lintToFindings(sample, { cwd: '/proj' });
  assert.equal(f.length, 2);
  const a = f[0];
  assert.equal(a.source, 'lint');
  assert.equal(a.evidence, 'code');
  assert.equal(a.rule, 'jsx-a11y/alt-text');
  assert.deepEqual(a.wcag, ['1.1.1']);
  assert.equal(a.severity, 'required');
  assert.equal(a.impact, null);
  assert.equal(a.target, 'src/Login.tsx:12:5');
  assert.equal(a.flow, 'static');
  assert.equal(a.width, null);
  assert.match(a.id, /^[0-9a-f]{40}$/);
});

test('rule without a cited A/AA criterion is recommended; ids are stable', () => {
  const [, b] = lintToFindings(sample, { cwd: '/proj' });
  assert.equal(b.severity, 'recommended');
  assert.deepEqual(b.wcag, []);
  assert.equal(lintToFindings(sample, { cwd: '/proj' })[1].id, b.id);
});

test('map covers rules by name', () => {
  assert.deepEqual(RULE_CRITERIA['jsx-a11y/label-has-associated-control'], ['1.3.1', '3.3.2']);
});

test('id is file + rule + occurrence: moving a line does not change it, a second hit does', () => {
  const at = (line) => [{ filePath: '/proj/a.tsx', messages: [{ ruleId: 'jsx-a11y/alt-text', message: 'm', line, column: 1 }] }];
  const [x] = lintToFindings(at(5), { cwd: '/proj' });
  const [y] = lintToFindings(at(40), { cwd: '/proj' });
  assert.equal(x.id, y.id);
  assert.notEqual(x.target, y.target);
  const two = lintToFindings([{ filePath: '/proj/a.tsx', messages: [at(5)[0].messages[0], at(9)[0].messages[0]] }], { cwd: '/proj' });
  assert.notEqual(two[0].id, two[1].id);
  assert.equal(two[0].id, x.id);
});

test('severity follows the target', () => {
  const s = [{ filePath: 'a.tsx', messages: [{ ruleId: 'jsx-a11y/autocomplete-valid', message: 'm', line: 1, column: 1 }, { ruleId: 'jsx-a11y/alt-text', message: 'm', line: 2, column: 1 }] }];
  assert.deepEqual(lintToFindings(s, { target: { wcag: '2.0', level: 'AA' } }).map((f) => f.severity), ['recommended', 'required']);
  assert.deepEqual(lintToFindings(s).map((f) => f.severity), ['required', 'required']);
});

test('lintReportProblem rejects empty, malformed and plugin-less reports', () => {
  assert.match(lintReportProblem([]), /empty/);
  assert.match(lintReportProblem({}), /not a list/);
  assert.match(lintReportProblem([{ nope: 1 }]), /not `eslint -f json`/);
  assert.match(lintReportProblem([{ filePath: 'a', messages: [{ ruleId: null, message: "Definition for rule 'jsx-a11y/alt-text' not found." }] }]), /not loaded/);
  assert.equal(lintReportProblem([{ filePath: 'a', messages: [] }]), null);
});
