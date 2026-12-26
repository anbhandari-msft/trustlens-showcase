/** Minimal chat contract the enrichment stage depends on. */
export interface ChatClient {
  /**
   * Sends a system+user message pair and returns the raw assistant message
   * content (expected to be a JSON string). Throws on transport/HTTP/timeout
   * errors so the caller can record `unavailable`.
   */
  complete(system: string, user: string): Promise<string>;
}

export interface AzureOpenAiConfig {
  endpoint: string;
  deployment: string;
  apiVersion: string;
  apiKey?: string;
  reasoningEffort: string;
  timeoutMs: number;
}

/** Injectable dependencies so the client is unit-testable without live Azure. */
export interface AzureOpenAiDeps {
  /** Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Returns an AAD bearer token; only used when no apiKey is configured. */
  getToken?: () => Promise<string>;
}

/** Upper bound on tokens (reasoning + output) for gpt-5 reasoning models. */
const MAX_COMPLETION_TOKENS = 4000;

const AAD_SCOPE = 'https://cognitiveservices.azure.com/.default';

/**
 * Lazily acquires an AAD token via DefaultAzureCredential. Imported on demand so
 * unit tests that inject `getToken` or use an apiKey never load @azure/identity
 * or attempt real authentication.
 */
async function defaultGetToken(): Promise<string> {
  const { DefaultAzureCredential } = await import('@azure/identity');
  const cred = new DefaultAzureCredential();
  const token = await cred.getToken(AAD_SCOPE);
  if (!token?.token) throw new Error('Failed to acquire Azure AD token for Azure OpenAI.');
  return token.token;
}

/**
 * Creates an Azure OpenAI chat client backed by the deployment's REST endpoint
 * using native fetch (no SDK dependency). Targets reasoning models (gpt-5*):
 * uses `max_completion_tokens`, omits `temperature` (only the default is
 * supported), and requests a strict JSON object response.
 */
export function createAzureOpenAiClient(
  config: AzureOpenAiConfig,
  deps: AzureOpenAiDeps = {},
): ChatClient {
  const doFetch = deps.fetchImpl ?? fetch;
  const getToken = deps.getToken ?? defaultGetToken;

  const url =
    `${config.endpoint.replace(/\/+$/, '')}/openai/deployments/` +
    `${encodeURIComponent(config.deployment)}/chat/completions` +
    `?api-version=${encodeURIComponent(config.apiVersion)}`;

  return {
    async complete(system: string, user: string): Promise<string> {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (config.apiKey) {
        headers['api-key'] = config.apiKey;
      } else {
        headers['authorization'] = `Bearer ${await getToken()}`;
      }

      const body = JSON.stringify({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        response_format: { type: 'json_object' },
        max_completion_tokens: MAX_COMPLETION_TOKENS,
        reasoning_effort: config.reasoningEffort,
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.timeoutMs);
      let res: Response;
      try {
        res = await doFetch(url, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        });
      } catch (err) {
        // AbortError (timeout) and network errors surface here.
        throw new Error(`Azure OpenAI request failed: ${(err as Error).message}`);
      } finally {
        clearTimeout(timer);
      }

      if (!res.ok) {
        // Do not include the response body: it can echo request content.
        throw new Error(`Azure OpenAI returned HTTP ${res.status}.`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content || content.trim() === '') {
        throw new Error('Azure OpenAI returned an empty completion.');
      }
      return content;
    },
  };
}
