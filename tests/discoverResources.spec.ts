import { test, expect } from '@playwright/test';
import { discoverResources } from '../src/discovery/discoverResources.js';
import type { ResourceRecord } from '../src/model/ResourceRecord.js';

/**
 * Behavioural unit tests for the multi-query discovery isolation logic. The
 * query runner is injected as a fake so we exercise the real
 * partial-failure / total-failure branches without Azure.
 */
function record(id: string): ResourceRecord {
  return { id, name: id, resourceGroup: 'rg', subscriptionId: 's', location: 'eastus' };
}

test.describe('discoverResources — failure isolation', () => {
  test('concatenates rows from every query in order', async () => {
    const run = async (q: string): Promise<ResourceRecord[]> => [record(q)];
    const result = await discoverResources(['q1', 'q2', 'q3'], run);
    expect(result.map((r) => r.id)).toEqual(['q1', 'q2', 'q3']);
  });

  test('a single failing query is skipped, others still return', async () => {
    const run = async (q: string): Promise<ResourceRecord[]> => {
      if (q === 'bad') throw new Error('malformed projection');
      return [record(q)];
    };
    const result = await discoverResources(['good1', 'bad', 'good2'], run);
    expect(result.map((r) => r.id)).toEqual(['good1', 'good2']);
  });

  test('when every query fails the first error is rethrown (no empty success report)', async () => {
    const run = async (q: string): Promise<ResourceRecord[]> => {
      throw new Error(`fail-${q}`);
    };
    await expect(discoverResources(['a', 'b'], run)).rejects.toThrow('fail-a');
  });

  test('an empty query list returns no resources and does not throw', async () => {
    const run = async (): Promise<ResourceRecord[]> => {
      throw new Error('should not run');
    };
    expect(await discoverResources([], run)).toEqual([]);
  });
});
