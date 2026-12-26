import { test, expect } from '@playwright/test';
import { publishRemediation, type PublishOptions } from '../src/devops/publishRemediation.js';
import type { WorkItemClient, CreatedWorkItem } from '../src/devops/azureDevOpsClient.js';
import { JsonPatchOp } from '../src/devops/workItemPayload.js';
import { RemediationCandidate } from '../src/remediation/RemediationCandidate.js';

/**
 * Offline tests for the failure-safe publish stage. No live ADO: the client is a
 * hand-written double. Verifies dry-run makes no calls, idempotency skips, and
 * per-candidate failure isolation.
 */

function candidate(id: string): RemediationCandidate {
  return {
    candidateId: id,
    ruleId: 'STG-TLS-001',
    ruleDescription: 'Storage account enforces TLS 1.2',
    field: 'minTlsVersion',
    expected: 'TLS1_2',
    actual: 'TLS1_0',
    resourceId: '/subscriptions/s/resourceGroups/rg/providers/x/y/n',
    resourceName: 'stgexample001',
    resourceType: 'microsoft.storage/storageaccounts',
    resourceGroup: 'rg',
    subscriptionId: 's',
    controlMappings: [],
    title: `[STG-TLS-001] ${id}`,
    description: 'desc',
    priority: 'Medium',
    tags: ['trustlens', 'STG-TLS-001'],
    acceptanceCriteria: 'minTlsVersion is TLS1_2',
  };
}

interface Calls {
  finds: string[];
  creates: number;
  uploads: string[];
}

function fakeClient(
  calls: Calls,
  behavior: {
    existing?: Record<string, number>;
    createImpl?: (patch: JsonPatchOp[]) => Promise<CreatedWorkItem>;
    uploadImpl?: (fileName: string, data: Uint8Array) => Promise<{ id: string; url: string }>;
  } = {},
): WorkItemClient {
  let nextId = 1000;
  return {
    async findWorkItemIdByCandidateId(candidateId: string): Promise<number | null> {
      calls.finds.push(candidateId);
      return behavior.existing?.[candidateId] ?? null;
    },
    async createWorkItem(_type: string, patch: JsonPatchOp[]): Promise<CreatedWorkItem> {
      calls.creates += 1;
      if (behavior.createImpl) return behavior.createImpl(patch);
      return { id: nextId++, url: 'https://example/_workitems/edit/x' };
    },
    async uploadAttachment(fileName: string, data: Uint8Array): Promise<{ id: string; url: string }> {
      calls.uploads.push(fileName);
      if (behavior.uploadImpl) return behavior.uploadImpl(fileName, data);
      return { id: 'att', url: `https://example/_apis/wit/attachments/att-${fileName}` };
    },
  };
}

const PATCH_OPTS = { generatedAt: '2026-09-09T00:00:00.000Z' };

function opts(overrides: Partial<PublishOptions> = {}): PublishOptions {
  return { patchOptions: PATCH_OPTS, ...overrides };
}

test('disabled ⇒ no-op summary, no calls', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const summary = await publishRemediation([candidate('a'.repeat(64))], opts({ enabled: false, client: fakeClient(calls) }));
  expect(summary.enabled).toBe(false);
  expect(summary.results).toHaveLength(0);
  expect(calls.creates).toBe(0);
});

test('dry-run ⇒ builds payloads, makes no calls', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const summary = await publishRemediation(
    [candidate('a'.repeat(64)), candidate('b'.repeat(64))],
    opts({ enabled: true, dryRun: true, client: fakeClient(calls) }),
  );
  expect(summary.dryRun).toBe(true);
  expect(summary.results).toHaveLength(2);
  expect(summary.results.every((r) => r.action === 'dry-run')).toBe(true);
  expect(summary.results[0].patch.length).toBeGreaterThan(0);
  expect(calls.finds).toHaveLength(0);
  expect(calls.creates).toBe(0);
});

test('enabled but no client ⇒ degrades to dry-run', async () => {
  const summary = await publishRemediation([candidate('a'.repeat(64))], opts({ enabled: true, dryRun: false }));
  expect(summary.enabled).toBe(true);
  expect(summary.dryRun).toBe(true);
  expect(summary.results[0].action).toBe('dry-run');
});

test('live ⇒ creates a work item for a new candidate', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const summary = await publishRemediation(
    [candidate('a'.repeat(64))],
    opts({ enabled: true, dryRun: false, client: fakeClient(calls) }),
  );
  expect(summary.dryRun).toBe(false);
  expect(summary.results[0].action).toBe('created');
  expect(summary.results[0].workItemId).toBe(1000);
  expect(calls.creates).toBe(1);
});

