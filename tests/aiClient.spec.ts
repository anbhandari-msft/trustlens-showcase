import { test, expect } from '@playwright/test';
import {
  createAzureOpenAiClient,
  type AzureOpenAiConfig,
} from '../src/ai/azureOpenAiClient.js';

/**
 * Unit tests for the Azure OpenAI client. Offline: fetch and the AAD token
 * provider are injected, so no live Azure, credentials, or env are required.
 * Targets reasoning models (gpt-5*): the request MUST use max_completion_tokens
 * and MUST NOT send temperature.
 */
function config(overrides: Partial<AzureOpenAiConfig> = {}): AzureOpenAiConfig {
  return {
    endpoint: 'https://synth-foundry.cognitiveservices.azure.com/',
    deployment: 'gpt-5-mini',
    apiVersion: '2025-04-01-preview',
    reasoningEffort: 'low',
    timeoutMs: 5000,
    ...overrides,
  };
}

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

function chatBody(content: string): unknown {
  return { choices: [{ message: { content } }] };
}

test.describe('createAzureOpenAiClient — request shape', () => {
  test('posts to the deployment chat endpoint with the api-version', async () => {
    let capturedUrl = '';
    const client = createAzureOpenAiClient(config(), {
      getToken: async () => 'synth-token',
      fetchImpl: (async (url: string) => {
        capturedUrl = url;
        return jsonResponse(chatBody('{"ok":true}'));
      }) as unknown as typeof fetch,
    });
    await client.complete('sys', 'user');
    expect(capturedUrl).toBe(
      'https://synth-foundry.cognitiveservices.azure.com/openai/deployments/gpt-5-mini/chat/completions?api-version=2025-04-01-preview',
    );
  });

  test('uses max_completion_tokens and omits temperature (reasoning model)', async () => {
    let capturedBody: Record<string, unknown> = {};
    const client = createAzureOpenAiClient(config(), {
      getToken: async () => 'synth-token',
      fetchImpl: (async (_url: string, init: RequestInit) => {
        capturedBody = JSON.parse(init.body as string);
        return jsonResponse(chatBody('{"ok":true}'));
      }) as unknown as typeof fetch,
    });
    await client.complete('sys', 'user');
    expect(capturedBody).toHaveProperty('max_completion_tokens');
    expect(capturedBody).not.toHaveProperty('temperature');
    expect(capturedBody).toHaveProperty('response_format', { type: 'json_object' });
    expect(capturedBody.reasoning_effort).toBe('low');
  });

  test('sends the api-key header when a key is configured (no bearer token)', async () => {
    let headers: Record<string, string> = {};
    let tokenCalled = false;
    const client = createAzureOpenAiClient(config({ apiKey: 'synth-key' }), {
      getToken: async () => {
        tokenCalled = true;
        return 'unused';
      },
      fetchImpl: (async (_url: string, init: RequestInit) => {
        headers = init.headers as Record<string, string>;
        return jsonResponse(chatBody('{"ok":true}'));
      }) as unknown as typeof fetch,
    });
    await client.complete('sys', 'user');
    expect(headers['api-key']).toBe('synth-key');
    expect(headers).not.toHaveProperty('authorization');
    expect(tokenCalled).toBe(false);
  });

  test('sends a bearer token when no api-key is configured', async () => {
    let headers: Record<string, string> = {};
    const client = createAzureOpenAiClient(config(), {
      getToken: async () => 'synth-token',
      fetchImpl: (async (_url: string, init: RequestInit) => {
        headers = init.headers as Record<string, string>;
        return jsonResponse(chatBody('{"ok":true}'));
      }) as unknown as typeof fetch,
    });
    await client.complete('sys', 'user');
    expect(headers['authorization']).toBe('Bearer synth-token');
    expect(headers).not.toHaveProperty('api-key');
  });
});

test.describe('createAzureOpenAiClient — responses and errors', () => {
  test('returns the assistant message content on success', async () => {
    const client = createAzureOpenAiClient(config(), {
      getToken: async () => 'synth-token',
      fetchImpl: (async () => jsonResponse(chatBody('{"explanation":"x"}'))) as unknown as typeof fetch,
    });
    expect(await client.complete('sys', 'user')).toBe('{"explanation":"x"}');
  });

  test('throws on a non-ok HTTP status without echoing the body', async () => {
    const client = createAzureOpenAiClient(config(), {
      getToken: async () => 'synth-token',
      fetchImpl: (async () => jsonResponse({ error: 'secret detail' }, false, 429)) as unknown as typeof fetch,
    });
    await expect(client.complete('sys', 'user')).rejects.toThrow('HTTP 429');
    await expect(client.complete('sys', 'user')).rejects.not.toThrow(/secret detail/);
  });

  test('throws on an empty completion', async () => {
    const client = createAzureOpenAiClient(config(), {
      getToken: async () => 'synth-token',
      fetchImpl: (async () => jsonResponse(chatBody(''))) as unknown as typeof fetch,
    });
    await expect(client.complete('sys', 'user')).rejects.toThrow('empty completion');
  });

  test('wraps transport/timeout errors', async () => {
    const client = createAzureOpenAiClient(config(), {
      getToken: async () => 'synth-token',
      fetchImpl: (async () => {
        throw new Error('aborted');
      }) as unknown as typeof fetch,
    });
    await expect(client.complete('sys', 'user')).rejects.toThrow('Azure OpenAI request failed');
  });
});
