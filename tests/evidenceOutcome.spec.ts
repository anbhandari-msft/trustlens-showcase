import { test, expect } from '@playwright/test';
import { evidenceDegradedFrom } from '../src/orchestrator/evidenceOutcome.js';

/**
 * Offline tests for the evidence-degradation derivation. No portal, no browser.
 * `evidence.degraded` in the automation summary must be true whenever any
 * attempted finding failed to capture (missing/expired session or per-finding
 * failure), so an unattended run that captured nothing is not reported clean.
 */

test('is false when no finding recorded an evidence error', () => {
  expect(evidenceDegradedFrom([{}, {}, {}])).toBe(false);
});

test('is true when any finding recorded an evidence error', () => {
  expect(evidenceDegradedFrom([{}, { evidenceError: 'expired session' }, {}])).toBe(true);
});

test('is true when every finding failed', () => {
  expect(
    evidenceDegradedFrom([{ evidenceError: 'login redirect' }, { evidenceError: 'login redirect' }]),
  ).toBe(true);
});

test('is false for an empty set (nothing attempted)', () => {
  expect(evidenceDegradedFrom([])).toBe(false);
});