test('live ⇒ skips a candidate that already has a work item (idempotency)', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const id = 'a'.repeat(64);
  const summary = await publishRemediation(
    [candidate(id)],
    opts({ enabled: true, dryRun: false, client: fakeClient(calls, { existing: { [id]: 55 } }) }),
  );
  expect(summary.results[0].action).toBe('skipped');
  expect(summary.results[0].workItemId).toBe(55);
  expect(calls.creates).toBe(0);
});

test('live + force ⇒ creates even when an item exists', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const id = 'a'.repeat(64);
  const summary = await publishRemediation(
    [candidate(id)],
    opts({ enabled: true, dryRun: false, force: true, client: fakeClient(calls, { existing: { [id]: 55 } }) }),
  );
  expect(summary.results[0].action).toBe('created');
  expect(calls.finds).toHaveLength(0);
  expect(calls.creates).toBe(1);
});

test('one failing candidate does not abort the others', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const bad = 'a'.repeat(64);
  const good = 'b'.repeat(64);
  const client = fakeClient(calls, {
    createImpl: async (patch) => {
      const title = String(patch.find((o) => o.path === '/fields/System.Title')?.value);
      if (title.includes(bad)) throw new Error('HTTP 400');
      return { id: 2000, url: 'x' };
    },
  });
  const summary = await publishRemediation(
    [candidate(bad), candidate(good)],
    opts({ enabled: true, dryRun: false, client }),
  );
  const badResult = summary.results.find((r) => r.candidateId === bad);
  const goodResult = summary.results.find((r) => r.candidateId === good);
  expect(badResult?.action).toBe('failed');
  expect(badResult?.error).toContain('HTTP 400');
  expect(goodResult?.action).toBe('created');
});

test('live + evidence ⇒ uploads the screenshot and appends an AttachedFile relation', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const id = 'a'.repeat(64);
  const c = { ...candidate(id), evidencePath: 'output/evidence/stgexample001-STG-TLS-001.png' };
  const summary = await publishRemediation(
    [c],
    opts({
      enabled: true,
      dryRun: false,
      attachEvidence: true,
      client: fakeClient(calls),
      readFile: async () => new Uint8Array([1, 2, 3]),
    }),
  );
  expect(calls.uploads).toEqual(['stgexample001-STG-TLS-001.png']);
  expect(summary.results[0].action).toBe('created');
  expect(summary.results[0].evidenceAttached).toBe(true);
  const relation = summary.results[0].patch.find((o) => o.path === '/relations/-');
  expect(relation).toBeTruthy();
  expect((relation?.value as { rel: string }).rel).toBe('AttachedFile');
});

test('evidence upload failure does not block work-item creation', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const id = 'a'.repeat(64);
  const c = { ...candidate(id), evidencePath: 'output/evidence/x.png' };
  const summary = await publishRemediation(
    [c],
    opts({
      enabled: true,
      dryRun: false,
      attachEvidence: true,
      client: fakeClient(calls, { uploadImpl: async () => { throw new Error('HTTP 413'); } }),
      readFile: async () => new Uint8Array([1]),
    }),
  );
  expect(summary.results[0].action).toBe('created');
  expect(summary.results[0].evidenceAttached).toBeUndefined();
  expect(summary.results[0].evidenceError).toContain('HTTP 413');
  expect(summary.results[0].patch.some((o) => o.path === '/relations/-')).toBe(false);
});

test('unreadable evidence file is skipped silently; ticket still created', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const id = 'a'.repeat(64);
  const c = { ...candidate(id), evidencePath: 'output/evidence/missing.png' };
  const summary = await publishRemediation(
    [c],
    opts({
      enabled: true,
      dryRun: false,
      attachEvidence: true,
      client: fakeClient(calls),
      readFile: async () => { throw new Error('ENOENT'); },
    }),
  );
  expect(calls.uploads).toHaveLength(0);
  expect(summary.results[0].action).toBe('created');
  expect(summary.results[0].evidenceAttached).toBeUndefined();
});

test('attachEvidence=false ⇒ no upload even when evidence exists', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  const id = 'a'.repeat(64);
  const c = { ...candidate(id), evidencePath: 'output/evidence/x.png' };
  await publishRemediation(
    [c],
    opts({
      enabled: true,
      dryRun: false,
      attachEvidence: false,
      client: fakeClient(calls),
      readFile: async () => new Uint8Array([1]),
    }),
  );
  expect(calls.uploads).toHaveLength(0);
});

test('dry-run ⇒ never reads or uploads evidence', async () => {
  const calls: Calls = { finds: [], creates: 0, uploads: [] };
  let read = 0;
  const c = { ...candidate('a'.repeat(64)), evidencePath: 'output/evidence/x.png' };
  await publishRemediation(
    [c],
    opts({
      enabled: true,
      dryRun: true,
      attachEvidence: true,
      client: fakeClient(calls),
      readFile: async () => { read += 1; return new Uint8Array([1]); },
    }),
  );
  expect(read).toBe(0);
  expect(calls.uploads).toHaveLength(0);
});

