import { createHash } from 'node:crypto';
import { Finding } from '../model/Finding.js';
import { MaskOptions, maskString, scrub } from '../util/mask.js';
import {
  RemediationCandidate,
  RemediationCandidateAi,
  RemediationExport,
} from './RemediationCandidate.js';

/** Constant default priority. Rules carry no severity today; the ADO adapter
 * (#6) can map this. Kept a constant to stay deterministic and proportional. */
const DEFAULT_PRIORITY = 'Medium';

export interface BuildRemediationOptions {
  /** Path of the compliance report this export is derived from. */
  sourceReportPath: string;
  /** Mask identifier fields (mirrors the report's MASK_SENSITIVE behavior). */
  mask: boolean;
  /** Reveal window for masking; ignored when `mask` is false. */
  maskOpts?: MaskOptions;
}

/**
 * Builds the deterministic remediation export from findings. Only FAILED
 * findings become candidates; passing findings are excluded. Identifier fields
 * are masked when `mask` is true, exactly as the report is, so the export never
 * leaks raw identifiers. The candidateId is a one-way digest of the RAW
 * resourceId + ruleId, so it stays stable and unique across runs regardless of
 * masking.
 */
export function buildRemediationExport(
  findings: Finding[],
  options: BuildRemediationOptions,
): RemediationExport {
  const candidates = findings
    .filter((f) => f.status === 'fail')
    .map((f) => buildCandidate(f, options));

  return {
    generatedAt: new Date().toISOString(),
    sourceReportPath: options.sourceReportPath,
    masked: options.mask,
    candidates,
  };
}

function buildCandidate(f: Finding, options: BuildRemediationOptions): RemediationCandidate {
  const { mask, maskOpts = {} } = options;

  // Stable, non-reversible identity from the RAW ids (never the masked ones).
  const candidateId = createHash('sha256')
    .update(`${f.resourceId}::${f.ruleId}`)
    .digest('hex');

  const resourceGroup = parseResourceGroup(f.resourceId);

  // Mask identifier/sensitive fields with the SAME helpers redactReport uses, so
  // the export and the report agree. When mask is false, emit raw values.
  const resourceId = mask ? scrub(f.resourceId, maskOpts) : f.resourceId;
  const resourceName = mask ? scrub(f.resourceName, maskOpts) : f.resourceName;
  const subscriptionId = mask ? maskString(f.subscriptionId, maskOpts) : f.subscriptionId;
  const rg = resourceGroup && mask ? scrub(resourceGroup, maskOpts) : resourceGroup;
  const expected = maskValue(f.expected, f.sensitive, mask, maskOpts);
  const actual = maskValue(f.actual, f.sensitive, mask, maskOpts);

  const controlMappings = f.controlMappings ?? [];
  const controlList = controlMappings.map((c) => `${c.framework}:${c.controlId}`);

  const title = `[${f.ruleId}] ${f.ruleDescription} — ${resourceName}`;
  const description = buildDescription(f, resourceName, expected, actual, controlList);
  const acceptanceCriteria =
    `Re-run TrustLens and confirm ${f.ruleId} passes: field '${f.field}' should equal ${expected}.`;

  const shortType = shortResourceType(f.resourceType);
  const tags = [
    'trustlens',
    // Every TrustLens work item is machine-generated from a deterministic check
    // and must be human-verified before any remediation action is taken.
    'AutomatedFinding',
    'ReviewRequired',
    f.ruleId,
    resourceName,
    ...(shortType ? [`type:${shortType}`] : []),
    ...(f.resourceType ? [f.resourceType] : []),
    `severity:${DEFAULT_PRIORITY}`,
    ...controlList,
  ];

  const candidate: RemediationCandidate = {
    candidateId,
    ruleId: f.ruleId,
    ruleDescription: f.ruleDescription,
    field: f.field,
    expected,
    actual,
    resourceId,
    resourceName,
    resourceType: f.resourceType,
    resourceGroup: rg,
    subscriptionId,
    controlMappings,
    evidencePath: f.evidencePath,
    evidenceError: f.evidenceError,
    title,
    description,
    priority: DEFAULT_PRIORITY,
    tags,
    acceptanceCriteria,
  };

  const ai = buildAi(f, mask, maskOpts);
  if (ai) candidate.ai = ai;

  return candidate;
}

/**
 * Copies the AI draft into the candidate ONLY when a schema-valid draft was
 * generated. AI free-text is scrubbed on emit (as redactReport does) in case a
 * model echoed a GUID/email despite masked inputs.
 */
function buildAi(f: Finding, mask: boolean, maskOpts: MaskOptions): RemediationCandidateAi | undefined {
  const e = f.aiEnrichment;
  if (!e || e.status !== 'generated' || !e.draft) return undefined;
  const s = (t: string): string => (mask ? scrub(t, maskOpts) : t);
  return {
    explanation: s(e.draft.explanation),
    impact: s(e.draft.impact),
    remediationSteps: e.draft.remediationSteps.map(s),
    validationSteps: e.draft.validationSteps.map(s),
    assumptions: e.draft.assumptions.map(s),
    disclaimer: e.disclaimer ?? '',
    deployment: e.provenance?.deployment,
    generatedAt: e.provenance?.generatedAt,
  };
}

function buildDescription(
  f: Finding,
  resourceName: string,
  expected: string,
  actual: string,
  controlList: string[],
): string {
  const on = f.resourceType ? `${f.resourceType} '${resourceName}'` : `'${resourceName}'`;
  const controls = controlList.length ? ` Mapped controls: ${controlList.join(', ')}.` : '';
  return (
    `${f.ruleDescription}. Field '${f.field}' expected ${expected} but found ${actual} on ${on}.` +
    controls
  );
}

/** Masks a value the way redactReport does: sensitive → maskString, then scrub
 * any embedded GUID/email in string values. */
function maskValue(value: unknown, sensitive: boolean | undefined, mask: boolean, maskOpts: MaskOptions): string {
  let v = String(value ?? '');
  if (!mask) return v;
  if (sensitive) v = maskString(v, maskOpts);
  return scrub(v, maskOpts);
}

/** Extracts the resource group segment from an ARM resource id, if present. */
function parseResourceGroup(resourceId: string): string | undefined {
  const m = /\/resourceGroups\/([^/]+)/i.exec(resourceId);
  return m?.[1];
}

/**
 * Derives a short, human-friendly resource-type label (e.g. `KeyVault`) for a
 * work-item tag. Known ARM types map to a curated label; unknown types fall
 * back to the capitalized last path segment. The full ARM type is still emitted
 * as a separate tag for exact filtering.
 */
function shortResourceType(resourceType?: string): string | undefined {
  if (!resourceType) return undefined;
  const known: Record<string, string> = {
    'microsoft.storage/storageaccounts': 'StorageAccount',
    'microsoft.keyvault/vaults': 'KeyVault',
    'microsoft.network/networksecuritygroups': 'NetworkSecurityGroup',
    'microsoft.network/azurefirewalls': 'Firewall',
  };
  const key = resourceType.toLowerCase();
  if (known[key]) return known[key];
  const seg = key.split('/').pop() ?? key;
  return seg.charAt(0).toUpperCase() + seg.slice(1);
}
