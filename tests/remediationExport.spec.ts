import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  csvCell,
  writeRemediationCsv,
  writeRemediationJson,
} from '../src/remediation/remediationExporter.js';
import { RemediationCandidate, RemediationExport } from '../src/remediation/RemediationCandidate.js';

/**
 * Offline tests for the remediation exporters. Verifies serialized shape, CSV
 * escaping, and CSV/formula-injection hardening. No Azure or portal state.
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
    resourceName: 'stgexample',
    resourceType: 'microsoft.storage/storageaccounts',
    resourceGroup: 'rg',
    subscriptionId: 's',
    controlMappings: [
      { framework: 'HITRUST', controlId: '10.a', title: 'Transmission protection', rationale: 'TLS.' },
    ],
    title: '[STG-TLS-001] Storage account enforces TLS 1.2 — stgexample',
    description: 'desc',
    priority: 'Medium',
    tags: ['trustlens', 'STG-TLS-001', 'HITRUST:10.a'],
    acceptanceCriteria: 'minTlsVersion is TLS1_2',
    ...overrides,
  };
}

test.describe('csvCell — escaping and injection hardening', () => {
  test('quotes and doubles embedded quotes, commas, and newlines', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  test('neutralizes formula-injection leads with a single quote', () => {
    expect(csvCell('=cmd()')).toBe("'=cmd()");
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@x')).toBe("'@x");
  });

  test('guards then quotes a value that is both a formula and contains a comma', () => {
    expect(csvCell('=a,b')).toBe('"\'=a,b"');
  });
});

test.describe('writeRemediationCsv', () => {
  test('writes a header row and one guarded/escaped data row per candidate', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustlens-csv-'));
    const out = path.join(dir, 'remediation.csv');
    try {
      await writeRemediationCsv(
        [candidate({ resourceName: '=danger,name', tags: ['trustlens', 'a', 'b'] })],
        out,
      );
      const text = await fs.readFile(out, 'utf8');
      const lines = text.trimEnd().split('\r\n');
      expect(lines[0]).toContain('candidateId');
      expect(lines[0]).toContain('acceptanceCriteria');
      expect(lines).toHaveLength(2);
      // Injection + comma both handled: leading quote inside a quoted field.
      expect(lines[1]).toContain('"\'=danger,name"');
      // Tags joined by pipe, not comma, so they stay in one cell.
      expect(lines[1]).toContain('trustlens|a|b');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('never embeds binary evidence — only the evidence path column', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustlens-csv-'));
    const out = path.join(dir, 'remediation.csv');
    try {
      await writeRemediationCsv([candidate({ evidencePath: 'output/reports/evidence/x.png' })], out);
      const text = await fs.readFile(out, 'utf8');
      expect(text).toContain('output/reports/evidence/x.png');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test.describe('writeRemediationJson', () => {
  test('serializes the canonical envelope and round-trips', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustlens-json-'));
    const out = path.join(dir, 'remediation.json');
    try {
      const data: RemediationExport = {
        generatedAt: '2026-09-09T00:00:00.000Z',
        sourceReportPath: 'output/reports/compliance.json',
        masked: true,
        candidates: [candidate()],
      };
      await writeRemediationJson(data, out);
      const parsed = JSON.parse(await fs.readFile(out, 'utf8')) as RemediationExport;
      expect(parsed.masked).toBe(true);
      expect(parsed.candidates).toHaveLength(1);
      expect(parsed.candidates[0].candidateId).toBe('a'.repeat(64));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
