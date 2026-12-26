import { getCredential } from '../../auth/credential.js';

/**
 * OPTIONAL SDK fallback adapter (Option "C with a pinch of B").
 *
 * Use only for deep properties that Azure Resource Graph does not project.
 * Resource Graph should remain the primary source; this is a targeted top-up.
 *
 * NOTE: requires `@azure/arm-storage` to be installed. It is intentionally left
 * out of package.json dependencies so the MVP stays lean — add it when needed:
 *   npm install @azure/arm-storage
 *
 * The package is therefore imported lazily via an indirect specifier: this keeps
 * the type-checker and a normal `npm install` from requiring it, and defers the
 * failure to the moment the adapter is actually invoked without the package.
 *
 * See docs/adr/ADR-0004-sdk-fallback-adapters.md
 */

/** Minimal shape of the `@azure/arm-storage` surface this adapter relies on. */
interface StorageAccountProperties {
  minimumTlsVersion?: string;
  allowSharedKeyAccess?: boolean;
  networkRuleSet?: unknown;
  encryption?: unknown;
}
interface ArmStorageModule {
  StorageManagementClient: new (
    credential: ReturnType<typeof getCredential>,
    subscriptionId: string,
  ) => {
    storageAccounts: {
      getProperties(
        resourceGroup: string,
        accountName: string,
      ): Promise<StorageAccountProperties>;
    };
  };
}

export async function getStorageDeepProperties(
  subscriptionId: string,
  resourceGroup: string,
  accountName: string,
): Promise<Record<string, unknown>> {
  // Indirect specifier: prevents static module resolution so the optional
  // dependency stays uninstalled by default (ADR-0004).
  const specifier = '@azure/arm-storage';
  const { StorageManagementClient } = (await import(specifier)) as ArmStorageModule;

  const client = new StorageManagementClient(getCredential(), subscriptionId);
  const account = await client.storageAccounts.getProperties(resourceGroup, accountName);
  return {
    minimumTlsVersion: account.minimumTlsVersion,
    allowSharedKeyAccess: account.allowSharedKeyAccess,
    networkRuleSet: account.networkRuleSet,
    encryption: account.encryption,
  };
}
