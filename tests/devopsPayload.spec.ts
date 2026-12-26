import { test, expect } from '@playwright/test';
import {
  buildWorkItemPatch,
  buildAttachmentRelationOp,
  CANDIDATE_TAG_PREFIX,
  REVIEW_BANNER,
  JsonPatchOp,
} from '../src/devops/workItemPayload.js';
import { RemediationCandidate } from '../src/remediation/RemediationCandidate.js';

/**
 * Offline tests for the pure ADO work-item payload builder. No Azure/ADO
 * credentials, no network. Synthetic candidates only.
 */

function candidate(overrides: Partial<RemediationCandidate> = {}): RemediationCandidate {
  return {
    candidateId: 'a'.repeat(64),
    ruleId: 'STG-TLS-001',
    ruleDescription: 'Storage account enforces TLS 1.2',
    field: 'minTlsVersion',
    expected: 'TLS1_2',
    actual: 'TLS1_0',
    resourceId: '/subscriptions/s/resourceGroups/rg/providers/x/y/n',
    resourceName: 'stgexample001',
    resourceType: 'microsoft.storage/storageaccounts',
    resourceGroup: 'rg',
    subscriptionId: 's',
    controlMappings: [
      { framework: 'HITRUST', controlId: '10.a', title: 'Transmission protection', rationale: 'TLS.' },
    ],
    title: '[STG-TLS-001] Storage account enforces TLS 1.2 — stgexample001',
    description: 'desc',
    priority: 'Medium',
    tags: ['trustlens', 'STG-TLS-001', 'HITRUST:10.a'],
    acceptanceCriteria: 'minTlsVersion is TLS1_2',
    ...overrides,
  };
}

const OPTS = { generatedAt: '2026-09-09T00:00:00.000Z' };

function field(ops: JsonPatchOp[], name: string): JsonPatchOp['value'] | undefined {
  return ops.find((o) => o.path === `/fields/${name}`)?.value;
}

test.describe('buildWorkItemPatch — shape and fields', () => {
  test('emits add ops for title, description, tags, and priority', () => {
    const ops = buildWorkItemPatch(candidate(), OPTS);
    expect(ops.every((o) => o.op === 'add')).toBe(true);
    expect(field(ops, 'System.Title')).toBe('[STG-TLS-001] Storage account enforces TLS 1.2 — stgexample001');
    expect(field(ops, 'Microsoft.VSTS.Common.Priority')).toBe(2);
    expect(typeof field(ops, 'System.Description')).toBe('string');
  });

  test('maps priority High->1, Medium->2, Low->3', () => {
    expect(field(buildWorkItemPatch(candidate({ priority: 'High' }), OPTS), 'Microsoft.VSTS.Common.Priority')).toBe(1);
    expect(field(buildWorkItemPatch(candidate({ priority: 'Low' }), OPTS), 'Microsoft.VSTS.Common.Priority')).toBe(3);
    expect(field(buildWorkItemPatch(candidate({ priority: 'Weird' }), OPTS), 'Microsoft.VSTS.Common.Priority')).toBe(2);
  });

  test('always includes the candidate-id tag for idempotency', () => {
    const tags = String(field(buildWorkItemPatch(candidate(), OPTS), 'System.Tags'));
    expect(tags).toContain(`${CANDIDATE_TAG_PREFIX}${'a'.repeat(64)}`);
    expect(tags).toContain('trustlens');
    expect(tags).toContain('HITRUST:10.a');
  });

  test('carries the review tags supplied by the candidate', () => {
    const tags = String(
      field(buildWorkItemPatch(candidate({ tags: ['trustlens', 'AutomatedFinding', 'ReviewRequired'] }), OPTS), 'System.Tags'),
    );
    expect(tags).toContain('AutomatedFinding');
    expect(tags).toContain('ReviewRequired');
  });

  test('adds area/iteration paths only when provided', () => {
    const without = buildWorkItemPatch(candidate(), OPTS);
    expect(field(without, 'System.AreaPath')).toBeUndefined();
    const withPaths = buildWorkItemPatch(candidate(), { ...OPTS, areaPath: 'Proj\\Area', iterationPath: 'Proj\\Sprint 1' });
    expect(field(withPaths, 'System.AreaPath')).toBe('Proj\\Area');
    expect(field(withPaths, 'System.IterationPath')).toBe('Proj\\Sprint 1');
  });
});

