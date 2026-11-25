import { runChecks } from './checks.mjs';

/**
 * For projects that already have Playwright tests: scan the page as it is, inside your own test.
 *
 *   const findings = await a11yScan(page, { flow: 'sign-in', checkpoint: 'login form' });
 *   expect(findings.filter((f) => f.severity === 'required')).toEqual([]);
 *
 * Options: `flow`, `checkpoint` (name the finding ids come from, keep them stable), `evidence`
 * ('browser' | 'mock-data'), `dialog: true` with `opener` (a Locator) for the dialog check.
 * One viewport only: reflow runs when it is 400 wide or narrower, zoom and text spacing when it is 1280 or wider.
 */
export async function a11yScan(page, { flow, checkpoint, evidence = 'browser', dialog = false, opener, target } = {}) {
  if (!flow || !checkpoint) throw new Error('a11yScan needs { flow, checkpoint }');
  const { findings } = await runChecks(page, { flow, checkpoint, evidence, target }, { dialog, opener });
  return findings;
}
