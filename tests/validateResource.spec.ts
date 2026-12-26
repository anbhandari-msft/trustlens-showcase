import { test, expect } from '@playwright/test';
import { validateResource } from '../src/validation/validateResource.js';
import type { ResourceRecord } from '../src/model/ResourceRecord.js';
import type { Rule } from '../src/rules/ruleTypes.js';

/**
 * Behavioural unit tests for control-mapping propagation. Control mappings are
 * authored, deterministic metadata: they must flow rule -> finding unchanged and
 * must never influence the pass/fail verdict.
 */
function record(overrides: Partial<ResourceRecord> = {}): ResourceRecord {
  return {
    id: '/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/microsoft.storage/storageAccounts/synthacct',
    name: 'synthacct',
    type: 'microsoft.storage/storageAccounts',
    resourceGroup: 'rg',
    subscriptionId: '00000000-0000-0000-0000-000000000000',
    location: 'eastus',
    minTlsVersion: 'TLS1_2',
    ...overrides,
  } as ResourceRecord;
}

const mappedRule: Rule = {
  id: 'STG-TLS-001',
  description: 'Minimum TLS version must be 1.2',
  appliesToType: 'microsoft.storage/storageAccounts',
  field: 'minTlsVersion',
  operator: 'eq',
  expected: 'TLS1_2',
  controlMappings: [
    {
      framework: 'HITRUST',
      controlId: 'SYNTHETIC-01',
      title: 'Synthetic transport protection',
      rationale: 'Synthetic rationale for tests only.',
    },
  ],
};

test.describe('validateResource — control mapping propagation', () => {
  test('propagates controlMappings from rule to finding', () => {
    const [finding] = validateResource(record(), [mappedRule]);
    expect(finding.controlMappings).toEqual(mappedRule.controlMappings);
  });

  test('omits controlMappings when the rule declares none', () => {
    const { controlMappings, ...unmapped } = mappedRule;
    void controlMappings;
    const [finding] = validateResource(record(), [unmapped]);
    expect(finding.controlMappings).toBeUndefined();
  });

  test('control mappings do not affect the verdict (same status pass and fail)', () => {
    const { controlMappings, ...unmapped } = mappedRule;
    void controlMappings;

    const passMapped = validateResource(record(), [mappedRule])[0];
    const passUnmapped = validateResource(record(), [unmapped])[0];
    expect(passMapped.status).toBe('pass');
    expect(passUnmapped.status).toBe(passMapped.status);

    const failMapped = validateResource(record({ minTlsVersion: 'TLS1_0' }), [mappedRule])[0];
    const failUnmapped = validateResource(record({ minTlsVersion: 'TLS1_0' }), [unmapped])[0];
    expect(failMapped.status).toBe('fail');
    expect(failUnmapped.status).toBe(failMapped.status);
  });
});
