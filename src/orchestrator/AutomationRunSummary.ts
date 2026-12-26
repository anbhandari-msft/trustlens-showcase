import fs from 'node:fs';
import type { EvidenceMode, TrustLensTrigger } from '../config/env.js';

/**
 * Aggregate, non-sensitive summary of one compliance run. It exists to give the
 * ambient (unattended) path a machine-readable outcome and a visible human-review
 * signal without touching the authoritative reports.
 *
 * By construction it holds COUNTS ONLY — never resource IDs, evidence paths,
 * work-item payloads, AI text, or any masked/unmasked identifier. Deterministic
 * rules still decide pass/fail; this file only reports how the run went.
 */
export interface AutomationRunSummary {
  schemaVersion: 1;
  generatedAt: string;
  /** How the run was triggered. Provenance only. */
  trigger: TrustLensTrigger;
  resourcesDiscovered: number;
  checksEvaluated: number;
  checksFailing: number;
  evidence: {
    mode: EvidenceMode;
    /** Number of findings evidence was requested for (0 when mode=none). */
    findingsTargeted: number;
    /** True when a session was missing or capture could not complete. */
    degraded: boolean;
    /** True when captured screenshots were masked (MASK_SENSITIVE && MASK_IN_EVIDENCE). */
    masked: boolean;
  };
  aiEnrichment: {
    enabled: boolean;
    degraded: boolean;
  };
  remediation: {
    enabled: boolean;
    candidates: number;
    degraded: boolean;
  };
  azureDevOps: {
    enabled: boolean;
    dryRun: boolean;
    created: number;
    skipped: number;
    failed: number;
    degraded: boolean;
  };
  /** True when a human must review this run (any failing check). */
  reviewRequired: boolean;
}

/** Inputs to {@link buildAutomationRunSummary}. Plain counts — no models. */
export interface AutomationRunSummaryInput {
  generatedAt: string;
  trigger: TrustLensTrigger;
  resourcesDiscovered: number;
  checksEvaluated: number;
  checksFailing: number;
  evidence: { mode: EvidenceMode; findingsTargeted: number; degraded: boolean; masked: boolean };
  aiEnrichment: { enabled: boolean; degraded: boolean };
  remediation: { enabled: boolean; candidates: number; degraded: boolean };
  azureDevOps: {
    enabled: boolean;
    dryRun: boolean;
    created: number;
    skipped: number;
    failed: number;
    degraded: boolean;
  };
}

/**
 * Pure builder — deterministic, no I/O. `reviewRequired` is derived from the
 * deterministic verdicts alone (any failing check), so the ambient path always
 * surfaces a human-review signal for a non-clean run.
 */
export function buildAutomationRunSummary(
  input: AutomationRunSummaryInput,
): AutomationRunSummary {
  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    trigger: input.trigger,
    resourcesDiscovered: input.resourcesDiscovered,
    checksEvaluated: input.checksEvaluated,
    checksFailing: input.checksFailing,
    evidence: { ...input.evidence },
    aiEnrichment: { ...input.aiEnrichment },
    remediation: { ...input.remediation },
    azureDevOps: { ...input.azureDevOps },
    reviewRequired: input.checksFailing > 0,
  };
}

/** Serializes the summary to disk. Caller wraps this failure-safely. */
export function writeAutomationRunSummary(
  summary: AutomationRunSummary,
  filePath: string,
): void {
  fs.writeFileSync(filePath, JSON.stringify(summary, null, 2), 'utf8');
}
