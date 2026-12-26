import { Finding } from '../model/Finding.js';

/**
 * The top-level report document written to JSON and rendered to HTML/PDF.
 */
export interface ComplianceReport {
  generatedAt: string;
  subscriptionIds: string[];
  /** True when sensitive identifiers in this report have been masked. */
  masked?: boolean;
  summary: {
    total: number;
    passed: number;
    failed: number;
    compliancePercent: number;
  };
  findings: Finding[];
}

export function buildReport(
  findings: Finding[],
  subscriptionIds: string[],
): ComplianceReport {
  const passed = findings.filter((f) => f.status === 'pass').length;
  const failed = findings.length - passed;
  const compliancePercent =
    findings.length === 0 ? 100 : Math.round((passed / findings.length) * 100);

  return {
    generatedAt: new Date().toISOString(),
    subscriptionIds,
    summary: { total: findings.length, passed, failed, compliancePercent },
    findings,
  };
}
