// The skills CLI parses SKILL.md frontmatter as YAML and skips the skill when it fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

test('skill: .env files are checked by name only, never read for values', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  for (const f of ['modes/walk.md', 'modes/setup.md', 'references/config.md']) assert.doesNotMatch(read(`./skills/a11y/${f}`), /check (what )?the app's (own )?`\.env`/);
  assert.match(read('./skills/a11y/SKILL.md'), /Never read or print values from `\.env` files/);
  for (const f of ['modes/walk.md', 'modes/setup.md']) assert.match(read(`./skills/a11y/${f}`), /with the command in `references\/config\.md`/);
  assert.match(read('./skills/a11y/references/config.md'), /for these names only, never for values/);
  assert.match(read('./README.md'), /^### Audits on skills\.sh$/m);
});

test('the documented .env command prints only listed NAME= forms, never anything past the =', () => {
  const doc = readFileSync(new URL('./skills/a11y/references/config.md', import.meta.url), 'utf8');
  const command = doc.match(/run `(find \. -maxdepth 1 -name '\.env\*' -exec grep [^`]+)`/)[1].replace('NAME1|NAME2', 'A|B_URL');
  const d = mkdtempSync(join(tmpdir(), 'a11y-env-'));
  try {
    writeFileSync(join(d, '.env'), 'A=secret1\nOTHER=x\nexport B_URL="https://secret2"\n  A =no\nC=A=B_URL=zzz\n');
    writeFileSync(join(d, '.env.local'), 'A=\'quoted secret3\'\r\nB_URL=secret4\r\n');
    writeFileSync(join(d, '.env.development'), 'KEY="-----BEGIN\nA=pem-secret5\n-----END"\n');
    writeFileSync(join(d, '.env.bom'), '\uFEFFA=secret6\nB_URL=secret7\n');
    const out = execSync(command, { cwd: d, encoding: 'utf8' });
    const lines = out.trim().split('\n');
    for (const l of lines) assert.match(l, /^\.\/\.env[\w.]*:\s*(export\s+)?(A|B_URL)=$/, l);
    assert.doesNotMatch(out, /secret/);
    assert.deepEqual(lines.map((l) => l.replace(/^\.\//, '').replace(/:\s*/, ':')).sort(), [
      '.env.bom:B_URL=', '.env.development:A=', '.env.local:A=', '.env.local:B_URL=', '.env:A=', '.env:export B_URL=',
    ].sort());
  } finally { rmSync(d, { recursive: true, force: true }); }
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
