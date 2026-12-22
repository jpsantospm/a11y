// The skills CLI parses SKILL.md frontmatter as YAML and skips the skill when it fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

test('SKILL.md frontmatter is valid YAML with name and description', () => {
  const text = readFileSync(new URL('./skills/a11y/SKILL.md', import.meta.url), 'utf8');
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(fm, 'frontmatter block');
  const data = parse(fm[1]);
  assert.equal(data.name, 'a11y');
  assert.equal(typeof data.description, 'string');
  assert.ok(data.description.length > 20);
});

// A project's ACCESSIBILITY.md never holds a bare path into the kit's references folder:
// it would look like a project file. Each mention lies inside a `{{With `kit.source` …}}` span.
function bareKitReferences(text) {
  const spans = [];
  const stack = [];
  for (let i = 0; i < text.length - 1; i++) {
    if (text.startsWith('{{', i)) { stack.push(i); i++; }
    else if (text.startsWith('}}', i) && stack.length) {
      const start = stack.pop();
      if (text.startsWith('{{With `kit.source`', start)) spans.push([start, i + 2]);
      i++;
    }
  }
  return [...text.matchAll(/references\//g)]
    .filter((m) => !spans.some(([a, b]) => m.index > a && m.index < b))
    .map((m) => text.slice(Math.max(0, m.index - 30), m.index + 30));
}

test('ACCESSIBILITY.md template: every references/ mention is inside a kit.source conditional', () => {
  const text = readFileSync(new URL('./skills/a11y/templates/ACCESSIBILITY.md', import.meta.url), 'utf8');
  assert.deepEqual(bareKitReferences(text.replace(/^<!--[\s\S]*?-->\n/, '')), []);
});

test('bare references/ check flags a bare path on a line that also has a conditional', () => {
  const line = 'see {{With `kit.source` `github:{{owner}}/{{repo}}`: "a". Otherwise: "`references/a.md` in the a11y skill"}} and `references/b.md`.';
  assert.equal(bareKitReferences(line).length, 1);
});

test('config.md kit.commit row links the README "Bump the kit" section, which exists', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const row = read('./skills/a11y/references/config.md').split('\n').find((l) => l.startsWith('| `kit.commit`'));
  assert.match(row, /\(https:\/\/github\.com\/jpsantospm\/a11y#bump-the-kit\)/);
  assert.match(read('./README.md'), /^### Bump the kit$/m);
});

test('ACCESSIBILITY.md template: the bump text points to the README section, not its own steps', () => {
  const text = readFileSync(new URL('./skills/a11y/templates/ACCESSIBILITY.md', import.meta.url), 'utf8');
  assert.match(text, /https:\/\/github\.com\/\{\{owner\}\}\/\{\{repo\}\}#bump-the-kit/);
  assert.match(text, /see 'Bump the kit' in the kit's README/);
  assert.doesNotMatch(text, /To bump it: change/);
});

test('ACCESSIBILITY.md template: with docs.statementInRepo false the statement links go to docs.statement only, with a default, plain-text references and Light kept', () => {
  const text = readFileSync(new URL('./skills/a11y/templates/ACCESSIBILITY.md', import.meta.url), 'utf8');
  const top = text.split('\n').find((l) => l.startsWith('This file tells contributors'));
  const s9 = text.split('## 9.')[1].split('## 10.')[0];
  for (const part of [top, s9]) {
    assert.match(part, /docs\.statementInRepo` false/);
    assert.match(part, /not set yet \(`docs\.statement`\)/);
  }
  assert.match(top, /never inside link syntax/);
  assert.match(s9, /tells the statement owner/);
  assert.match(text.split('-->')[0], /Light = drop § 9 \(the `docs\.statementInRepo` false text applies there only when `docs\.statement` is set/);
});

test('evals.json stays well-formed with unique ids', () => {
  const { evals } = JSON.parse(readFileSync(new URL('./evals/evals.json', import.meta.url), 'utf8'));
  assert.equal(new Set(evals.map((e) => e.id)).size, evals.length);
  for (const e of evals) assert.ok(e.eval_name && e.prompt && Array.isArray(e.expectations) && e.expectations.length);
});
