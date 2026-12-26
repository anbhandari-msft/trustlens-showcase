import { ControlMapping } from '../rules/ruleTypes.js';
import { AiEnrichment } from '../ai/aiTypes.js';

export type FindingStatus = 'pass' | 'fail';

/**
 * The result of evaluating a single rule against a single resource.
 * Findings are the atomic unit of the JSON/HTML/PDF reports.
 */
export interface Finding {
  resourceId: string;
  resourceName: string;
  resourceType?: string;
  subscriptionId: string;
  ruleId: string;
  ruleDescription: string;
  field: string;
  expected: unknown;
  actual: unknown;
  status: FindingStatus;
  /** Whether expected/actual are sensitive (propagated from the rule) and must be masked. */
  sensitive?: boolean;
  /** Selected compliance controls this finding's rule maps to (deterministic metadata). */
  controlMappings?: ControlMapping[];
  evidencePath?: string;
  evidenceError?: string;
  /**
   * Optional AI-generated draft explanation/remediation, attached after
   * deterministic validation. Never affects status/expected/actual. Present
   * only when AI enrichment ran for this finding.
   */
  aiEnrichment?: AiEnrichment;
}
