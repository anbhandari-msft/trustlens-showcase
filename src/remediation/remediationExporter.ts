import fs from 'node:fs/promises';
import path from 'node:path';
import { RemediationCandidate, RemediationExport } from './RemediationCandidate.js';

/**
 * Writes the deterministic remediation export. JSON is the canonical artifact;
 * CSV is a flat, spreadsheet/ADO-import-friendly view. Neither embeds binary
 * evidence — evidence is referenced by path only. Mirrors jsonReporter.ts.
 */

/** Writes the canonical JSON export (the model #6's ADO adapter consumes). */
export async function writeRemediationJson(
  data: RemediationExport,
  outPath: string,
): Promise<void> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(data, null, 2), 'utf8');
}

/** Stable CSV column order. One row per candidate. */
const CSV_COLUMNS: Array<{ header: string; get: (c: RemediationCandidate) => string }> = [
  { header: 'candidateId', get: (c) => c.candidateId },
  { header: 'ruleId', get: (c) => c.ruleId },
  { header: 'title', get: (c) => c.title },
  { header: 'priority', get: (c) => c.priority },
  { header: 'resourceType', get: (c) => c.resourceType ?? '' },
  { header: 'resourceName', get: (c) => c.resourceName },
  { header: 'resourceGroup', get: (c) => c.resourceGroup ?? '' },
  { header: 'subscriptionId', get: (c) => c.subscriptionId },
  { header: 'field', get: (c) => c.field },
  { header: 'expected', get: (c) => c.expected },
  { header: 'actual', get: (c) => c.actual },
  { header: 'controls', get: (c) => c.controlMappings.map((m) => `${m.framework}:${m.controlId}`).join('|') },
  { header: 'tags', get: (c) => c.tags.join('|') },
  { header: 'evidencePath', get: (c) => c.evidencePath ?? '' },
  { header: 'aiStatus', get: (c) => (c.ai ? 'generated' : 'none') },
  { header: 'description', get: (c) => c.description },
  { header: 'acceptanceCriteria', get: (c) => c.acceptanceCriteria },
];

/**
 * Writes the CSV view for manual review / ADO import. Every cell is escaped and
 * guarded against CSV/formula injection, so untrusted resource names or tags
 * cannot execute when the file is opened in a spreadsheet.
 */
export async function writeRemediationCsv(
  candidates: RemediationCandidate[],
  outPath: string,
): Promise<void> {
  const header = CSV_COLUMNS.map((col) => csvCell(col.header)).join(',');
  const rows = candidates.map((c) => CSV_COLUMNS.map((col) => csvCell(col.get(c))).join(','));
  const csv = [header, ...rows].join('\r\n') + '\r\n';
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, csv, 'utf8');
}

/**
 * Escapes a CSV cell and neutralizes formula-injection triggers. A leading
 * =, +, -, @, tab, or CR would be interpreted as a formula by spreadsheet apps;
 * prefix such values with a single quote. Then quote-wrap any value containing a
 * comma, quote, or newline, doubling embedded quotes.
 */
export function csvCell(value: string): string {
  let v = value ?? '';
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  if (/[",\n\r]/.test(v)) v = `"${v.replace(/"/g, '""')}"`;
  return v;
}
