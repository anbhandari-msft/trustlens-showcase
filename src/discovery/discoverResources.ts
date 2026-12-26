import { ResourceRecord } from '../model/ResourceRecord.js';

/** Runs a single KQL query and returns the projected resource rows. */
export type QueryRunner = (kql: string) => Promise<ResourceRecord[]>;

/**
 * Runs every discovery query and concatenates the results. Per-query failures
 * are isolated: one resource-type query failing (e.g. a malformed firewall
 * projection) logs a warning and is skipped so it cannot erase the results of
 * the other queries. A systemic failure — every query throwing — is surfaced by
 * rethrowing rather than silently emitting an empty report.
 *
 * The query runner is injected so this isolation logic is unit-testable without
 * Azure. See docs/09-error-handling.md.
 */
export async function discoverResources(
  queries: string[],
  run: QueryRunner,
): Promise<ResourceRecord[]> {
  const resources: ResourceRecord[] = [];
  const errors: Error[] = [];

  for (const query of queries) {
    try {
      resources.push(...(await run(query)));
    } catch (err) {
      const error = err as Error;
      errors.push(error);
      console.warn(`  WARNING: a discovery query failed and was skipped: ${error.message}`);
    }
  }

  if (queries.length > 0 && errors.length === queries.length) {
    throw errors[0];
  }

  return resources;
}
