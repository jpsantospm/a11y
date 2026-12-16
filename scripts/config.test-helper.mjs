// Shared by tests: the kit's example config with a test commit, so it passes validation.
import { readFileSync } from 'node:fs';

export const exampleConfig = (commit = 'a'.repeat(40)) => ({
  ...JSON.parse(readFileSync(new URL('../schema/a11y.config.example.json', import.meta.url), 'utf8')),
  kit: { commit },
});
