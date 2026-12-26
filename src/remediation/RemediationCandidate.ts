import { ControlMapping } from '../rules/ruleTypes.js';

/**
 * The deterministic remediation-candidate model. It is derived entirely from a
 * failed Finding plus its (optional) AI enrichment; it introduces NO new
 * verdict authority. The same model is the single source both the file export
 * (JSON/CSV) and the future Azure DevOps adapter (#6) consume — publishing is an
 * adapter over this model, never a separate formatting path.
 *
 * See docs/08-reporting.md (Remediation export).
 */

/**
 * The advisory AI section, present only when the finding's enrichment
 * `status === 'generated'`. It is a draft: it can never change the verdict, and
 * always carries the mandatory human-verification disclaimer.
 */
export interface RemediationCandidateAi {
  explanation: string;
  impact: string;
  remediationSteps: string[];
  validationSteps: string[];
  assumptions: string[];
  /** Mandatory human-verification disclaimer copied from the enrichment. */
  disclaimer: string;
  /** Azure OpenAI deployment name that produced the draft, when known. */
  deployment?: string;
  /** ISO-8601 timestamp the draft was generated, when known. */
  generatedAt?: string;
}

/**
 * One ADO-ready remediation candidate for a single failed finding. All
 * identifier fields are emitted masked whenever the run masks its reports, so a
 * candidate is safe to attach to a work item.
 */
export interface RemediationCandidate {
  /**
   * Stable, non-reversible identity (sha256 of the raw resourceId + ruleId).
   * Re-running export for the same finding yields the same id, giving the ADO
   * adapter a deterministic idempotency key.
   */
  candidateId: string;
  ruleId: string;
  ruleDescription: string;
  field: string;
  expected: string;
  actual: string;
  resourceId: string;
  resourceName: string;
  resourceType?: string;
  resourceGroup?: string;
  subscriptionId: string;
  /** Selected compliance controls the rule maps to (deterministic metadata). */
  controlMappings: ControlMapping[];
  evidencePath?: string;
  evidenceError?: string;
  /** Deterministic suggested work-item title. */
  title: string;
  /** Deterministic finding description for the work-item body. */
  description: string;
  /** Deterministic priority mapping (constant default in the MVP). */
  priority: string;
  /** Deterministic labels: trustlens, ruleId, resourceType, framework:controlId. */
  tags: string[];
  /** Deterministic acceptance criteria (AI-independent). */
  acceptanceCriteria: string;
  /** Present only when the finding had a generated AI draft. */
  ai?: RemediationCandidateAi;
}

/**
 * The canonical export envelope written to remediation.json. `candidates` holds
 * only failed findings; passing findings are excluded.
 */
export interface RemediationExport {
  generatedAt: string;
  /** Path of the compliance report this export was derived from. */
  sourceReportPath: string;
  /** True when identifier fields in the candidates were masked. */
  masked: boolean;
  candidates: RemediationCandidate[];
}
