/**
 * AI enrichment is optional, post-validation metadata attached to a failed
 * Finding. It NEVER affects the deterministic verdict: `status`, `expected`,
 * and `actual` are owned by the RuleEngine/validateResource and are not present
 * in this model. AI may only explain a finding and draft remediation guidance.
 *
 * Every generated enrichment carries a mandatory human-verification disclaimer.
 * See docs/08-reporting.md (Optional AI enrichment).
 */

/** The mandatory disclaimer attached to every AI-generated draft. */
export const AI_DISCLAIMER =
  'AI-generated draft. Verify accuracy and applicability before acting.';

/**
 * Generation outcome for a finding's enrichment.
 * - `generated`  — a schema-valid draft is present.
 * - `disabled`   — AI enrichment was not enabled for this run.
 * - `unavailable`— AI was enabled but produced no usable, schema-valid output
 *                  (error, timeout, or rejected model response). No success is
 *                  fabricated; deterministic results are unaffected.
 */
export type AiStatus = 'generated' | 'disabled' | 'unavailable';

/**
 * Provenance for a generated draft. Contains no secrets — only the deployment
 * name and generation timestamp used to trace how the draft was produced.
 */
export interface AiProvenance {
  /** Azure OpenAI deployment (model) name used, e.g. "gpt-5-mini". */
  deployment: string;
  /** ISO-8601 timestamp when the draft was generated. */
  generatedAt: string;
}

/**
 * The structured, grounded draft returned by the model for a single failed
 * finding. All fields are advisory text; none can change the verdict.
 */
export interface AiDraft {
  /** Concise explanation of what the failed finding means. */
  explanation: string;
  /** Potential security/compliance impact of leaving it unremediated. */
  impact: string;
  /** Ordered remediation steps (draft guidance, not automation). */
  remediationSteps: string[];
  /** Ordered steps to validate the fix after applying remediation. */
  validationSteps: string[];
  /** Assumptions or uncertainties the reviewer must confirm. */
  assumptions: string[];
}

/**
 * The enrichment envelope attached to a Finding. Always carries a `status`;
 * `draft` and `provenance` are present only when `status === 'generated'`.
 */
export interface AiEnrichment {
  status: AiStatus;
  /** Present only when status is 'generated'. */
  draft?: AiDraft;
  /** Present only when status is 'generated'. */
  provenance?: AiProvenance;
  /** Mandatory disclaimer; always set on a generated draft. */
  disclaimer?: string;
  /** Human-readable reason when status is 'unavailable' (no secrets). */
  error?: string;
}
