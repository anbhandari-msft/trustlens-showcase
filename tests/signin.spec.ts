import { test, expect } from '@playwright/test';
import { isLoginUrl } from '../src/portal/signIn.js';

/**
 * Pure unit tests for sign-in URL detection. No env/browser/Azure dependency,
 * so they are fast and CI-safe. They lock in the classification used to decide
 * whether the portal produced real evidence or bounced to a login page.
 */
test.describe('isLoginUrl — Microsoft auth-flow detection', () => {
  test('flags Microsoft sign-in domains as login URLs', () => {
    expect(isLoginUrl('https://login.microsoftonline.com/common/oauth2/authorize')).toBe(true);
    expect(isLoginUrl('https://login.live.com/oauth20_authorize.srf')).toBe(true);
    expect(isLoginUrl('https://login.windows.net/tenant/oauth2/token')).toBe(true);
  });

  test('flags oauth2 and logout paths', () => {
    expect(isLoginUrl('https://portal.azure.com/oauth2/logout')).toBe(true);
    expect(isLoginUrl('https://example.com/common/oauth2/v2.0/authorize')).toBe(true);
  });

  test('does not flag a signed-in portal URL', () => {
    expect(isLoginUrl('https://portal.azure.com/#home')).toBe(false);
    expect(
      isLoginUrl(
        'https://portal.azure.com/#@tenant/resource/subscriptions/abc/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/sa/configuration',
      ),
    ).toBe(false);
  });

  test('is case-insensitive', () => {
    expect(isLoginUrl('https://LOGIN.MICROSOFTONLINE.COM/authorize')).toBe(true);
  });
});
