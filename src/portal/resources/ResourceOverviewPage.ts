import { Locator } from '@playwright/test';
import { BasePortalPage } from '../BasePortalPage.js';

/**
 * Generic resource overview blade. Provides property location by visible label,
 * used by the annotation step to highlight a specific value.
 */
export class ResourceOverviewPage extends BasePortalPage {
  async getResourceTitle(): Promise<string> {
    return (await this.page.locator('[role="heading"]').first().textContent())?.trim() ?? '';
  }

  /**
   * Best-effort location of a labelled property value in the blade. Returns a
   * locator for the value text; callers should handle the not-found case.
   */
  locateValueByText(value: string): Locator {
    return this.page.getByText(value, { exact: false }).first();
  }
}
