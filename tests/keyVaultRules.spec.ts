import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RuleEngine } from '../src/rules/RuleEngine.js';
import { validateResource } from '../src/validation/validateResource.js';
import type { ResourceRecord } from '../src/model/ResourceRecord.js';
import type { Rule } from '../src/rules/ruleTypes.js';

/**
 * Behavioural tests for the Key Vault rule set. They load the real shipped
 * rules/key-vault.rule.json (so the actual KV rules are exercised) and assert
 * applicability isolation and expected/actual typing against synthetic vaults.
 * Only the KV file is loaded so the suite stays independent of env-backed rules
 * (e.g. subscription.rule.json) and needs no Azure credentials or portal state.
 */
const kvRuleFile = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'rules',
  'key-vault.rule.json',
);

function loadKvRules(): Rule[] {
  const parsed = JSON.parse(fs.readFileSync(kvRuleFile, 'utf8')) as Rule[];
  return new RuleEngine().loadRules(parsed).all();
}

function compliantVault(overrides: Partial<ResourceRecord> = {}): ResourceRecord {
  return {
    id: '/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/microsoft.keyvault/vaults/synthkv',
    name: 'synthkv',
    type: 'microsoft.keyvault/vaults',
    resourceGroup: 'rg',
    subscriptionId: '00000000-0000-0000-0000-000000000000',
    location: 'eastus',
    publicNetworkAccess: 'Disabled',
    defaultNetworkAction: 'Deny',
    softDeleteEnabled: true,
    softDeleteRetentionDays: 90,
    purgeProtectionEnabled: true,
    rbacAuthorizationEnabled: true,
    ...overrides,
  } as ResourceRecord;
}

const storageRecord: ResourceRecord = {
  id: '/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/microsoft.storage/storageAccounts/synthacct',
  name: 'synthacct',
  type: 'microsoft.storage/storageAccounts',
  resourceGroup: 'rg',
  subscriptionId: '00000000-0000-0000-0000-000000000000',
  location: 'eastus',
  minTlsVersion: 'TLS1_2',
} as ResourceRecord;

test.describe('Key Vault rules — applicability isolation', () => {
  test('Key Vault rules never run against a Storage account', () => {
    const findings = validateResource(storageRecord, loadKvRules());
    expect(findings).toHaveLength(0);
  });

  test('every Key Vault rule applies to a Key Vault (and only produces KV findings)', () => {
    const findings = validateResource(compliantVault(), loadKvRules());
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.ruleId.startsWith('KV-'))).toBe(true);
  });

  test('each applicable Key Vault rule yields exactly one finding per vault', () => {
    const kvRules = loadKvRules();
    const findings = validateResource(compliantVault(), kvRules);
    expect(findings).toHaveLength(kvRules.length);
    expect(new Set(findings.map((f) => f.ruleId)).size).toBe(kvRules.length);
  });
});

test.describe('Key Vault rules — verdicts and typing', () => {
  test('a fully compliant vault passes every Key Vault rule', () => {
    const findings = validateResource(compliantVault(), loadKvRules());
    expect(findings.every((f) => f.status === 'pass')).toBe(true);
  });

  test('a string field mismatch fails (publicNetworkAccess Enabled)', () => {
    const findings = validateResource(
      compliantVault({ publicNetworkAccess: 'Enabled' }),
      loadKvRules(),
    );
    const net = findings.find((f) => f.ruleId === 'KV-NET-001');
    expect(net?.status).toBe('fail');
    expect(net?.expected).toBe('Disabled');
    expect(net?.actual).toBe('Enabled');
  });

  test('a boolean field mismatch fails (purge protection disabled)', () => {
    const findings = validateResource(
      compliantVault({ purgeProtectionEnabled: false }),
      loadKvRules(),
    );
    const purge = findings.find((f) => f.ruleId === 'KV-PURGE-001');
    expect(purge?.status).toBe('fail');
    expect(purge?.expected).toBe(true);
    expect(purge?.actual).toBe(false);
  });

  test('an unset protection property (null) fails the boolean check', () => {
    const findings = validateResource(
      compliantVault({ purgeProtectionEnabled: null }),
      loadKvRules(),
    );
    const purge = findings.find((f) => f.ruleId === 'KV-PURGE-001');
    expect(purge?.status).toBe('fail');
  });
});
