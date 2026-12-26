import { chromium } from '@playwright/test';
import type { Browser, Locator, Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import pLimit from 'p-limit';
import { env } from '../config/env.js';
import { queryResources } from '../discovery/resourceGraphClient.js';
import { complianceQueries } from '../discovery/queries.js';
import { discoverResources } from '../discovery/discoverResources.js';
import type { ResourceSelection } from '../discovery/queries.js';
import { validateResource } from '../validation/validateResource.js';
import { RuleEngine } from '../rules/RuleEngine.js';
import { BasePortalPage, PortalSignInError } from '../portal/BasePortalPage.js';
import { highlightAndCapture } from '../evidence/annotate.js';
import { captureBlade } from '../evidence/screenshot.js';
import { redactFrames } from '../evidence/redactDom.js';
import { buildReport } from '../reporting/ReportModel.js';
import { writeJsonReport } from '../reporting/jsonReporter.js';
import { writeHtmlReport } from '../reporting/htmlReporter.js';
import { htmlToPdf } from '../reporting/pdfReporter.js';
import { redactReport } from '../reporting/redact.js';
import { enrichFindings, type EnrichOptions } from '../ai/enrichFindings.js';
import { createAzureOpenAiClient } from '../ai/azureOpenAiClient.js';
import { buildRemediationExport } from '../remediation/buildRemediationCandidates.js';
import { writeRemediationJson, writeRemediationCsv } from '../remediation/remediationExporter.js';
import { publishRemediation, type PublishOptions } from '../devops/publishRemediation.js';
import type { PublishSummary } from '../devops/publishRemediation.js';
import {
  buildAutomationRunSummary,
  writeAutomationRunSummary,
} from './AutomationRunSummary.js';
import { evidenceDegradedFrom } from './evidenceOutcome.js';
import { createAzureDevOpsClient } from '../devops/azureDevOpsClient.js';
import { scrub } from '../util/mask.js';
import { Finding } from '../model/Finding.js';

const MASK_OPTS = { start: env.maskRevealStart, end: env.maskRevealEnd };
const maskLabel = (v: unknown): string =>
  env.maskSensitive ? scrub(v, MASK_OPTS) : String(v);

const OUTPUT_DIR = './output';
const EVIDENCE_DIR = path.join(OUTPUT_DIR, 'evidence');
const REPORT_DIR = path.join(OUTPUT_DIR, 'reports');

/** Backoff before the single retry of a capture that bounced to the login page. */
const EVIDENCE_RETRY_BACKOFF_MS = 2_000;

/**
 * End-to-end compliance run: discover (ARG) -> validate (data) ->
 * capture evidence (Playwright) -> report (JSON/HTML/PDF).
 *
 * Principle: validate on data, prove on pixels. See docs/02-architecture.md.
 */
export async function runCompliance(): Promise<void> {
  // 1. Discover — authoritative, fast, paginated. Optionally scoped to specific
  // resource groups / names / id via env (empty = all storage accounts).
  const selection = {
    resourceGroups: env.resourceGroups,
    resourceNames: env.resourceNames,
    resourceId: env.resourceId,
  };
  console.log(`Discovering resources via Azure Resource Graph${describeScope(selection)}...`);
  const resources = await discoverResources(complianceQueries(selection), queryResources);
  console.log(`  found ${resources.length} resource(s)`);

  // 2. Validate — pure, in-memory.
  const rules = new RuleEngine().loadFromDirectory('./rules').all();
  const findings: Finding[] = resources.flatMap((r) => validateResource(r, rules));
  const failures = findings.filter((f) => f.status === 'fail');
  console.log(`  ${findings.length} checks, ${failures.length} failing`);

  // 3. Evidence — only where configured. Optional-stage degradation is tracked
  // for the automation summary; it never changes verdicts or aborts the run.
  let evidenceDegraded = false;
  let aiDegraded = false;
  let remediationDegraded = false;
  let adoDegraded = false;
  const toCapture =
    env.evidenceMode === 'all'
      ? findings
      : env.evidenceMode === 'failures'
        ? failures
        : [];

  if (toCapture.length > 0) {
    // Evidence is the optional "prove on pixels" layer — it must never abort the
    // run and cost us the authoritative reports. If the portal session is
    // missing, warn, annotate each finding, and skip straight to reporting.
    if (!fs.existsSync(env.portalStorageState)) {
      const reason =
        `No portal session at ${env.portalStorageState}; skipping evidence capture. ` +
        `Run \`npm run auth:capture\`, or set EVIDENCE_MODE=none to silence this.`;
      console.warn(`  WARNING: ${reason}`);
      for (const f of toCapture) f.evidenceError = reason;
      evidenceDegraded = true;
    } else {
      console.log(`Capturing evidence for ${toCapture.length} finding(s)...`);
      await captureEvidence(toCapture, rules);
      // A session can exist but be expired: the probe or every capture then
      // records an evidenceError while the run still ships data-only reports.
      // Reflect that in the summary rather than reporting a clean evidence run.
      evidenceDegraded = evidenceDegradedFrom(toCapture);
    }
  }

  // 4. AI enrichment (optional). Drafts explanations/remediation for FAILED
  // findings only, after deterministic validation. Like evidence, it must never
  // abort the run or alter verdicts: any failure degrades to a per-finding
  // `unavailable`/`disabled` marker while the reports below still ship.
  if (failures.length > 0) {
    try {
      await enrichFindings(findings, buildAiOptions());
    } catch (err) {
      console.warn(`  WARNING: AI enrichment stage failed: ${(err as Error).message}`);
      aiDegraded = true;
    }
  }

  // 5. Report.  Mask sensitive identifiers in what we emit (in-memory findings
  // stay real). PDF is generated from the masked HTML, so it inherits masking.
  const report = buildReport(findings, env.subscriptionIds);
  const outReport = env.maskSensitive ? redactReport(report, MASK_OPTS) : report;
  const jsonPath = path.join(REPORT_DIR, 'compliance.json');
  const htmlPath = path.join(REPORT_DIR, 'compliance.html');
  const pdfPath = path.join(REPORT_DIR, 'compliance.pdf');

  await writeJsonReport(outReport, jsonPath);
  await writeHtmlReport(outReport, htmlPath);
  await htmlToPdf(htmlPath, pdfPath);

  console.log('Reports written:');
  console.log(`  JSON: ${jsonPath}`);
  console.log(`  HTML: ${htmlPath}`);
  console.log(`  PDF:  ${pdfPath}`);

  // 6. Remediation export (optional, on by default). Turns FAILED findings into
  // ADO-ready candidates (canonical JSON + flat CSV) from the RAW findings, with
  // the same masking the reports use. Like evidence and AI, it is failure-safe:
  // any error here is logged and never erases the authoritative reports above.
  let remediation: ReturnType<typeof buildRemediationExport> | undefined;
  if (env.remediationExport) {
    try {
      remediation = buildRemediationExport(findings, {
        sourceReportPath: jsonPath,
        mask: env.maskSensitive,
        maskOpts: MASK_OPTS,
      });
      const remJsonPath = path.join(REPORT_DIR, 'remediation.json');
      const remCsvPath = path.join(REPORT_DIR, 'remediation.csv');
      await writeRemediationJson(remediation, remJsonPath);
      await writeRemediationCsv(remediation.candidates, remCsvPath);
      console.log(`Remediation export written (${remediation.candidates.length} candidate(s)):`);
      console.log(`  JSON: ${remJsonPath}`);
      console.log(`  CSV:  ${remCsvPath}`);
    } catch (err) {
      console.warn(`  WARNING: remediation export stage failed: ${(err as Error).message}`);
      remediationDegraded = true;
    }
  }

  // 7. Azure DevOps publishing (optional, OFF by default; dry-run by default when
  // enabled). Consumes the SAME remediation candidates from stage 6 — no separate
  // formatting path. Dry-run writes an inspectable payloads file and makes no
  // network calls. Failure-safe: any error is logged and never affects the
  // reports/export above.
  let publishSummary: PublishSummary | undefined;
  if (env.adoPublish && remediation) {
    try {
      const summary = await publishRemediation(remediation.candidates, buildAdoOptions(remediation.generatedAt));
      publishSummary = summary;
      if (summary.dryRun) {
        const payloadsPath = path.join(REPORT_DIR, 'devops-payloads.json');
        const payloads = summary.results.map((r) => ({ candidateId: r.candidateId, patch: r.patch }));
        fs.writeFileSync(payloadsPath, JSON.stringify(payloads, null, 2), 'utf8');
        console.log(`Azure DevOps dry-run: ${summary.results.length} payload(s) written:`);
        console.log(`  JSON: ${payloadsPath}`);
      } else {
        const created = summary.results.filter((r) => r.action === 'created').length;
        const skipped = summary.results.filter((r) => r.action === 'skipped').length;
        const failed = summary.results.filter((r) => r.action === 'failed').length;
        console.log(`Azure DevOps publish: ${created} created, ${skipped} skipped, ${failed} failed.`);
        for (const r of summary.results.filter((x) => x.action === 'failed')) {
          console.warn(`  WARNING: candidate ${r.candidateId} failed: ${r.error}`);
        }
      }
    } catch (err) {
      console.warn(`  WARNING: Azure DevOps publish stage failed: ${(err as Error).message}`);
      adoDegraded = true;
    }
  }

  // 8. Automation summary (always). An aggregate, non-sensitive record of how the
  // run went, plus a human-review signal for the ambient/unattended path. Counts
  // only — no identifiers, paths, or payloads. Failure-safe: never aborts the run
  // or alters the authoritative reports above.
  try {
    const adoResults = publishSummary?.results ?? [];
    const summary = buildAutomationRunSummary({
      generatedAt: new Date().toISOString(),
      trigger: env.trigger,
      resourcesDiscovered: resources.length,
      checksEvaluated: findings.length,
      checksFailing: failures.length,
      evidence: {
        mode: env.evidenceMode,
        findingsTargeted: toCapture.length,
        degraded: evidenceDegraded,
        masked: env.maskSensitive && env.maskInEvidence,
      },
      aiEnrichment: { enabled: env.aiEnrichment, degraded: aiDegraded },
      remediation: {
        enabled: env.remediationExport,
        candidates: remediation?.candidates.length ?? 0,
        degraded: remediationDegraded,
      },
      azureDevOps: {
        enabled: publishSummary?.enabled ?? false,
        dryRun: publishSummary?.dryRun ?? false,
        created: adoResults.filter((r) => r.action === 'created').length,
        skipped: adoResults.filter((r) => r.action === 'skipped').length,
        failed: adoResults.filter((r) => r.action === 'failed').length,
        degraded: adoDegraded,
      },
    });
    const summaryPath = path.join(REPORT_DIR, 'automation-summary.json');
    writeAutomationRunSummary(summary, summaryPath);
    console.log(
      `Automation summary written (trigger: ${summary.trigger}, ` +
        `reviewRequired: ${summary.reviewRequired}):`,
    );
    console.log(`  JSON: ${summaryPath}`);
  } catch (err) {
    console.warn(`  WARNING: automation summary stage failed: ${(err as Error).message}`);
  }
}

/** Human-readable summary of the active discovery scope for the console log. */
function describeScope(selection: ResourceSelection): string {
  if (selection.resourceId?.trim()) return ` (resourceId: ${selection.resourceId.trim()})`;
  const parts: string[] = [];
  if (selection.resourceGroups?.length) parts.push(`resourceGroups: ${selection.resourceGroups.join(', ')}`);
  if (selection.resourceNames?.length) parts.push(`names: ${selection.resourceNames.join(', ')}`);
  return parts.length ? ` (${parts.join('; ')})` : '';
}

/**
 * Resolves AI enrichment options from env. Keeps the enrichment module env-free.
 * When disabled, returns `{ enabled: false }`. When enabled but the Azure OpenAI
 * endpoint/deployment are unset, returns an `unavailableReason` so each finding
 * degrades to `unavailable` rather than aborting the run.
 */
function buildAiOptions(): EnrichOptions {
  if (!env.aiEnrichment) return { enabled: false };
  if (!env.aiEndpoint || !env.aiDeployment) {
    return {
      enabled: true,
      unavailableReason:
        'AI enrichment enabled but AZURE_OPENAI_ENDPOINT/AZURE_OPENAI_DEPLOYMENT are not set.',
    };
  }
  const client = createAzureOpenAiClient({
    endpoint: env.aiEndpoint,
    deployment: env.aiDeployment,
    apiVersion: env.aiApiVersion,
    apiKey: env.aiApiKey || undefined,
    reasoningEffort: env.aiReasoningEffort,
    timeoutMs: env.aiTimeoutMs,
  });
  return {
    enabled: true,
    client,
    deployment: env.aiDeployment,
    concurrency: env.aiConcurrency,
  };
}

/**
 * Resolves Azure DevOps publish options from env. Dry-run stays on unless
 * `ADO_DRY_RUN=false` AND the org/project are configured — a live request needs
 * both, so a half-configured live run degrades to dry-run rather than erroring.
 * A PAT is optional; without one the client uses DefaultAzureCredential.
 */
function buildAdoOptions(generatedAt: string): PublishOptions {
  const liveConfigured = !env.adoDryRun && Boolean(env.adoOrgUrl && env.adoProject);
  const client =
    liveConfigured
      ? createAzureDevOpsClient({
          orgUrl: env.adoOrgUrl,
          project: env.adoProject,
          apiVersion: env.adoApiVersion,
          pat: env.adoPat || undefined,
          timeoutMs: env.adoTimeoutMs,
        })
      : undefined;
  return {
    enabled: true,
    dryRun: !liveConfigured,
    client,
    workItemType: env.adoWorkItemType,
    force: env.adoForce,
    concurrency: env.adoConcurrency,
    attachEvidence: env.adoAttachEvidence,
    patchOptions: {
      generatedAt,
      areaPath: env.adoAreaPath || undefined,
      iterationPath: env.adoIterationPath || undefined,
    },
  };
}

async function captureEvidence(
  findings: Finding[],
  rules: ReturnType<RuleEngine['all']>,
): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  const limit = pLimit(env.evidenceConcurrency);

  try {
    // Fail fast on an expired/invalid session: one cheap probe up front avoids
    // launching N captures that would each screenshot a login page. Reports are
    // still written — every finding just records a clear evidenceError.
    const probeContext = await browser.newContext({ storageState: env.portalStorageState });
    const probePage = await probeContext.newPage();
    try {
      await new BasePortalPage(probePage).probeSignedIn();
    } catch (err) {
      if (err instanceof PortalSignInError) {
        console.warn(`  WARNING: ${err.message}`);
        for (const f of findings) f.evidenceError = err.message;
        return;
      }
      throw err;
    } finally {
      await probePage.close();
      await probeContext.close();
    }

    await Promise.all(
      findings.map((f) =>
        limit(async () => {
          const rule = rules.find((r) => r.id === f.ruleId);
          try {
            await captureOne(browser, f, rule);
          } catch (err) {
            // A mid-run login bounce is usually transient (a token-refresh race
            // or a single flaky deep link), not a dead session — the up-front
            // probe already passed. Retry exactly once on a fresh, isolated
            // context after a short backoff; if it still bounces, record the
            // error as usual so we never annotate a login page.
            if (err instanceof PortalSignInError) {
              await new Promise((r) => setTimeout(r, EVIDENCE_RETRY_BACKOFF_MS));
              try {
                await captureOne(browser, f, rule);
              } catch (retryErr) {
                f.evidenceError = (retryErr as Error).message;
              }
              return;
            }
            f.evidenceError = (err as Error).message;
          }
        }),
      ),
    );
  } finally {
    await browser.close();
  }
}

