import type { Finding } from '../model/Finding.js';

/**
 * True when evidence capture did not fully succeed for the attempted findings —
 * i.e. at least one finding recorded an `evidenceError` (missing session, an
 * expired/failed probe, or a per-finding capture failure). Used to report
 * `evidence.degraded` in the automation summary honestly, so an unattended run
 * that captured nothing is not reported as clean.
 *
 * Pure and side-effect free so it is testable without a live portal session.
 */
export function evidenceDegradedFrom(findings: Pick<Finding, 'evidenceError'>[]): boolean {
  return findings.some((f) => f.evidenceError !== undefined);
}
