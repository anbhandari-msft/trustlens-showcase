import { Locator } from '@playwright/test';
import { ResourceOverviewPage } from './ResourceOverviewPage.js';

/**
 * Storage-account-specific blades. Extends the generic overview page with
 * navigation helpers for the configuration and networking blades where the
 * TLS and public-access properties are shown.
 */
export class StorageAccountPage extends ResourceOverviewPage {
  async openConfigurationBlade(resourceId: string): Promise<void> {
    await this.gotoResource(resourceId, 'configuration');
  }

  async openNetworkingBlade(resourceId: string): Promise<void> {
    await this.gotoResource(resourceId, 'networking');
  }

  locateMinTlsVersion(value: string): Locator {
    return this.locateValueByText(value);
  }

  locatePublicNetworkAccess(value: string): Locator {
    return this.locateValueByText(value);
  }
}