test.describe('buildWorkItemPatch — description content and escaping', () => {
  test('HTML-escapes untrusted candidate text', () => {
    const ops = buildWorkItemPatch(
      candidate({ resourceName: '<img src=x onerror=alert(1)>', description: 'a & b < c' }),
      OPTS,
    );
    const desc = String(field(ops, 'System.Description'));
    expect(desc).not.toContain('<img src=x');
    expect(desc).toContain('&lt;img src=x');
    expect(desc).toContain('a &amp; b &lt; c');
  });

  test('includes rule, field, resource, controls, and timestamp', () => {
    const desc = String(field(buildWorkItemPatch(candidate(), OPTS), 'System.Description'));
    expect(desc).toContain('STG-TLS-001');
    expect(desc).toContain('minTlsVersion');
    expect(desc).toContain('stgexample001');
    expect(desc).toContain('HITRUST:10.a');
    expect(desc).toContain('2026-09-09T00:00:00.000Z');
  });

  test('carries the deterministic review banner with and without AI', () => {
    const withoutAi = String(field(buildWorkItemPatch(candidate(), OPTS), 'System.Description'));
    expect(withoutAi).toContain(REVIEW_BANNER);
    // The banner is deterministic and must not be conflated with the AI disclaimer.
    expect(withoutAi).not.toContain('AI-generated draft');

    const withAi = String(
      field(
        buildWorkItemPatch(
          candidate({
            ai: {
              explanation: 'x',
              impact: 'y',
              remediationSteps: ['z'],
              validationSteps: ['w'],
              assumptions: [],
              disclaimer: 'AI-generated draft. Verify accuracy and applicability before acting.',
            },
          }),
          OPTS,
        ),
        'System.Description',
      ),
    );
    expect(withAi).toContain(REVIEW_BANNER);
    expect(withAi).toContain('AI-generated draft');
  });

  test('adds the AI section with disclaimer only when a draft is present', () => {
    const withoutAi = String(field(buildWorkItemPatch(candidate(), OPTS), 'System.Description'));
    expect(withoutAi).not.toContain('AI-drafted guidance');

    const withAi = String(
      field(
        buildWorkItemPatch(
          candidate({
            ai: {
              explanation: 'TLS 1.0 is weak.',
              impact: 'Downgrade risk.',
              remediationSteps: ['Set min TLS to 1.2.'],
              validationSteps: ['Re-run STG-TLS-001.'],
              assumptions: [],
              disclaimer: 'AI-generated draft. Verify accuracy and applicability before acting.',
              deployment: 'gpt-5-mini',
              generatedAt: '2026-09-09T00:00:00.000Z',
            },
          }),
          OPTS,
        ),
        'System.Description',
      ),
    );
    expect(withAi).toContain('AI-drafted guidance');
    expect(withAi).toContain('AI-generated draft. Verify accuracy');
    expect(withAi).toContain('Set min TLS to 1.2.');
  });
});

test.describe('buildAttachmentRelationOp', () => {
  test('builds an AttachedFile relation op referencing the attachment url and name', () => {
    const op = buildAttachmentRelationOp('https://dev.azure.com/o/_apis/wit/attachments/abc', 'finding.png');
    expect(op.op).toBe('add');
    expect(op.path).toBe('/relations/-');
    const value = op.value as { rel: string; url: string; attributes?: Record<string, string> };
    expect(value.rel).toBe('AttachedFile');
    expect(value.url).toBe('https://dev.azure.com/o/_apis/wit/attachments/abc');
    expect(value.attributes?.name).toBe('finding.png');
  });
});
