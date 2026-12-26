import { ResourceGraphClient } from '@azure/arm-resourcegraph';
import { getCredential } from '../auth/credential.js';
import { env } from '../config/env.js';
import { ResourceRecord } from '../model/ResourceRecord.js';
import { withRetry } from '../util/retry.js';

const client = new ResourceGraphClient(getCredential());

/**
 * Runs a KQL query across the configured subscriptions and returns all rows,
 * transparently following `skipToken` pagination so hundreds/thousands of
 * resources are handled in a single call.
 *
 * See docs/04-resource-graph-queries.md and
 * https://learn.microsoft.com/azure/governance/resource-graph/concepts/work-with-data
 */
export async function queryResources(kql: string): Promise<ResourceRecord[]> {
  const results: ResourceRecord[] = [];
  let skipToken: string | undefined;

  do {
    const resp = await withRetry(() =>
      client.resources({
        subscriptions: env.subscriptionIds,
        query: kql,
        options: { resultFormat: 'objectArray', skipToken, top: 1000 },
      }),
    );

    const rows = (resp.data as ResourceRecord[]) ?? [];
    results.push(...rows);
    skipToken = resp.skipToken;
  } while (skipToken);

  return results;
}
