import { test, expect } from '@playwright/test';
import {
  storageComplianceQuery,
  buildStorageQuery,
  nsgComplianceQuery,
  buildNsgQuery,
  firewallComplianceQuery,
  buildFirewallQuery,
  keyVaultComplianceQuery,
  buildKeyVaultQuery,
  complianceQueries,
} from '../src/discovery/queries.js';

/**
 * Pure unit tests for the resource-selection KQL composer. No env/browser/Azure
 * dependency, so they are fast and CI-safe. They lock in the `where` clauses and
 * the injection guard used to scope a run to specific resource groups / names / id.
 */
test.describe('buildStorageQuery — resource selection filters', () => {
  test('no selection returns the base query unchanged', () => {
    expect(buildStorageQuery()).toBe(storageComplianceQuery);
    expect(buildStorageQuery({})).toBe(storageComplianceQuery);
    expect(buildStorageQuery({ resourceGroups: [], resourceNames: [] })).toBe(storageComplianceQuery);
  });

  test('resource groups emit a case-insensitive in~ clause', () => {
    const q = buildStorageQuery({ resourceGroups: ['rg-a', 'rg-b'] });
    expect(q).toContain(storageComplianceQuery);
    expect(q).toContain("| where resourceGroup in~ ('rg-a', 'rg-b')");
    expect(q).not.toContain('| where name');
  });

  test('names emit a case-insensitive in~ clause', () => {
    const q = buildStorageQuery({ resourceNames: ['stg1'] });
    expect(q).toContain("| where name in~ ('stg1')");
  });

  test('groups and names are ANDed together', () => {
    const q = buildStorageQuery({ resourceGroups: ['rg-a'], resourceNames: ['stg1', 'stg2'] });
    expect(q).toContain("| where resourceGroup in~ ('rg-a')");
    expect(q).toContain("| where name in~ ('stg1', 'stg2')");
  });

  test('an explicit resourceId wins and ignores groups/names', () => {
    const id = '/subscriptions/s/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/stg1';
    const q = buildStorageQuery({ resourceId: id, resourceGroups: ['rg-a'], resourceNames: ['stg1'] });
    expect(q).toContain(`| where id =~ '${id}'`);
    expect(q).not.toContain('resourceGroup in~');
    expect(q).not.toContain('name in~');
  });

  test('blank entries are trimmed away', () => {
    expect(buildStorageQuery({ resourceGroups: ['  ', ''] })).toBe(storageComplianceQuery);
    const q = buildStorageQuery({ resourceGroups: [' rg-a '] });
    expect(q).toContain("| where resourceGroup in~ ('rg-a')");
  });

  test('a value containing a quote is rejected (injection guard)', () => {
    expect(() => buildStorageQuery({ resourceGroups: ["rg') | project 1 //"] })).toThrow(/quotes are not allowed/);
    expect(() => buildStorageQuery({ resourceId: "x' or '1'='1" })).toThrow(/quotes are not allowed/);
  });
});

/**
 * The NSG and Firewall builders share the same selection composer as storage, so
 * these lock in (a) the resource-type filter and projected verdict fields each
 * rule set consumes, and (b) that the shared selection/injection behaviour
 * applies identically. KQL execution semantics are validated on the live data
 * path only (see tests.instructions.md).
 */
test.describe('buildNsgQuery — shape and selection', () => {
  test('no selection returns the base NSG query unchanged', () => {
    expect(buildNsgQuery()).toBe(nsgComplianceQuery);
  });

  test('filters NSGs and reads CUSTOM security rules, not Azure defaults', () => {
    expect(nsgComplianceQuery).toContain("type =~ 'microsoft.network/networkSecurityGroups'");
    expect(nsgComplianceQuery).toContain('properties.securityRules');
    expect(nsgComplianceQuery).not.toContain('defaultSecurityRules');
  });

  test('projects the scalar verdict fields the NSG rules consume', () => {
    expect(nsgComplianceQuery).toContain('openManagementPorts');
    expect(nsgComplianceQuery).toContain('anyAnyInboundAllow');
    expect(nsgComplianceQuery).toContain('anyAnyOutboundAllow');
  });

  test('uses ARG-supported operators (mv-expand + join), never mv-apply', () => {
    // ARG's KQL subset rejects mv-apply with a ParserFailure; the array
    // flattening must use mv-expand + summarize-by-id joined to the base row.
    expect(nsgComplianceQuery).not.toContain('mv-apply');
    expect(nsgComplianceQuery).toContain('mv-expand');
    expect(nsgComplianceQuery).toContain('join kind=leftouter');
  });

  test('reuses the shared selection and injection guard', () => {
    const q = buildNsgQuery({ resourceGroups: ['rg-a'] });
    expect(q).toContain("| where resourceGroup in~ ('rg-a')");
    expect(() => buildNsgQuery({ resourceNames: ["x') | project 1 //"] })).toThrow(/quotes are not allowed/);
  });
});

