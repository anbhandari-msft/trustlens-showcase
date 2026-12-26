import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildAutomationRunSummary,
  writeAutomationRunSummary,
  type AutomationRunSummaryInput,
} from '../src/orchestrator/AutomationRunSummary.js';
import { parseTrigger } from '../src/config/envValue.js';

/**
 * Offline tests for the automation run summary — the ambient path's aggregate,
 * non-sensitive outcome record. No Azure, portal state, or network.
 */

function input(overrides: Partial<AutomationRunSummaryInput> = {}): AutomationRunSummaryInput {
  return {
    generatedAt: '2026-01-01T00:00:00.000Z',
    trigger: 'schedule',
    resourcesDiscovered: 3,
    checksEvaluated: 18,
    checksFailing: 5,
    evidence: { mode: 'none', findingsTargeted: 0, degraded: false, masked: false },
    aiEnrichment: { enabled: false, degraded: false },
    remediation: { enabled: true, candidates: 5, degraded: false },
    azureDevOps: {
      enabled: false,
      dryRun: false,
      created: 0,
      skipped: 0,
      failed: 0,
      degraded: false,
    },
    ...overrides,
  };
}

test('trigger parsing accepts the known values and rejects others', () => {
  expect(parseTrigger('manual')).toBe('manual');
  expect(parseTrigger('schedule')).toBe('schedule');
  expect(parseTrigger('workflow_dispatch')).toBe('workflow_dispatch');
  expect(() => parseTrigger('cron')).toThrow(/Invalid TRUSTLENS_TRIGGER/);
  expect(() => parseTrigger('')).toThrow(/Invalid TRUSTLENS_TRIGGER/);
});

test('reviewRequired is true when any check fails, false for a clean run', () => {
  expect(buildAutomationRunSummary(input({ checksFailing: 5 })).reviewRequired).toBe(true);
  expect(buildAutomationRunSummary(input({ checksFailing: 0 })).reviewRequired).toBe(false);
});

test('carries counts and provenance verbatim, with a stable schema version', () => {
  const s = buildAutomationRunSummary(input());
  expect(s.schemaVersion).toBe(1);
  expect(s.generatedAt).toBe('2026-01-01T00:00:00.000Z');
  expect(s.trigger).toBe('schedule');
  expect(s.resourcesDiscovered).toBe(3);
  expect(s.checksEvaluated).toBe(18);
  expect(s.checksFailing).toBe(5);
});

test('reflects ADO disabled, dry-run, and live-created outcomes', () => {
  const disabled = buildAutomationRunSummary(input()).azureDevOps;
  expect(disabled.enabled).toBe(false);

  const dryRun = buildAutomationRunSummary(
    input({ azureDevOps: { enabled: true, dryRun: true, created: 0, skipped: 0, failed: 0, degraded: false } }),
  ).azureDevOps;
  expect(dryRun).toMatchObject({ enabled: true, dryRun: true });

  const live = buildAutomationRunSummary(
    input({ azureDevOps: { enabled: true, dryRun: false, created: 4, skipped: 1, failed: 0, degraded: false } }),
  ).azureDevOps;
  expect(live).toMatchObject({ created: 4, skipped: 1, failed: 0 });
});

test('records degraded optional stages explicitly', () => {  const s = buildAutomationRunSummary(
    input({
      evidence: { mode: 'failures', findingsTargeted: 5, degraded: true, masked: true },
      aiEnrichment: { enabled: true, degraded: true },
      remediation: { enabled: true, candidates: 5, degraded: true },
      azureDevOps: { enabled: true, dryRun: false, created: 0, skipped: 0, failed: 5, degraded: true },
    }),
  );
  expect(s.evidence.degraded).toBe(true);
  expect(s.aiEnrichment.degraded).toBe(true);
  expect(s.remediation.degraded).toBe(true);
  expect(s.azureDevOps.degraded).toBe(true);
});

test('records evidence.masked passthrough for masked and unmasked runs', () => {
  const masked = buildAutomationRunSummary(
    input({ evidence: { mode: 'failures', findingsTargeted: 5, degraded: false, masked: true } }),
  );
  expect(masked.evidence.masked).toBe(true);

  const unmasked = buildAutomationRunSummary(
    input({ evidence: { mode: 'failures', findingsTargeted: 5, degraded: false, masked: false } }),
  );
  expect(unmasked.evidence.masked).toBe(false);
});

test('the builder does not mutate nested input objects', () => {
  const evidence = { mode: 'none' as const, findingsTargeted: 0, degraded: false, masked: false };
  const s = buildAutomationRunSummary(input({ evidence }));
  s.evidence.degraded = true;
  expect(evidence.degraded).toBe(false);
});

test('serialized summary contains only aggregate fields, no sensitive data', async () => {
  const s = buildAutomationRunSummary(
    input({
      azureDevOps: { enabled: true, dryRun: false, created: 4, skipped: 1, failed: 0, degraded: false },
    }),
  );
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trustlens-summary-'));
  const file = path.join(dir, 'automation-summary.json');
  try {
    writeAutomationRunSummary(s, file);
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    expect(parsed).toEqual(s);
    // No candidate payloads, resource IDs, evidence paths, or AI content.
    expect(raw).not.toMatch(/subscriptions\//i);
    expect(raw).not.toMatch(/resourceId/i);
    expect(raw).not.toMatch(/patch/i);
    expect(raw).not.toMatch(/evidencePath/i);
    expect(raw).not.toMatch(/explanation/i);
    expect(Object.keys(parsed).sort()).toEqual(
      [
        'aiEnrichment',
        'azureDevOps',
        'checksEvaluated',
        'checksFailing',
        'evidence',
        'generatedAt',
        'remediation',
        'resourcesDiscovered',
        'reviewRequired',
        'schemaVersion',
        'trigger',
      ].sort(),
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
