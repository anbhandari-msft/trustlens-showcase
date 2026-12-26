/**
 * A flattened resource record as projected by a Resource Graph KQL query.
 * The indexed signature allows rule fields to reference projected properties
 * (e.g. `minTlsVersion`, `publicNetworkAccess`) without a rigid per-type type.
 */
export interface ResourceRecord {
  id: string;
  name: string;
  type?: string;
  resourceGroup: string;
  subscriptionId: string;
  tenantId?: string;
  location: string;
  tags?: Record<string, string>;
  [projectedField: string]: unknown;
}
