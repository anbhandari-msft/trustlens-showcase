import { AiDraft } from './aiTypes.js';

/** Keys the model is allowed to return. Anything else is rejected. */
const ALLOWED_KEYS = new Set([
  'explanation',
  'impact',
  'remediationSteps',
  'validationSteps',
  'assumptions',
]);

/**
 * Keys that would imply the model is trying to assert a verdict or override
 * deterministic data. Their mere presence rejects the whole response, so a
 * prompt-injected payload can never smuggle a status/expected/actual through.
 */
const FORBIDDEN_KEYS = new Set(['status', 'expected', 'actual', 'verdict', 'pass', 'fail']);

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/**
 * Strictly validates a parsed model response against the AiDraft contract.
 * Returns a typed draft on success, or `null` on ANY violation (missing key,
 * wrong type, extra key, or a forbidden verdict-like key). Never throws and
 * never coerces — invalid output must be rejected, not repaired, so no
 * success-shaped fallback is fabricated.
 */
export function validateAiDraft(parsed: unknown): AiDraft | null {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  const obj = parsed as Record<string, unknown>;
  const keys = Object.keys(obj);

  // Reject any verdict-like or otherwise unexpected key.
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k)) return null;
    if (!ALLOWED_KEYS.has(k)) return null;
  }

  if (!isNonEmptyString(obj.explanation)) return null;
  if (!isNonEmptyString(obj.impact)) return null;
  if (!isStringArray(obj.remediationSteps)) return null;
  if (!isStringArray(obj.validationSteps)) return null;
  if (!isStringArray(obj.assumptions)) return null;

  return {
    explanation: obj.explanation,
    impact: obj.impact,
    remediationSteps: obj.remediationSteps,
    validationSteps: obj.validationSteps,
    assumptions: obj.assumptions,
  };
}
