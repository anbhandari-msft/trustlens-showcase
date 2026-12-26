import { Page } from '@playwright/test';
import { env } from '../config/env.js';
import { isLoginUrl, PortalSignInError } from './signIn.js';

export { PortalSignInError } from './signIn.js';

/**
 * Base Page Object for the Azure Portal. Intentionally THIN: it only handles
 * navigation and screenshotting. Validation logic lives in src/validation.
 *
 * Navigation uses deep links keyed on the resource id, which removes most DOM
 * coupling from the navigation path. See docs/06-page-object-model.md.
 */
export class BasePortalPage {
  constructor(protected readonly page: Page) {}

  /**
   * Deep-links directly to a resource blade, bypassing UI click-through.
   * URL shape: https://portal.azure.com/#@{tenant}/resource{resourceId}/{blade}
   */
  async gotoResource(resourceId: string, blade = 'overview'): Promise<void> {
    const url = `https://portal.azure.com/#@${env.tenantId}/resource${resourceId}/${blade}`;
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
    await this.waitForBladeLoaded();
  }

  /**
   * Best-effort wait for a blade to settle. The portal is an iframe-heavy SPA,
   * so we (a) let the network go idle and (b) look for a blade heading in ANY
   * frame — but we never throw. A plain blade screenshot is far more useful as
   * evidence than an aborted capture, so callers can always proceed to shoot.
   */
  async waitForBladeLoaded(): Promise<void> {
    await this.page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
    await this.waitForHeadingInAnyFrame(15_000).catch(() => {});
    // Small settle so late-rendering blade content is painted before we shoot.
    await this.page.waitForTimeout(1_500);
  }

  /** Resolves once a heading is visible in the top frame or any child iframe. */
  private async waitForHeadingInAnyFrame(timeout: number): Promise<void> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      for (const frame of this.page.frames()) {
        const visible = await frame
          .locator('[role="heading"]')
          .first()
          .isVisible()
          .catch(() => false);
        if (visible) return;
      }
      await this.page.waitForTimeout(500);
    }
    throw new Error('No blade heading became visible in any frame.');
  }

  async screenshot(path: string): Promise<void> {
    await this.page.screenshot({ path, fullPage: false });
  }

  /**
   * Verifies the current page is a signed-in portal page, not a login redirect.
   * Throws {@link PortalSignInError} so callers can record a clear evidence
   * error instead of screenshotting a login form as "evidence."
   */
  assertSignedIn(signedInMarker = env.signedInUrlIncludes): void {
    const url = this.page.url();
    if (isLoginUrl(url) || !url.includes(signedInMarker)) {
      throw new PortalSignInError(url);
    }
  }

  /**
   * Navigates to the portal root and asserts a signed-in state. Used as a
   * cheap one-shot probe before a batch of captures, so an expired session
   * fails fast instead of producing N login-page screenshots.
   */
  async probeSignedIn(): Promise<void> {
    await this.page.goto('https://portal.azure.com/', { waitUntil: 'domcontentloaded' });
    await this.page
      .waitForLoadState('networkidle', { timeout: env.portalLoginTimeoutMs })
      .catch(() => {});
    this.assertSignedIn();
  }
}
