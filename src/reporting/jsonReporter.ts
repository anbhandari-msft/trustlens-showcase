import fs from 'node:fs/promises';
import path from 'node:path';
import { ComplianceReport } from './ReportModel.js';

/** Writes the machine-readable JSON report (CI gates, audit archive). */
export async function writeJsonReport(
  report: ComplianceReport,
  outPath: string,
): Promise<void> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');
}
