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
