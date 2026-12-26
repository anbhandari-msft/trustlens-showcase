import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { writeHtmlReport } from '../src/reporting/htmlReporter.js';
import type { ComplianceReport } from '../src/reporting/ReportModel.js';
import type { Finding } from '../src/model/Finding.js';

function baseFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    resourceId: '/subscriptions/synth/resourceGroups/rg/providers/microsoft.storage/storageAccounts/synthacct',
    resourceName: 'synthacct',
    resourceType: 'microsoft.storage/storageAccounts',
    subscriptionId: '00000000-0000-0000-0000-000000000000',
    ruleId: 'STG-TLS-001',
    ruleDescription: 'Minimum TLS version must be 1.2',
    field: 'minTlsVersion',
    expected: 'TLS1_2',
    actual: 'TLS1_2',
    status: 'pass',
    ...overrides,
  };
}

function report(findings: Finding[]): ComplianceReport {
  return {
    generatedAt: '2026-01-01T00:00:00.000Z',
    subscriptionIds: ['00000000-0000-0000-0000-000000000000'],
    summary: { total: findings.length, passed: findings.length, failed: 0, compliancePercent: 100 },
    findings,
  };
}

async function renderToString(rep: ComplianceReport): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustlens-html-'));
  const out = path.join(dir, 'report.html');
  try {
    await writeHtmlReport(rep, out);
    return await fs.readFile(out, 'utf8');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test.describe('writeHtmlReport — control mappings column', () => {
  test('renders a Controls column header', async () => {
    const html = await renderToString(report([baseFinding()]));
    expect(html).toContain('<th>Controls</th>');
  });

  test('renders framework, control id and title for a mapped finding', async () => {
    const html = await renderToString(
      report([
        baseFinding({
          controlMappings: [
            {
              framework: 'HITRUST',
              controlId: 'SYNTHETIC-01',
              title: 'Synthetic transport protection',
              rationale: 'Synthetic rationale.',
            },
          ],
        }),
      ]),
    );
    expect(html).toContain('HITRUST');
    expect(html).toContain('SYNTHETIC-01');
    expect(html).toContain('Synthetic transport protection');
  });

  test('escapes control mapping values to prevent HTML injection', async () => {
    const html = await renderToString(
      report([
        baseFinding({
          controlMappings: [
            {
              framework: 'HITRUST',
              controlId: 'X<script>',
              title: 'a & b <b>',
              rationale: '"quoted"',
            },
          ],
        }),
      ]),
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('X&lt;script&gt;');
    expect(html).toContain('a &amp; b &lt;b&gt;');
  });

  test('renders a dash when a finding has no control mappings', async () => {
    const html = await renderToString(report([baseFinding()]));
    const controlsHeaderIndex = html.indexOf('<th>Controls</th>');
    expect(controlsHeaderIndex).toBeGreaterThan(-1);
    // The single unmapped finding must contribute an em dash in its controls cell.
    expect(html).toContain('<span class="muted">—</span>');
  });
});

test.describe('writeHtmlReport — AI draft column', () => {
  test('renders an AI Draft column header', async () => {
    const html = await renderToString(report([baseFinding()]));
    expect(html).toContain('<th>AI Draft</th>');
  });

  test('renders explanation, remediation and the verification disclaimer for a generated draft', async () => {
    const html = await renderToString(
      report([
        baseFinding({
          status: 'fail',
          aiEnrichment: {
            status: 'generated',
            disclaimer: 'AI-generated draft. Verify accuracy and applicability before acting.',
            provenance: { deployment: 'gpt-5-mini', generatedAt: '2026-01-01T00:00:00.000Z' },
            draft: {
              explanation: 'Public network access is enabled.',
              impact: 'Publicly reachable secrets.',
              remediationSteps: ['Disable public network access.'],
              validationSteps: ['Re-run TrustLens.'],
              assumptions: ['Private endpoints exist.'],
            },
          },
        }),
      ]),
    );
    expect(html).toContain('Verify accuracy and applicability before acting');
    expect(html).toContain('Public network access is enabled.');
    expect(html).toContain('Disable public network access.');
  });

  test('escapes AI draft content to prevent HTML injection', async () => {
    const html = await renderToString(
      report([
        baseFinding({
          status: 'fail',
          aiEnrichment: {
            status: 'generated',
            disclaimer: 'AI-generated draft. Verify accuracy and applicability before acting.',
            draft: {
              explanation: '<script>alert(1)</script>',
              impact: 'a & b',
              remediationSteps: ['<img src=x onerror=y>'],
              validationSteps: [],
              assumptions: [],
            },
          },
        }),
      ]),
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img src=x onerror=y&gt;');
  });

  test('renders "AI unavailable" for an unavailable enrichment', async () => {
    const html = await renderToString(
      report([baseFinding({ status: 'fail', aiEnrichment: { status: 'unavailable', error: 'timeout' } })]),
    );
    expect(html).toContain('AI unavailable');
  });

  test('renders a dash when enrichment is disabled or absent', async () => {
    const html = await renderToString(
      report([baseFinding({ aiEnrichment: { status: 'disabled' } })]),
    );
    expect(html).toContain('<th>AI Draft</th>');
    expect(html).toContain('<span class="muted">—</span>');
  });
});
