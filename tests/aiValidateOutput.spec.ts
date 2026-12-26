import { test, expect } from '@playwright/test';
import { validateAiDraft } from '../src/ai/validateAiOutput.js';

/**
 * Unit tests for the strict AI output validator. Offline. Invalid output MUST be
 * rejected (null), never repaired, and a verdict-like key MUST reject the whole
 * response so AI can never smuggle a status/expected/actual.
 */
function validPayload(): Record<string, unknown> {
  return {
    explanation: 'Public network access is enabled, exposing the vault publicly.',
    impact: 'Secrets could be reachable from untrusted networks.',
    remediationSteps: ['Set public network access to Disabled.'],
    validationSteps: ['Re-run TrustLens and confirm KV-NET-001 passes.'],
    assumptions: ['Private endpoints are configured for legitimate callers.'],
  };
}

test.describe('validateAiDraft — accepts valid output', () => {
  test('returns a typed draft for a complete, correct payload', () => {
    const draft = validateAiDraft(validPayload());
    expect(draft).not.toBeNull();
    expect(draft?.explanation).toContain('Public network access');
    expect(draft?.remediationSteps).toHaveLength(1);
  });

  test('accepts empty step arrays', () => {
    const draft = validateAiDraft({ ...validPayload(), assumptions: [] });
    expect(draft?.assumptions).toEqual([]);
  });
});

test.describe('validateAiDraft — rejects invalid output', () => {
  test('rejects a non-object', () => {
    expect(validateAiDraft('nope')).toBeNull();
    expect(validateAiDraft(null)).toBeNull();
    expect(validateAiDraft(['a'])).toBeNull();
  });

  test('rejects a missing required field', () => {
    const p = validPayload();
    delete p.explanation;
    expect(validateAiDraft(p)).toBeNull();
  });

  test('rejects a wrong-typed field', () => {
    expect(validateAiDraft({ ...validPayload(), remediationSteps: 'do a thing' })).toBeNull();
    expect(validateAiDraft({ ...validPayload(), explanation: '   ' })).toBeNull();
  });

  test('rejects an unexpected extra key', () => {
    expect(validateAiDraft({ ...validPayload(), severity: 'high' })).toBeNull();
  });

  test('rejects any verdict-like key outright', () => {
    for (const key of ['status', 'expected', 'actual', 'verdict', 'pass', 'fail']) {
      expect(validateAiDraft({ ...validPayload(), [key]: 'pass' })).toBeNull();
    }
  });
});
