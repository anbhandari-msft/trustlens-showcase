import 'dotenv/config';
import { parseTrigger, sanitizeEnvValue } from './envValue.js';

export { parseTrigger, type TrustLensTrigger } from './envValue.js';

function required(name: string): string {
  const v = sanitizeEnvValue(process.env[name]);
  if (v === undefined) {
    throw new Error(`Missing required env var: ${name}. See .env.example.`);
  }
  return v;
}

function optional(name: string, fallback: string): string {
  return sanitizeEnvValue(process.env[name]) ?? fallback;
}

function optionalBool(name: string, fallback: boolean): boolean {
  const v = sanitizeEnvValue(process.env[name]);
  if (v === undefined) return fallback;
  return /^(1|true|yes|on)$/i.test(v);
}

export type EvidenceMode = 'failures' | 'all' | 'none';

function parseEvidenceMode(value: string): EvidenceMode {
  if (value === 'failures' || value === 'all' || value === 'none') return value;
  throw new Error(`Invalid EVIDENCE_MODE: ${value}. Use failures | all | none.`);
}

/**
 * Typed, validated view over process.env. Fails fast with a clear message
 * when required configuration is missing (see docs/13-runbook.md).
 */
export const env = {
  tenantId: required('AZURE_TENANT_ID'),
  subscriptionIds: required('AZURE_SUBSCRIPTION_IDS')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  resourceGroups: optional('AZURE_RESOURCE_GROUPS', '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  resourceNames: optional('AZURE_RESOURCE_NAMES', '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  resourceId: optional('AZURE_RESOURCE_ID', ''),
  portalStorageState: optional('PORTAL_STORAGE_STATE', './.auth/state.json'),
  signedInUrlIncludes: optional('SIGNED_IN_URL_INCLUDES', 'portal.azure.com'),
  portalLoginTimeoutMs: Number(optional('PORTAL_LOGIN_TIMEOUT_MS', '180000')),
  // Provenance of this run (manual | schedule | workflow_dispatch). Recorded in
  // the automation summary; never affects verdicts or which stages run.
  trigger: parseTrigger(optional('TRUSTLENS_TRIGGER', 'manual')),
  evidenceMode: parseEvidenceMode(optional('EVIDENCE_MODE', 'failures')),
  evidenceConcurrency: Number(optional('EVIDENCE_CONCURRENCY', '2')),
  maskSensitive: optionalBool('MASK_SENSITIVE', true),
  maskInEvidence: optionalBool('MASK_IN_EVIDENCE', true),
  maskRevealStart: Number(optional('MASK_REVEAL_START', '8')),
  maskRevealEnd: Number(optional('MASK_REVEAL_END', '4')),
  // Deterministic remediation export (on by default). Emits ADO-ready
  // remediation.json/csv from failed findings after the reports. A failure in
  // this stage never aborts the run or alters the authoritative reports.
  remediationExport: optionalBool('REMEDIATION_EXPORT', true),
  // Azure DevOps publishing (optional, OFF by default; dry-run by default when
  // enabled). Turns remediation candidates into work items. The WRITE path uses
  // separate, runtime-only credentials (PAT or DefaultAzureCredential) — it is
  // independent of the Reader Azure access used for discovery/evidence. Like the
  // other optional stages, a failure here never aborts the deterministic run.
  adoPublish: optionalBool('ADO_PUBLISH', false),
  adoDryRun: optionalBool('ADO_DRY_RUN', true),
  adoOrgUrl: optional('AZURE_DEVOPS_ORG_URL', ''),
  adoProject: optional('AZURE_DEVOPS_PROJECT', ''),
  adoWorkItemType: optional('AZURE_DEVOPS_WORK_ITEM_TYPE', 'Issue'),
  adoPat: optional('AZURE_DEVOPS_PAT', ''),
  adoApiVersion: optional('AZURE_DEVOPS_API_VERSION', '7.1'),
  adoAreaPath: optional('AZURE_DEVOPS_AREA_PATH', ''),
  adoIterationPath: optional('AZURE_DEVOPS_ITERATION_PATH', ''),
  adoForce: optionalBool('ADO_FORCE', false),
  adoAttachEvidence: optionalBool('ADO_ATTACH_EVIDENCE', true),
  adoTimeoutMs: Number(optional('ADO_TIMEOUT_MS', '30000')),
  adoConcurrency: Number(optional('ADO_CONCURRENCY', '2')),
  // AI enrichment (optional, off by default). When disabled, none of the
  // Azure OpenAI settings are required and reports are unchanged. When enabled
  // but misconfigured, enrichment degrades to `unavailable` per finding — it
  // never aborts the deterministic run.
  aiEnrichment: optionalBool('AI_ENRICHMENT', false),
  aiEndpoint: optional('AZURE_OPENAI_ENDPOINT', ''),
  aiDeployment: optional('AZURE_OPENAI_DEPLOYMENT', ''),
  aiApiKey: optional('AZURE_OPENAI_API_KEY', ''),
  aiApiVersion: optional('AZURE_OPENAI_API_VERSION', '2025-04-01-preview'),
  aiReasoningEffort: optional('AI_REASONING_EFFORT', 'low'),
  aiTimeoutMs: Number(optional('AI_TIMEOUT_MS', '60000')),
  aiConcurrency: Number(optional('AI_CONCURRENCY', '2')),
} as const;
