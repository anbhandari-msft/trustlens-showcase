import { RemediationCandidate } from '../remediation/RemediationCandidate.js';

/**
 * Converts a deterministic remediation candidate into an Azure DevOps work-item
 * JSON Patch document. Pure and I/O-free: it introduces no verdict authority and
 * touches no network or credentials, so it is fully offline-testable.
 *
 * All candidate text (resource names, tags, AI free-text) is untrusted and is
 * HTML-escaped into the Description field and carried as JSON Patch *values*
 * (data, never markup or instructions). See
 * docs/08-reporting.md (Azure DevOps publishing).
 */

/** A relation value for a JSON Patch `/relations/-` op (e.g. an attachment). */
export interface WorkItemRelationValue {
  rel: string;
  url: string;
  attributes?: Record<string, string>;
}

/** A single Azure DevOps JSON Patch operation (create uses only `add`). */
export interface JsonPatchOp {
  op: 'add';
  path: string;
  value: string | number | WorkItemRelationValue;
}

export interface WorkItemPatchOptions {
  /** Run timestamp recorded in the work-item body for audit. */
  generatedAt: string;
  /** Optional ADO area path (`System.AreaPath`). */
  areaPath?: string;
  /** Optional ADO iteration path (`System.IterationPath`). */
  iterationPath?: string;
}

/** Tag prefix that stores the stable candidate id for idempotency lookups. */
export const CANDIDATE_TAG_PREFIX = 'trustlens-candidate:';

/**
 * Deterministic human-review banner placed at the top of every work item.
 * Distinct from the AI disclaimer: this asserts that the item — even though the
 * verdict is deterministic — was created without human involvement and must be
 * verified before any remediation action. Trusted constant (no untrusted input).
 */
export const REVIEW_BANNER =
  'Review required: this work item was generated automatically by TrustLens from a ' +
  'deterministic compliance check. A human must verify the finding and remediation ' +
  'before acting. TrustLens never modifies Azure resources.';

/** Maps the candidate's string priority to the ADO 1..4 Priority scale. */
function mapPriority(priority: string): number {
  switch (priority.toLowerCase()) {
    case 'high':
      return 1;
    case 'low':
      return 3;
    case 'medium':
    default:
      return 2;
  }
}

/** Minimal HTML escape for the ADO Description field (rendered as HTML). */
function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function listHtml(items: string[] | undefined, ordered: boolean): string {
  if (!items || items.length === 0) return '';
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}>${items.map((s) => `<li>${esc(s)}</li>`).join('')}</${tag}>`;
}

/** Builds the HTML body for `System.Description`, deterministic + AI-optional. */
function buildDescriptionHtml(c: RemediationCandidate, options: WorkItemPatchOptions): string {
  const controls = c.controlMappings.map((m) => `${m.framework}:${m.controlId} ${m.title}`);
  const parts: string[] = [
    `<p><b>${esc(REVIEW_BANNER)}</b></p>`,
    `<p>${esc(c.description)}</p>`,
    '<h3>Finding</h3>',
    '<ul>',
    `<li><b>Rule:</b> ${esc(c.ruleId)} — ${esc(c.ruleDescription)}</li>`,
    `<li><b>Field:</b> ${esc(c.field)} (expected ${esc(c.expected)}, found ${esc(c.actual)})</li>`,
    `<li><b>Resource:</b> ${esc(c.resourceName)}${c.resourceType ? ` (${esc(c.resourceType)})` : ''}</li>`,
    `<li><b>Resource id:</b> ${esc(c.resourceId)}</li>`,
    `<li><b>Subscription:</b> ${esc(c.subscriptionId)}</li>`,
    controls.length ? `<li><b>Controls:</b> ${esc(controls.join(', '))}</li>` : '',
    `<li><b>Generated:</b> ${esc(options.generatedAt)}</li>`,
    '</ul>',
    '<h3>Acceptance criteria</h3>',
    `<p>${esc(c.acceptanceCriteria)}</p>`,
  ];

  if (c.evidencePath) {
    parts.push('<h3>Evidence</h3>', `<p>${esc(c.evidencePath)}</p>`);
  }

  if (c.ai) {
    parts.push(
      '<h3>AI-drafted guidance</h3>',
      `<p><i>${esc(c.ai.disclaimer)}</i></p>`,
      `<p><b>Explanation:</b> ${esc(c.ai.explanation)}</p>`,
      `<p><b>Impact:</b> ${esc(c.ai.impact)}</p>`,
      '<p><b>Remediation steps:</b></p>',
      listHtml(c.ai.remediationSteps, true),
      '<p><b>Validation steps:</b></p>',
      listHtml(c.ai.validationSteps, true),
      c.ai.assumptions.length ? '<p><b>Assumptions:</b></p>' : '',
      listHtml(c.ai.assumptions, false),
    );
  }

  return parts.filter(Boolean).join('\n');
}

/**
 * Builds the JSON Patch document for creating one work item from a candidate.
 * The `trustlens-candidate:<id>` tag is always present so re-runs can find and
 * skip an existing item (idempotency).
 */
export function buildWorkItemPatch(
  candidate: RemediationCandidate,
  options: WorkItemPatchOptions,
): JsonPatchOp[] {
  const tags = [`${CANDIDATE_TAG_PREFIX}${candidate.candidateId}`, ...candidate.tags];

  const ops: JsonPatchOp[] = [
    { op: 'add', path: '/fields/System.Title', value: candidate.title },
    { op: 'add', path: '/fields/System.Description', value: buildDescriptionHtml(candidate, options) },
    { op: 'add', path: '/fields/System.Tags', value: tags.join('; ') },
    { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: mapPriority(candidate.priority) },
  ];

  if (options.areaPath) ops.push({ op: 'add', path: '/fields/System.AreaPath', value: options.areaPath });
  if (options.iterationPath) {
    ops.push({ op: 'add', path: '/fields/System.IterationPath', value: options.iterationPath });
  }

  return ops;
}

/**
 * Builds the JSON Patch op that links an already-uploaded attachment to the
 * work item as an `AttachedFile` relation. The evidence bytes are uploaded
 * separately (live only) by the publish stage; this op only references the
 * returned attachment URL, carrying the file name as a display attribute.
 */
export function buildAttachmentRelationOp(attachmentUrl: string, fileName: string): JsonPatchOp {
  return {
    op: 'add',
    path: '/relations/-',
    value: { rel: 'AttachedFile', url: attachmentUrl, attributes: { name: fileName } },
  };
}
