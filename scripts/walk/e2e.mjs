import { runChecks, GATE_CHECKS } from './checks.mjs';

/**
 * For projects that already have Playwright tests: scan the page as it is, inside your own test.
 *
 *   const findings = await a11yScan(page, { flow: 'sign-in', checkpoint: 'login form' });
 *   // New or already clean pages only: assert no `required` finding. On a legacy page with known failures this
 *   // would fail on day one; the gate (scripts/gate) holds those back with its baseline.
 *   expect(findings.filter((f) => f.severity === 'required')).toEqual([]);
 *
 * Options: `flow`, `checkpoint` (name the finding ids come from, keep them stable), `evidence`
 * ('browser' | 'mock-data'), `dialog: true` with `opener` (a Locator) for the dialog check.
 * `checks`: by default the same checks as the gate (dialog, axe, rendered-html); `checks: 'all'` runs all ten.
 */
export async function a11yScan(page, { flow, checkpoint, evidence = 'browser', dialog = false, opener, target, checks = 'gate' } = {}) {
  if (!flow || !checkpoint) throw new Error('a11yScan needs { flow, checkpoint }');
  if (checks !== 'gate' && checks !== 'all') throw new Error("a11yScan `checks` must be 'gate' (default) or 'all'");
  const { findings } = await runChecks(page, { flow, checkpoint, evidence, target }, { dialog, opener, only: checks === 'all' ? undefined : GATE_CHECKS });
  return findings;
}
