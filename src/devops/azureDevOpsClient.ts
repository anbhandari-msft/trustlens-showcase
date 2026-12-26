import { JsonPatchOp } from './workItemPayload.js';
import { CANDIDATE_TAG_PREFIX } from './workItemPayload.js';

/**
 * Minimal Azure DevOps work-item client used by the publish stage. Env-free and
 * dependency-injected (fetch + AAD token), so it is unit-testable without a live
 * organization, a PAT, or credentials. Native `fetch` only — no SDK dependency.
 *
 * Security: the PAT / bearer token and request/response bodies are NEVER logged
 * or embedded in thrown error messages. See
 * docs/08-reporting.md (Azure DevOps publishing).
 */

/** The subset of the created work item the stage needs. */
export interface CreatedWorkItem {
  id: number;
  url: string;
}

/** The subset of an uploaded attachment the stage needs to link it. */
export interface UploadedAttachment {
  id: string;
  url: string;
}

/** Contract the publish stage depends on (kept small for testability). */
export interface WorkItemClient {
  /** Creates a work item of `type` from a JSON Patch document. */
  createWorkItem(type: string, patch: JsonPatchOp[]): Promise<CreatedWorkItem>;
  /** Returns the id of an existing item tagged with this candidate, or null. */
  findWorkItemIdByCandidateId(candidateId: string): Promise<number | null>;
  /** Uploads raw bytes as an attachment and returns its reference URL. */
  uploadAttachment(fileName: string, data: Uint8Array): Promise<UploadedAttachment>;
}

export interface AzureDevOpsConfig {
  /** Organization URL, e.g. https://dev.azure.com/my-org. */
  orgUrl: string;
  /** Project name or id. */
  project: string;
  /** REST API version (e.g. 7.1). */
  apiVersion: string;
  /** Personal access token. When absent, an AAD bearer token is used. */
  pat?: string;
  /** Per-request timeout in ms. */
  timeoutMs: number;
}

export interface AzureDevOpsDeps {
  /** Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Returns an AAD bearer token; only used when no PAT is configured. */
  getToken?: () => Promise<string>;
}

/** AAD resource id for Azure DevOps (constant across all organizations). */
const ADO_AAD_SCOPE = '499b84ac-1321-427f-aa17-267ca6975798/.default';

/**
 * Lazily acquires an AAD token via DefaultAzureCredential. Imported on demand so
 * unit tests that inject `getToken` or use a PAT never load @azure/identity.
 */
async function defaultGetToken(): Promise<string> {
  const { DefaultAzureCredential } = await import('@azure/identity');
  const cred = new DefaultAzureCredential();
  const token = await cred.getToken(ADO_AAD_SCOPE);
  if (!token?.token) throw new Error('Failed to acquire Azure AD token for Azure DevOps.');
  return token.token;
}

/** Escapes a single quote for safe inclusion in a WIQL string literal. */
function wiqlEscape(value: string): string {
  return value.replace(/'/g, "''");
}

/**
 * Creates the work-item client. `deps` inject fetch / token acquisition so tests
 * are hermetic; production uses global fetch and a lazy DefaultAzureCredential.
 */
export function createAzureDevOpsClient(
  config: AzureDevOpsConfig,
  deps: AzureDevOpsDeps = {},
): WorkItemClient {
  const doFetch = deps.fetchImpl ?? fetch;
  const getToken = deps.getToken ?? defaultGetToken;
  const base = `${config.orgUrl.replace(/\/+$/, '')}/${encodeURIComponent(config.project)}`;

  async function authHeader(): Promise<string> {
    if (config.pat) {
      return `Basic ${Buffer.from(`:${config.pat}`).toString('base64')}`;
    }
    return `Bearer ${await getToken()}`;
  }

  async function send(url: string, contentType: string, body: BodyInit): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    let res: Response;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': contentType, authorization: await authHeader() },
        body,
        signal: controller.signal,
      });
    } catch (err) {
      // Do not include the request body: it can echo finding content.
      throw new Error(`Azure DevOps request failed: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      // Do not include the response body: it can echo request content/secrets.
      throw new Error(`Azure DevOps returned HTTP ${res.status}.`);
    }
    return res.json();
  }

  return {
    async createWorkItem(type: string, patch: JsonPatchOp[]): Promise<CreatedWorkItem> {
      const url =
        `${base}/_apis/wit/workitems/$${encodeURIComponent(type)}` +
        `?api-version=${encodeURIComponent(config.apiVersion)}`;
      const data = (await send(url, 'application/json-patch+json', JSON.stringify(patch))) as {
        id?: number;
        url?: string;
      };
      if (typeof data.id !== 'number') {
        throw new Error('Azure DevOps create response did not include a work-item id.');
      }
      return { id: data.id, url: data.url ?? `${base}/_workitems/edit/${data.id}` };
    },

    async findWorkItemIdByCandidateId(candidateId: string): Promise<number | null> {
      const tag = wiqlEscape(`${CANDIDATE_TAG_PREFIX}${candidateId}`);
      const url = `${base}/_apis/wit/wiql?api-version=${encodeURIComponent(config.apiVersion)}`;
      const query = `SELECT [System.Id] FROM WorkItems WHERE [System.Tags] CONTAINS '${tag}'`;
      const data = (await send(url, 'application/json', JSON.stringify({ query }))) as {
        workItems?: Array<{ id?: number }>;
      };
      const first = data.workItems?.[0]?.id;
      return typeof first === 'number' ? first : null;
    },

    async uploadAttachment(fileName: string, data: Uint8Array): Promise<UploadedAttachment> {
      const url =
        `${base}/_apis/wit/attachments` +
        `?fileName=${encodeURIComponent(fileName)}&api-version=${encodeURIComponent(config.apiVersion)}`;
      const res = (await send(url, 'application/octet-stream', data as unknown as BodyInit)) as {
        id?: string;
        url?: string;
      };
      if (!res.url) {
        throw new Error('Azure DevOps attachment upload did not return a url.');
      }
      return { id: res.id ?? '', url: res.url };
    },
  };
}