test.describe('buildFirewallQuery — shape and selection', () => {
  test('no selection returns the base firewall query unchanged', () => {
    expect(buildFirewallQuery()).toBe(firewallComplianceQuery);
  });

  test('filters Azure Firewalls and projects the verdict fields the rules consume', () => {
    expect(firewallComplianceQuery).toContain("type =~ 'microsoft.network/azureFirewalls'");
    expect(firewallComplianceQuery).toContain('threatIntelMode');
    expect(firewallComplianceQuery).toContain('anyAnyNetworkAllow');
    expect(firewallComplianceQuery).toContain('properties.networkRuleCollections');
  });

  test('uses ARG-supported operators (mv-expand + join), never mv-apply', () => {
    expect(firewallComplianceQuery).not.toContain('mv-apply');
    expect(firewallComplianceQuery).toContain('mv-expand');
    expect(firewallComplianceQuery).toContain('join kind=leftouter');
  });

  test('reuses the shared selection and injection guard', () => {
    const q = buildFirewallQuery({ resourceNames: ['fw1'] });
    expect(q).toContain("| where name in~ ('fw1')");
    expect(() => buildFirewallQuery({ resourceId: "x' or '1'='1" })).toThrow(/quotes are not allowed/);
  });
});

test.describe('buildKeyVaultQuery — shape and selection', () => {
  test('no selection returns the base Key Vault query unchanged', () => {
    expect(buildKeyVaultQuery()).toBe(keyVaultComplianceQuery);
  });

  test('filters Key Vaults and projects the scalar verdict fields the rules consume', () => {
    expect(keyVaultComplianceQuery).toContain("type =~ 'microsoft.keyvault/vaults'");
    expect(keyVaultComplianceQuery).toContain('publicNetworkAccess');
    expect(keyVaultComplianceQuery).toContain('defaultNetworkAction');
    expect(keyVaultComplianceQuery).toContain('softDeleteEnabled');
    expect(keyVaultComplianceQuery).toContain('purgeProtectionEnabled');
    expect(keyVaultComplianceQuery).toContain('rbacAuthorizationEnabled');
  });

  test('reads direct scalar properties (no array flattening needed)', () => {
    expect(keyVaultComplianceQuery).not.toContain('mv-expand');
    expect(keyVaultComplianceQuery).not.toContain('mv-apply');
  });

  test('reuses the shared selection and injection guard', () => {
    const q = buildKeyVaultQuery({ resourceNames: ['kv1'] });
    expect(q).toContain("| where name in~ ('kv1')");
    expect(() => buildKeyVaultQuery({ resourceId: "x' or '1'='1" })).toThrow(/quotes are not allowed/);
  });
});

test.describe('complianceQueries — the ordered discovery set', () => {
  test('returns storage, NSG, firewall and Key Vault queries and threads selection to each', () => {
    const queries = complianceQueries({ resourceGroups: ['rg-a'] });
    expect(queries).toHaveLength(4);
    expect(queries[0]).toContain("type =~ 'microsoft.storage/storageAccounts'");
    expect(queries[1]).toContain("type =~ 'microsoft.network/networkSecurityGroups'");
    expect(queries[2]).toContain("type =~ 'microsoft.network/azureFirewalls'");
    expect(queries[3]).toContain("type =~ 'microsoft.keyvault/vaults'");
    for (const q of queries) {
      expect(q).toContain("| where resourceGroup in~ ('rg-a')");
    }
  });

  test('with no selection returns each base query unchanged', () => {
    const queries = complianceQueries();
    expect(queries[0]).toBe(storageComplianceQuery);
    expect(queries[1]).toBe(nsgComplianceQuery);
    expect(queries[2]).toBe(firewallComplianceQuery);
    expect(queries[3]).toBe(keyVaultComplianceQuery);
  });
});