/**
 * Captures evidence for a single finding in its OWN isolated browser context.
 * Per-capture isolation gives each page a private cookie jar, so concurrent
 * captures cannot race one another's portal token refresh — the root cause of
 * login redirects seen during large runs. Throws {@link PortalSignInError} on a
 * login bounce so the caller can retry; sets `f.evidencePath` on success.
 */
async function captureOne(
  browser: Browser,
  f: Finding,
  rule: ReturnType<RuleEngine['all']>[number] | undefined,
): Promise<void> {
  const context = await browser.newContext({ storageState: env.portalStorageState });
  const outPath = path.join(EVIDENCE_DIR, `${f.resourceName}-${f.ruleId}.png`);
  try {
    const page = await context.newPage();
    const portal = new BasePortalPage(page);
    try {
      await portal.gotoResource(f.resourceId, rule?.bladePath ?? 'overview');
      // Backstop the up-front probe: a session can lapse mid-run, or a
      // specific deep link can bounce to login. Never annotate a login page.
      portal.assertSignedIn();

      // Anchor the highlight on the portal's own field label (uiLabel),
      // which is the text a human actually sees — the raw API value
      // (e.g. "TLS1_2", or booleans) is not rendered literally. Search
      // every frame because portal blade content lives in child iframes,
      // which page-level locators do not reach.
      const anchor = rule?.uiLabel ?? String(f.actual);
      const target = await locateInAnyFrame(page, anchor);

      // Redact sensitive text in every frame before shooting, so the PNG
      // shows masked (but readable) values consistent with the report.
      if (env.maskSensitive && env.maskInEvidence) {
        await redactFrames(page, MASK_OPTS);
      }

      // Prefer an annotated highlight, but never let a flaky highlight
      // (e.g. an off-screen/hidden match) cost us the screenshot: fall
      // back to a plain full-blade capture on any failure.
      let annotated = false;
      if (target) {
        try {
          const isFail = f.status === 'fail';
          const color = isFail ? '#e81123' : '#107c10';
          const verdict = isFail
            ? `expected ${maskLabel(f.expected)}, found ${maskLabel(f.actual)}`
            : `compliant: ${maskLabel(f.actual)}`;
          await highlightAndCapture(
            page,
            target,
            `${f.ruleDescription}: ${verdict}`,
            outPath,
            color,
          );
          annotated = true;
        } catch {
          annotated = false;
        }
      }
      if (!annotated) {
        await captureBlade(page, outPath);
      }
      f.evidencePath = outPath;
    } finally {
      await page.close();
    }
  } finally {
    await context.close();
  }
}

/**
 * Finds the first visible element matching `text` in ANY frame of the page.
 * The Azure Portal renders blade content inside child iframes, so page-level
 * locators (which only see the top frame) usually miss the field. Returns null
 * if nothing visible matches, so callers can fall back to a plain capture.
 */
async function locateInAnyFrame(page: Page, text: string): Promise<Locator | null> {
  // Prefer an exact label match (e.g. the "Public network access" field row)
  // over a loose substring, which can otherwise land on incidental prose (a
  // help banner that merely mentions the same words). Fall back to substring.
  for (const exact of [true, false]) {
    for (const frame of page.frames()) {
      const loc = frame.getByText(text, { exact }).first();
      const count = await loc.count().catch(() => 0);
      if (count && (await loc.isVisible().catch(() => false))) {
        return loc;
      }
    }
  }
  return null;
}
