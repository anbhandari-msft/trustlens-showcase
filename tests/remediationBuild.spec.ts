import { test, expect } from '@playwright/test';
import { buildRemediationExport } from '../src/remediation/buildRemediationCandidates.js';
import { Finding } from '../src/model/Finding.js';

/**
 * Offline unit tests for the deterministic remediation builder. No Azure
 * credentials or portal state. Uses synthetic findings only. Asserts observable
 * output: failures-only, stable ids, derived fields, masking, and the AI
 * draft/disclaimer boundary.
 */

const SUB = '11111111-2222-3333-4444-555555555555';
const RID =
  `/subscriptions/${SUB}/resourceGroups/rg-compliance-test` +
  `/providers/Microsoft.Storage/storageAccounts/stgexample001`;

function failFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    resourceId: RID,
    resourceName: 'stgexample001',
    resourceType: 'microsoft.storage/storageaccounts',
    subscriptionId: SUB,
    ruleId: 'STG-TLS-001',
    ruleDescription: 'Storage account enforces TLS 1.2',
    field: 'minTlsVersion',
    expected: 'TLS1_2',
    actual: 'TLS1_0',
    status: 'fail',
    controlMappings: [
      { framework: 'HITRUST', controlId: '10.a', title: 'Transmission protection', rationale: 'TLS in transit.' },
    ],
    ...overrides,
  };
}

test.describe('buildRemediationExport — selection and envelope', () => {
  test('excludes passing findings; only failures become candidates', () => {
    const findings = [
      failFinding(),
      failFinding({ ruleId: 'PASS-001', status: 'pass' }),
    ];
    const out = buildRemediationExport(findings, { sourceReportPath: 'output/reports/compliance.json', mask: false });
    expect(out.candidates).toHaveLength(1);
    expect(out.candidates[0].ruleId).toBe('STG-TLS-001');
  });

  test('envelope carries source path and masked flag', () => {
    const out = buildRemediationExport([failFinding()], { sourceReportPath: 'r.json', mask: true });
    expect(out.sourceReportPath).toBe('r.json');
    expect(out.masked).toBe(true);
    expect(typeof out.generatedAt).toBe('string');
  });
});

test.describe('buildRemediationExport — deterministic derivations', () => {
  test('candidateId is stable across builds and independent of masking', () => {
    const a = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: false }).candidates[0];
    const b = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: true }).candidates[0];
    expect(a.candidateId).toBe(b.candidateId);
    expect(a.candidateId).toMatch(/^[0-9a-f]{64}$/);
  });

  test('different rule or resource yields a different candidateId', () => {
    const base = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: false }).candidates[0];
    const other = buildRemediationExport([failFinding({ ruleId: 'STG-HTTPS-001' })], { sourceReportPath: 'r', mask: false }).candidates[0];
    expect(other.candidateId).not.toBe(base.candidateId);
  });

  test('parses resource group from the ARM id', () => {
    const c = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: false }).candidates[0];
    expect(c.resourceGroup).toBe('rg-compliance-test');
  });

  test('derives title, tags, priority, and acceptance criteria', () => {
    const c = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: false }).candidates[0];
    expect(c.title).toBe('[STG-TLS-001] Storage account enforces TLS 1.2 — stgexample001');
    expect(c.priority).toBe('Medium');
    expect(c.tags).toContain('trustlens');
    expect(c.tags).toContain('STG-TLS-001');
    expect(c.tags).toContain('microsoft.storage/storageaccounts');
    expect(c.tags).toContain('type:StorageAccount');
    expect(c.tags).toContain('stgexample001');
    expect(c.tags).toContain('severity:Medium');
    expect(c.tags).toContain('HITRUST:10.a');
    expect(c.acceptanceCriteria).toContain('STG-TLS-001');
    expect(c.acceptanceCriteria).toContain('TLS1_2');
  });

  test('flags every candidate as an automated finding requiring review', () => {
    const c = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: false }).candidates[0];
    expect(c.tags).toContain('AutomatedFinding');
    expect(c.tags).toContain('ReviewRequired');
    // Review tags are present regardless of masking.
    const masked = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: true }).candidates[0];
    expect(masked.tags).toContain('AutomatedFinding');
    expect(masked.tags).toContain('ReviewRequired');
  });
});

test.describe('buildRemediationExport — masking boundary', () => {
  test('masks subscription id and the GUID inside the resource id when mask=true', () => {
    const c = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: true }).candidates[0];
    expect(c.subscriptionId).not.toBe(SUB);
    expect(c.resourceId).not.toContain(SUB);
    // The RG name is not a GUID/email, so it survives masking.
    expect(c.resourceId).toContain('rg-compliance-test');
  });

  test('emits raw identifiers when mask=false', () => {
    const c = buildRemediationExport([failFinding()], { sourceReportPath: 'r', mask: false }).candidates[0];
    expect(c.subscriptionId).toBe(SUB);
    expect(c.resourceId).toBe(RID);
  });

  test('masks a sensitive expected/actual value', () => {
    const c = buildRemediationExport(
      [failFinding({ sensitive: true, expected: SUB, actual: '00000000-0000-0000-0000-000000000000' })],
      { sourceReportPath: 'r', mask: true },
    ).candidates[0];
    expect(c.expected).not.toBe(SUB);
    expect(c.actual).not.toBe('00000000-0000-0000-0000-000000000000');
  });
});

test.describe('buildRemediationExport — AI draft boundary', () => {
  test('includes the AI draft and disclaimer only when status is generated', () => {
    const c = buildRemediationExport(
      [
        failFinding({
          aiEnrichment: {
            status: 'generated',
            disclaimer: 'AI-generated draft. Verify accuracy and applicability before acting.',
            provenance: { deployment: 'gpt-5-mini', generatedAt: '2026-09-09T00:00:00.000Z' },
            draft: {
              explanation: 'TLS 1.0 is permitted, weakening transport security.',
              impact: 'Traffic could be downgraded to a weak cipher.',
              remediationSteps: ['Set minimum TLS version to 1.2.'],
              validationSteps: ['Confirm STG-TLS-001 passes.'],
              assumptions: [],
            },
          },
        }),
      ],
      { sourceReportPath: 'r', mask: false },
    ).candidates[0];
    expect(c.ai).toBeDefined();
    expect(c.ai?.explanation).toContain('TLS 1.0');
    expect(c.ai?.disclaimer).toContain('AI-generated draft');
    expect(c.ai?.deployment).toBe('gpt-5-mini');
  });

  test('omits the AI section when enrichment is disabled or unavailable', () => {
    const disabled = buildRemediationExport(
      [failFinding({ aiEnrichment: { status: 'disabled' } })],
      { sourceReportPath: 'r', mask: false },
    ).candidates[0];
    const unavailable = buildRemediationExport(
      [failFinding({ aiEnrichment: { status: 'unavailable', error: 'timeout' } })],
      { sourceReportPath: 'r', mask: false },
    ).candidates[0];
    expect(disabled.ai).toBeUndefined();
    expect(unavailable.ai).toBeUndefined();
  });
});
