import { BasePortalPage } from './BasePortalPage.js';

/**
 * Global search interactions. Deep-link navigation is preferred for the
 * validation pipeline; this exists for name-based discovery demos and for cases
 * where a resource id is not known ahead of time.
 */
export class GlobalSearch extends BasePortalPage {
  async searchResource(name: string): Promise<void> {
    const box = this.page
      .getByRole('button', { name: /Search resources, services, and docs/i })
      .or(this.page.getByPlaceholder(/Search resources, services, and docs/i))
      .first();
    await box.click();
    await this.page.keyboard.type(name);
    await this.page.waitForTimeout(1000); // allow search suggestions to populate
  }

  async openFirstResult(): Promise<void> {
    await this.page
      .getByRole('option')
      .first()
      .click();
    await this.waitForBladeLoaded();
  }
}
