import pLimit from 'p-limit';
import { readFile as fsReadFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { RemediationCandidate } from '../remediation/RemediationCandidate.js';
import {
  buildAttachmentRelationOp,
  buildWorkItemPatch,
  JsonPatchOp,
  WorkItemPatchOptions,
} from './workItemPayload.js';
import type { WorkItemClient } from './azureDevOpsClient.js';

/**
 * Optional publish stage: turns remediation candidates into Azure DevOps work
 * items. Dry-run by default — it only builds the JSON Patch payloads and makes
 * no network calls. Live mode creates one item per candidate, skipping any that
 * already exist (idempotency via the candidate-id tag).
 *
 * Failure-safe by construction (mirrors the AI stage): a disabled/misconfigured
 * stage or a per-candidate error never throws, so the authoritative reports and
 * remediation export always survive. See
 * docs/08-reporting.md (Azure DevOps publishing).
 */

export interface PublishOptions {
  /** Whether ADO publishing is enabled for this run. Default false. */
  enabled?: boolean;
  /** Build payloads only; make no network calls. Default true when enabled. */
  dryRun?: boolean;
  /** The work-item client. Required for live mode. */
  client?: WorkItemClient;
  /** Work-item type to create (e.g. Issue, Bug, Task). */
  workItemType?: string;
  /** Patch options (run timestamp, optional area/iteration paths). */
  patchOptions: WorkItemPatchOptions;
  /** Create even when an item already exists for the candidate. Default false. */
  force?: boolean;
  /** Bounded concurrency for live calls. Default 2. */
  concurrency?: number;
  /**
   * Upload the finding's evidence screenshot and link it to the created work
   * item (live mode only). Default true; only acts when the candidate has a
   * readable `evidencePath`. An upload failure never blocks ticket creation.
   */
  attachEvidence?: boolean;
  /** Reads evidence bytes from a path. Injectable for hermetic tests. */
  readFile?: (path: string) => Promise<Uint8Array>;
}

/** Per-candidate outcome of a publish run. */
export interface PublishResult {
  candidateId: string;
  /** In dry-run: 'dry-run'. In live: 'created' | 'skipped' | 'failed'. */
  action: 'dry-run' | 'created' | 'skipped' | 'failed';
  /** The created/existing work-item id, when known. */
  workItemId?: number;
  /** The JSON Patch payload (always present; the inspectable dry-run artifact). */
  patch: JsonPatchOp[];
  /** Failure reason when action === 'failed'. */
  error?: string;
  /** True when the evidence screenshot was uploaded and linked to the item. */
  evidenceAttached?: boolean;
  /** Non-fatal evidence-attachment failure reason, when one occurred. */
  evidenceError?: string;
}

export interface PublishSummary {
  enabled: boolean;
  dryRun: boolean;
  results: PublishResult[];
}

/** Publishes candidates. Never throws; degradation is captured per candidate. */
export async function publishRemediation(
  candidates: RemediationCandidate[],
  opts: PublishOptions,
): Promise<PublishSummary> {
  const dryRun = opts.dryRun !== false; // default true

  if (!opts.enabled) {
    return { enabled: false, dryRun, results: [] };
  }

  const type = opts.workItemType ?? 'Issue';
  const results: PublishResult[] = candidates.map((c) => ({
    candidateId: c.candidateId,
    action: 'dry-run',
    patch: buildWorkItemPatch(c, opts.patchOptions),
  }));

  if (dryRun || !opts.client) {
    // No client ⇒ cannot publish live; degrade to dry-run (payloads still built).
    return { enabled: true, dryRun: true, results };
  }

  const client = opts.client;
  const limit = pLimit(opts.concurrency && opts.concurrency > 0 ? opts.concurrency : 2);
  await Promise.all(
    results.map((r, i) =>
      limit(async () => {
        const candidate = candidates[i];
        try {
          if (!opts.force) {
            const existing = await client.findWorkItemIdByCandidateId(r.candidateId);
            if (existing !== null) {
              r.action = 'skipped';
              r.workItemId = existing;
              return;
            }
          }
          await maybeAttachEvidence(candidate, r, opts, client);
          const created = await client.createWorkItem(type, r.patch);
          r.action = 'created';
          r.workItemId = created.id;
        } catch (err) {
          r.action = 'failed';
          r.error = (err as Error).message;
        }
      }),
    ),
  );

  return { enabled: true, dryRun: false, results };
}

/**
 * Uploads the candidate's evidence screenshot (if any) and appends an
 * `AttachedFile` relation to the work-item patch. Best-effort: a missing/
 * unreadable file is skipped silently, and an upload failure is recorded on the
 * result but never aborts ticket creation. No bytes are ever logged.
 */
async function maybeAttachEvidence(
  candidate: RemediationCandidate,
  result: PublishResult,
  opts: PublishOptions,
  client: WorkItemClient,
): Promise<void> {
  if (opts.attachEvidence === false) return;
  if (!candidate.evidencePath) return;

  const read = opts.readFile ?? ((p: string) => fsReadFile(p));
  let bytes: Uint8Array;
  try {
    bytes = await read(candidate.evidencePath);
  } catch {
    // Evidence file absent/unreadable (e.g. EVIDENCE_MODE=none): skip quietly.
    return;
  }

  try {
    const fileName = basename(candidate.evidencePath);
    const uploaded = await client.uploadAttachment(fileName, bytes);
    result.patch = [...result.patch, buildAttachmentRelationOp(uploaded.url, fileName)];
    result.evidenceAttached = true;
  } catch (err) {
    // Attachment is advisory; never block the work item on it.
    result.evidenceError = (err as Error).message;
  }
}
