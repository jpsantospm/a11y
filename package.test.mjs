import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const pkg = read('./package.json');
const lock = read('./package-lock.json');
const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies'];
const EXACT = /^\d+\.\d+\.\d+$/;

test('every dependency is an exact x.y.z version', () => {
  for (const section of SECTIONS) {
    for (const [name, range] of Object.entries(pkg[section] ?? {})) {
      assert.match(range, EXACT, `${section}.${name} is "${range}", not an exact version`);
    }
  }
});

test('playwright-core is a direct dependency at the version @playwright/test pins', () => {
  assert.ok(pkg.dependencies['playwright-core'], 'playwright-core is not a direct dependency');
  assert.equal(pkg.dependencies['playwright-core'], pkg.dependencies['@playwright/test']);
});

test('package-lock.json root matches package.json', () => {
  const root = lock.packages[''];
  for (const section of SECTIONS) {
    assert.deepEqual(root[section] ?? {}, pkg[section] ?? {}, `lock root ${section} differs`);
  }
});
