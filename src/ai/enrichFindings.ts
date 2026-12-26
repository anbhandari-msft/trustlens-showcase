import pLimit from 'p-limit';
import { Finding } from '../model/Finding.js';
import { AiEnrichment, AI_DISCLAIMER } from './aiTypes.js';
import { buildPromptInput, buildUserPrompt, SYSTEM_PROMPT } from './promptInput.js';
import { validateAiDraft } from './validateAiOutput.js';
import type { ChatClient } from './azureOpenAiClient.js';

/**
 * Resolved enrichment options. The orchestrator builds these from env; this
 * module stays env-free so it is hermetically unit-testable without Azure
 * credentials or portal state.
 */
export interface EnrichOptions {
  /** Whether AI enrichment is enabled for this run. Default false. */
  enabled?: boolean;
  /** The chat client to use. Absent when disabled or misconfigured. */
  client?: ChatClient;
  /** Deployment name recorded in provenance. */
  deployment?: string;
  /** Bounded concurrency for per-finding calls. Default 2. */
  concurrency?: number;
  /** Reason recorded when enabled but no client could be built. */
  unavailableReason?: string;
}

/** Parses model content as JSON, returning null on any parse error. */
function safeParse(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
}

/**
 * Enriches a single failed finding. Never throws: any error (transport, HTTP,
 * timeout, non-JSON, or schema violation) is captured as an `unavailable`
 * enrichment. No success is fabricated for invalid output.
 */
async function enrichOne(f: Finding, client: ChatClient, deployment: string): Promise<AiEnrichment> {
  try {
    const input = buildPromptInput(f);
    const content = await client.complete(SYSTEM_PROMPT, buildUserPrompt(input));
    const draft = validateAiDraft(safeParse(content));
    if (!draft) {
      return { status: 'unavailable', error: 'Model output failed schema validation.' };
    }
    return {
      status: 'generated',
      draft,
      provenance: { deployment, generatedAt: new Date().toISOString() },
      disclaimer: AI_DISCLAIMER,
    };
  } catch (err) {
    return { status: 'unavailable', error: (err as Error).message };
  }
}

/**
 * Optional post-validation stage: attaches AI-drafted explanation/remediation to
 * FAILED findings only. Mutates each target finding's `aiEnrichment` in place.
 *
 * Failure-safe by construction (mirrors the evidence stage):
 * - disabled            → each failure marked `disabled`;
 * - enabled, no client  → each failure marked `unavailable` (misconfigured);
 * - enabled, per-call error → that finding marked `unavailable`.
 * The deterministic run and passing findings are never affected.
 */
export async function enrichFindings(findings: Finding[], opts: EnrichOptions = {}): Promise<void> {
  const failures = findings.filter((f) => f.status === 'fail');
  if (failures.length === 0) return;

  if (!opts.enabled) {
    for (const f of failures) f.aiEnrichment = { status: 'disabled' };
    return;
  }

  if (!opts.client) {
    const reason = opts.unavailableReason ?? 'AI enrichment enabled but no client configured.';
    for (const f of failures) f.aiEnrichment = { status: 'unavailable', error: reason };
    return;
  }

  const client = opts.client;
  const deployment = opts.deployment ?? 'unknown';
  const limit = pLimit(opts.concurrency && opts.concurrency > 0 ? opts.concurrency : 2);
  await Promise.all(
    failures.map((f) =>
      limit(async () => {
        f.aiEnrichment = await enrichOne(f, client, deployment);
      }),
    ),
  );
}
