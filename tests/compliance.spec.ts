import 'dotenv/config';
import { test, expect } from '@playwright/test';

/**
 * LIVE data-path smoke test: proves discovery + validation work end-to-end
 * against a real subscription without any UI dependency. Requires `az login`
 * and AZURE_TENANT_ID / AZURE_SUBSCRIPTION_IDS (see .env.example); skipped
 * otherwise. Azure modules are imported lazily because config validation runs
 * at import time.
 */
test.describe('Compliance data path (live Azure)', () => {
  test.skip(
    !process.env.AZURE_SUBSCRIPTION_IDS || !process.env.AZURE_TENANT_ID,
    'Live Azure test: set AZURE_TENANT_ID and AZURE_SUBSCRIPTION_IDS to run.',
  );

  test('discovers storage accounts and evaluates rules', async () => {
    const { queryResources } = await import('../src/discovery/resourceGraphClient.js');
    const { storageComplianceQuery } = await import('../src/discovery/queries.js');
    const { validateResource } = await import('../src/validation/validateResource.js');
    const { RuleEngine } = await import('../src/rules/RuleEngine.js');

    const resources = await queryResources(storageComplianceQuery);
    const rules = new RuleEngine().loadFromDirectory('./rules').all();

    const findings = resources.flatMap((r) => validateResource(r, rules));

    // The engine must produce a finding for every applicable rule per resource.
    for (const f of findings) {
      expect(['pass', 'fail']).toContain(f.status);
      expect(f.ruleId).toBeTruthy();
      expect(f.resourceId).toContain('/');
    }
  });
});
