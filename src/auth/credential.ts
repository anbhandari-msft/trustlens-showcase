import { DefaultAzureCredential, TokenCredential } from '@azure/identity';

/**
 * Returns a credential for the Azure data plane (Resource Graph, ARM SDKs).
 *
 * DefaultAzureCredential resolves in order:
 *   - Environment (AZURE_CLIENT_ID / AZURE_CLIENT_SECRET / AZURE_TENANT_ID)
 *   - Managed identity (when running in Azure)
 *   - Azure CLI (`az login`) for local development
 *
 * See docs/03-authentication.md and
 * https://learn.microsoft.com/javascript/api/overview/azure/identity-readme
 */
let cached: TokenCredential | undefined;

export function getCredential(): TokenCredential {
  if (!cached) {
    cached = new DefaultAzureCredential();
  }
  return cached;
}
