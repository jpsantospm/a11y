#!/usr/bin/env node
// Validates a11y.config.json against the schema, plus checks the schema can't express.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(readFileSync(resolve(here, '../../schema/a11y.config.schema.json'), 'utf8'));

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateSchema = ajv.compile(schema);

const LEVELS = { A: 1, AA: 2, AAA: 3 };
// Lowest target each market requires. EU: EN 301 549 v3.2.1 = WCAG 2.1 AA.
const MARKET_MINIMUM = { EU: { wcag: '2.1', level: 'AA' } };

function describe(err) {
  const where = err.instancePath || '(root)';
  return `${where}: ${err.message}${err.params && err.params.additionalProperty ? ` "${err.params.additionalProperty}"` : ''}`;
}

export function validateConfig(config) {
  const errors = [];
  if (!validateSchema(config)) {
    // oneOf noise: keep the specific errors, drop the generic "must match exactly one schema" ones.
    const specific = validateSchema.errors.filter((e) => e.keyword !== 'oneOf');
    for (const e of specific.length ? specific : validateSchema.errors) errors.push(describe(e));
    return errors;
  }

  const seen = new Set();
  config.flows.forEach((flow, i) => {
    if (seen.has(flow.id)) errors.push(`/flows/${i}/id: duplicate flow id "${flow.id}"`);
    seen.add(flow.id);
    if (!flow.steps.some((s) => 'scan' in s)) {
      errors.push(`/flows/${i}/steps: flow "${flow.id}" has no scan step; every flow needs at least one`);
    }
  });

  for (const market of config.markets) {
    const min = MARKET_MINIMUM[market];
    if (!min) continue;
    const below =
      Number(config.target.wcag) < Number(min.wcag) || LEVELS[config.target.level] < LEVELS[min.level];
    if (below) {
      errors.push(
        `/target: WCAG ${config.target.wcag} ${config.target.level} is below what market ${market} requires (WCAG ${min.wcag} ${min.level})`,
      );
    }
  }
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = resolve(process.argv[2] ?? 'a11y.config.json');
  let config;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    console.error(`Cannot read ${path}: ${e.message}`);
    process.exit(1);
  }
  const errors = validateConfig(config);
  if (errors.length) {
    console.error(`${path} is not valid:`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`${path} is valid.`);
}
