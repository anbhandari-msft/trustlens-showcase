import fs from 'node:fs/promises';
import path from 'node:path';
import { ComplianceReport } from './ReportModel.js';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function evidenceCell(evidencePath: string | undefined, reportDir: string): string {
  if (!evidencePath) return '<span class="muted">—</span>';
  const rel = path.relative(reportDir, evidencePath).replace(/\\/g, '/');
  return `<a href="${escapeHtml(rel)}" target="_blank">
    <img class="thumb" src="${escapeHtml(rel)}" alt="evidence" />
  </a>`;
}

function controlsCell(mappings: ComplianceReport['findings'][number]['controlMappings']): string {
  if (!mappings || mappings.length === 0) return '<span class="muted">—</span>';
  return mappings
    .map(
      (m) =>
        `<div class="control" title="${escapeHtml(m.rationale)}">` +
        `<span class="fw">${escapeHtml(m.framework)}</span> ` +
        `<code>${escapeHtml(m.controlId)}</code> ${escapeHtml(m.title)}</div>`,
    )
    .join('');
}

function stepsList(items: string[] | undefined, ordered: boolean): string {
  if (!items || items.length === 0) return '';
  const tag = ordered ? 'ol' : 'ul';
  const lis = items.map((s) => `<li>${escapeHtml(s)}</li>`).join('');
  return `<${tag}>${lis}</${tag}>`;
}

/**
 * Renders the AI draft cell. AI content is optional, clearly labeled as an
 * unverified draft, and never presented as a verdict. Every string is escaped:
 * model output is untrusted and must not inject markup.
 */
function aiCell(enrichment: ComplianceReport['findings'][number]['aiEnrichment']): string {
  if (!enrichment || enrichment.status === 'disabled') return '<span class="muted">—</span>';
  if (enrichment.status === 'unavailable') {
    const why = enrichment.error ? ` title="${escapeHtml(enrichment.error)}"` : '';
    return `<span class="muted"${why}>AI unavailable</span>`;
  }
  const d = enrichment.draft;
  if (!d) return '<span class="muted">—</span>';
  const disclaimer = escapeHtml(enrichment.disclaimer ?? '');
  return `<details class="ai-draft">
    <summary>AI draft</summary>
    <div class="ai-disclaimer">⚠ ${disclaimer}</div>
    <p><strong>Explanation.</strong> ${escapeHtml(d.explanation)}</p>
    <p><strong>Impact.</strong> ${escapeHtml(d.impact)}</p>
    <div><strong>Remediation steps</strong>${stepsList(d.remediationSteps, true)}</div>
    <div><strong>Validation steps</strong>${stepsList(d.validationSteps, true)}</div>
    <div><strong>Assumptions</strong>${stepsList(d.assumptions, false)}</div>
  </details>`;
}

/**
 * Renders a self-contained, human-readable HTML report with inline evidence
 * thumbnails. This is the customer-facing deliverable (also the PDF source).
 */
export async function writeHtmlReport(
  report: ComplianceReport,
  outPath: string,
): Promise<void> {
  const reportDir = path.dirname(outPath);
  await fs.mkdir(reportDir, { recursive: true });

  const rows = report.findings
    .map(
      (f) => `
      <tr class="${f.status}">
        <td>${escapeHtml(f.ruleId)}</td>
        <td>${escapeHtml(f.resourceName)}</td>
        <td><code>${escapeHtml(f.field)}</code></td>
        <td>${escapeHtml(f.expected)}</td>
        <td>${escapeHtml(f.actual)}</td>
        <td><span class="badge ${f.status}">${f.status.toUpperCase()}</span></td>
        <td>${controlsCell(f.controlMappings)}</td>
        <td>${aiCell(f.aiEnrichment)}</td>
        <td>${evidenceCell(f.evidencePath, reportDir)}</td>
      </tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TrustLens Compliance Evidence Report</title>
<style>
  :root { font-family: 'Segoe UI', system-ui, sans-serif; color: #201f1e; }
  body { margin: 0; padding: 24px; background: #faf9f8; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .meta { color: #605e5c; font-size: 13px; margin-bottom: 16px; }
  .cards { display: flex; gap: 12px; margin-bottom: 20px; }
  .card { background: #fff; border: 1px solid #edebe9; border-radius: 8px; padding: 12px 16px; min-width: 120px; }
  .card .n { font-size: 26px; font-weight: 600; }
  .card.pass .n { color: #107c10; }
  .card.fail .n { color: #e81123; }
  table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #edebe9; border-radius: 8px; overflow: hidden; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #f3f2f1; font-size: 13px; vertical-align: top; }
  th { background: #f3f2f1; }
  tr.fail { background: #fff5f5; }
  .badge { padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; }
  .badge.pass { background: #dff6dd; color: #107c10; }
  .badge.fail { background: #fde7e9; color: #e81123; }
  .thumb { max-width: 160px; border: 1px solid #edebe9; border-radius: 4px; }
  .control { font-size: 12px; margin-bottom: 2px; }
  .control .fw { color: #605e5c; font-weight: 600; }
  .ai-draft { font-size: 12px; max-width: 320px; }
  .ai-draft summary { cursor: pointer; font-weight: 600; color: #5c2d91; }
  .ai-draft p { margin: 6px 0; }
  .ai-draft ol, .ai-draft ul { margin: 4px 0 8px 18px; padding: 0; }
  .ai-disclaimer { background: #fff4ce; color: #6b5900; border: 1px solid #f7e59a; border-radius: 4px; padding: 4px 6px; margin: 6px 0; font-weight: 600; }
  .muted { color: #a19f9d; }
  code { background: #f3f2f1; padding: 1px 4px; border-radius: 3px; }
</style>
</head>
<body>
  <h1>TrustLens Compliance Evidence Report</h1>
  <div class="meta">
    Generated ${escapeHtml(report.generatedAt)} &middot;
    Subscriptions: ${escapeHtml(report.subscriptionIds.join(', '))}
  </div>
  <div class="cards">
    <div class="card"><div class="n">${report.summary.total}</div>Checks</div>
    <div class="card pass"><div class="n">${report.summary.passed}</div>Passed</div>
    <div class="card fail"><div class="n">${report.summary.failed}</div>Failed</div>
    <div class="card"><div class="n">${report.summary.compliancePercent}%</div>Compliant</div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Rule</th><th>Resource</th><th>Field</th>
        <th>Expected</th><th>Actual</th><th>Status</th><th>Controls</th><th>AI Draft</th><th>Evidence</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  ${
    report.masked
      ? `<p class="meta" style="margin-top:12px">Sensitive identifiers (subscription/tenant IDs, emails) are masked per policy.</p>`
      : ''
  }
</body>
</html>`;

  await fs.writeFile(outPath, html, 'utf8');
}
