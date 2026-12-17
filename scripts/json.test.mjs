import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJson } from './json.mjs';

test('readJson: parsed JSON, or null when the file is missing or broken', () => {
  const d = mkdtempSync(join(tmpdir(), 'a11y-json-'));
  writeFileSync(join(d, 'ok.json'), '{"a":1}');
  writeFileSync(join(d, 'bad.json'), '{');
  assert.deepEqual(readJson(join(d, 'ok.json')), { a: 1 });
  assert.equal(readJson(join(d, 'bad.json')), null);
  assert.equal(readJson(join(d, 'none.json')), null);
});
