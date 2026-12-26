import { test, expect } from '@playwright/test';
import { enrichFindings } from '../src/ai/enrichFindings.js';
import type { ChatClient } from '../src/ai/azureOpenAiClient.js';
import type { Finding } from '../src/model/Finding.js';

/**
 * Unit tests for the enrichment stage. Offline: a fake ChatClient is injected.
 * Enrichment MUST touch failed findings only, MUST never throw, and MUST never
 * alter the deterministic verdict.
 */
function finding(status: 'pass' | 'fail', ruleId: string): Finding {
  return {
    resourceId: '/subscriptions/synth/resourceGroups/rg/providers/microsoft.keyvault/vaults/v',
    resourceName: 'v',
    resourceType: 'microsoft.keyvault/vaults',
    subscriptionId: '00000000-0000-0000-0000-000000000000',
    ruleId,
    ruleDescription: 'desc',
    field: 'publicNetworkAccess',
    expected: 'Disabled',
    actual: status === 'fail' ? 'Enabled' : 'Disabled',
    status,
  };
}

const validJson = JSON.stringify({
  explanation: 'e',
  impact: 'i',
  remediationSteps: ['r1'],
  validationSteps: ['v1'],
  assumptions: [],
});

function client(impl: ChatClient['complete']): ChatClient {
  return { complete: impl };
}

test.describe('enrichFindings — gating', () => {
  test('marks failures disabled when not enabled', async () => {
    const findings = [finding('fail', 'KV-NET-001'), finding('pass', 'KV-DEL-001')];
    await enrichFindings(findings, { enabled: false });
    expect(findings[0].aiEnrichment).toEqual({ status: 'disabled' });
    // Passing findings are never enriched.
    expect(findings[1].aiEnrichment).toBeUndefined();
  });

  test('marks failures unavailable when enabled but no client is configured', async () => {
    const findings = [finding('fail', 'KV-NET-001')];
    await enrichFindings(findings, { enabled: true, unavailableReason: 'not configured' });
    expect(findings[0].aiEnrichment?.status).toBe('unavailable');
    expect(findings[0].aiEnrichment?.error).toBe('not configured');
  });

  test('does nothing when there are no failures', async () => {
    const findings = [finding('pass', 'KV-DEL-001')];
    let called = false;
    await enrichFindings(findings, {
      enabled: true,
      client: client(async () => {
        called = true;
        return validJson;
      }),
    });
    expect(called).toBe(false);
    expect(findings[0].aiEnrichment).toBeUndefined();
  });
});

test.describe('enrichFindings — generation', () => {
  test('attaches a generated draft with disclaimer and provenance', async () => {
    const findings = [finding('fail', 'KV-NET-001'), finding('pass', 'KV-DEL-001')];
    await enrichFindings(findings, {
      enabled: true,
      deployment: 'gpt-5-mini',
      client: client(async () => validJson),
    });
    const e = findings[0].aiEnrichment;
    expect(e?.status).toBe('generated');
    expect(e?.draft?.explanation).toBe('e');
    expect(e?.disclaimer).toContain('Verify accuracy');
    expect(e?.provenance?.deployment).toBe('gpt-5-mini');
    // Verdict is untouched; passing finding still not enriched.
    expect(findings[0].status).toBe('fail');
    expect(findings[1].aiEnrichment).toBeUndefined();
  });

  test('marks unavailable when the model returns non-JSON', async () => {
    const findings = [finding('fail', 'KV-NET-001')];
    await enrichFindings(findings, {
      enabled: true,
      client: client(async () => 'not json at all'),
    });
    expect(findings[0].aiEnrichment?.status).toBe('unavailable');
  });

  test('marks unavailable when the model output fails schema validation', async () => {
    const findings = [finding('fail', 'KV-NET-001')];
    await enrichFindings(findings, {
      enabled: true,
      client: client(async () => JSON.stringify({ status: 'pass' })),
    });
    expect(findings[0].aiEnrichment?.status).toBe('unavailable');
    expect(findings[0].aiEnrichment?.error).toContain('schema');
  });

  test('never throws when the client errors; records the error', async () => {
    const findings = [finding('fail', 'KV-NET-001')];
    await enrichFindings(findings, {
      enabled: true,
      client: client(async () => {
        throw new Error('boom');
      }),
    });
    expect(findings[0].aiEnrichment?.status).toBe('unavailable');
    expect(findings[0].aiEnrichment?.error).toBe('boom');
  });
});
