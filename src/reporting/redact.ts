import { ComplianceReport } from './ReportModel.js';
import { MaskOptions, maskString, scrub } from '../util/mask.js';

/**
 * Returns a deep-cloned, masked copy of the report for rendering. The in-memory
 * report keeps real values; only what we emit is masked. Masks subscription IDs,
 * the GUID embedded in each resourceId, sensitive expected/actual, and scrubs any
 * stray GUID/email in string fields. See docs/07-evidence-annotation.md.
 */
export function redactReport(report: ComplianceReport, opts: MaskOptions = {}): ComplianceReport {
  const r: ComplianceReport = structuredClone(report);
  r.masked = true;
  r.subscriptionIds = r.subscriptionIds.map((s) => maskString(s, opts));

  for (const f of r.findings) {
    if (f.sensitive) {
      if (f.expected != null) f.expected = maskString(String(f.expected), opts);
      if (f.actual != null) f.actual = maskString(String(f.actual), opts);
    }
    if (f.resourceId) f.resourceId = scrub(f.resourceId, opts);
    if (typeof f.expected === 'string') f.expected = scrub(f.expected, opts);
    if (typeof f.actual === 'string') f.actual = scrub(f.actual, opts);
    if (f.resourceName) f.resourceName = scrub(f.resourceName, opts);
    if (f.evidenceError) f.evidenceError = scrub(f.evidenceError, opts);
    if (f.aiEnrichment) scrubEnrichment(f.aiEnrichment, opts);
  }
  return r;
}

/**
 * Scrubs any stray GUID/email that a model may have echoed into its draft. AI
 * inputs are already masked before the prompt, but output is untrusted, so we
 * scrub free-text here too before it is emitted.
 */
function scrubEnrichment(e: ComplianceReport['findings'][number]['aiEnrichment'], opts: MaskOptions): void {
  if (!e) return;
  if (e.error) e.error = scrub(e.error, opts);
  if (!e.draft) return;
  e.draft.explanation = scrub(e.draft.explanation, opts);
  e.draft.impact = scrub(e.draft.impact, opts);
  e.draft.remediationSteps = e.draft.remediationSteps.map((s) => scrub(s, opts));
  e.draft.validationSteps = e.draft.validationSteps.map((s) => scrub(s, opts));
  e.draft.assumptions = e.draft.assumptions.map((s) => scrub(s, opts));
}
