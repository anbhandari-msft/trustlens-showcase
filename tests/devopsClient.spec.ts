import { test, expect } from '@playwright/test';
import {
  createAzureDevOpsClient,
  type AzureDevOpsConfig,
} from '../src/devops/azureDevOpsClient.js';
import { JsonPatchOp } from '../src/devops/workItemPayload.js';

/**
 * Unit tests for the Azure DevOps client. Offline: fetch and the AAD token
 * provider are injected, so no live org, PAT, or credentials are required.
 * Asserts URL/content-type/auth shape and that secrets never leak into errors.
 */

const PAT = 'synthetic-pat-value-DO-NOT-USE';

function config(overrides: Partial<AzureDevOpsConfig> = {}): AzureDevOpsConfig {
  return {
    orgUrl: 'https://dev.azure.com/synth-org',
    project: 'TrustLens Demo',
    apiVersion: '7.1',
    timeoutMs: 5000,
    ...overrides,
  };
}

function response(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body } as unknown as Response;
}

const PATCH: JsonPatchOp[] = [{ op: 'add', path: '/fields/System.Title', value: 'x' }];

test.describe('createAzureDevOpsClient — createWorkItem', () => {
  test('posts json-patch to the project work-items endpoint with the type and api-version', async () => {
    let url = '';
    let init: RequestInit = {};
    const client = createAzureDevOpsClient(config({ pat: PAT }), {
      fetchImpl: (async (u: string, i: RequestInit) => {
        url = u;
        init = i;
        return response({ id: 42, url: 'https://dev.azure.com/synth-org/_workitems/edit/42' });
      }) as unknown as typeof fetch,
    });
    const created = await client.createWorkItem('Issue', PATCH);
    expect(url).toBe(
      'https://dev.azure.com/synth-org/TrustLens%20Demo/_apis/wit/workitems/$Issue?api-version=7.1',
    );
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json-patch+json');
    expect(created).toEqual({ id: 42, url: 'https://dev.azure.com/synth-org/_workitems/edit/42' });
  });

  test('uses Basic auth built from the PAT', async () => {
    let auth = '';
    const client = createAzureDevOpsClient(config({ pat: PAT }), {
      fetchImpl: (async (_u: string, i: RequestInit) => {
        auth = (i.headers as Record<string, string>)['authorization'];
        return response({ id: 1 });
      }) as unknown as typeof fetch,
    });
    await client.createWorkItem('Issue', PATCH);
    expect(auth).toBe(`Basic ${Buffer.from(`:${PAT}`).toString('base64')}`);
  });

  test('uses a Bearer token when no PAT is configured', async () => {
    let auth = '';
    const client = createAzureDevOpsClient(config(), {
      getToken: async () => 'synth-token',
      fetchImpl: (async (_u: string, i: RequestInit) => {
        auth = (i.headers as Record<string, string>)['authorization'];
        return response({ id: 1 });
      }) as unknown as typeof fetch,
    });
    await client.createWorkItem('Issue', PATCH);
    expect(auth).toBe('Bearer synth-token');
  });

  test('throws without the PAT or response body on an HTTP error', async () => {
    const client = createAzureDevOpsClient(config({ pat: PAT }), {
      fetchImpl: (async () => response({ message: `secret ${PAT}` }, false, 403)) as unknown as typeof fetch,
    });
    let msg = '';
    await client.createWorkItem('Issue', PATCH).catch((e: Error) => (msg = e.message));
    expect(msg).toContain('HTTP 403');
    expect(msg).not.toContain(PAT);
  });

  test('throws when the create response omits an id', async () => {
    const client = createAzureDevOpsClient(config({ pat: PAT }), {
      fetchImpl: (async () => response({ url: 'x' })) as unknown as typeof fetch,
    });
    await expect(client.createWorkItem('Issue', PATCH)).rejects.toThrow(/work-item id/);
  });
});

test.describe('createAzureDevOpsClient — findWorkItemIdByCandidateId', () => {
  test('queries WIQL for the candidate tag and returns the first id', async () => {
    let body: { query?: string } = {};
    let url = '';
    const client = createAzureDevOpsClient(config({ pat: PAT }), {
      fetchImpl: (async (u: string, i: RequestInit) => {
        url = u;
        body = JSON.parse(i.body as string);
        return response({ workItems: [{ id: 7 }, { id: 9 }] });
      }) as unknown as typeof fetch,
    });
    const id = await client.findWorkItemIdByCandidateId('a'.repeat(64));
    expect(url).toContain('/_apis/wit/wiql?api-version=7.1');
    expect(body.query).toContain(`trustlens-candidate:${'a'.repeat(64)}`);
    expect(body.query).toContain('[System.Tags] CONTAINS');
    expect(id).toBe(7);
  });

  test('returns null when no work item matches', async () => {
    const client = createAzureDevOpsClient(config({ pat: PAT }), {
      fetchImpl: (async () => response({ workItems: [] })) as unknown as typeof fetch,
    });
    expect(await client.findWorkItemIdByCandidateId('b'.repeat(64))).toBeNull();
  });
});

test.describe('createAzureDevOpsClient — uploadAttachment', () => {
  test('posts octet-stream bytes to the attachments endpoint and returns the url', async () => {
    let url = '';
    let init: RequestInit = {};
    const client = createAzureDevOpsClient(config({ pat: PAT }), {
      fetchImpl: (async (u: string, i: RequestInit) => {
        url = u;
        init = i;
        return response({ id: 'att-1', url: 'https://dev.azure.com/synth-org/_apis/wit/attachments/att-1' });
      }) as unknown as typeof fetch,
    });
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const uploaded = await client.uploadAttachment('finding.png', bytes);
    expect(url).toBe(
      'https://dev.azure.com/synth-org/TrustLens%20Demo/_apis/wit/attachments?fileName=finding.png&api-version=7.1',
    );
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/octet-stream');
    expect(uploaded).toEqual({ id: 'att-1', url: 'https://dev.azure.com/synth-org/_apis/wit/attachments/att-1' });
  });

  test('throws when the upload response omits a url', async () => {
    const client = createAzureDevOpsClient(config({ pat: PAT }), {
      fetchImpl: (async () => response({ id: 'x' })) as unknown as typeof fetch,
    });
    await expect(client.uploadAttachment('f.png', new Uint8Array([0]))).rejects.toThrow(/url/);
  });
});
