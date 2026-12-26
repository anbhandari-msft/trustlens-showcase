import { BasePortalPage } from './BasePortalPage.js';

/**
 * The portal landing page. Used mainly to confirm an authenticated session and
 * as an entry point for global search flows.
 */
export class PortalHomePage extends BasePortalPage {
  async open(): Promise<void> {
    await this.page.goto('https://portal.azure.com', { waitUntil: 'domcontentloaded' });
    await this.waitForBladeLoaded();
  }

  searchBox() {
    return this.page
      .getByRole('button', { name: /Search resources, services, and docs/i })
      .or(this.page.getByPlaceholder(/Search resources, services, and docs/i))
      .first();
  }

  async search(term: string): Promise<void> {
    const box = this.searchBox();
    await box.click();
    await this.page.keyboard.type(term);
  }
}
