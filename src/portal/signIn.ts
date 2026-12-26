/**
 * Pure, dependency-free sign-in helpers. Kept free of config/browser imports so
 * they are trivially unit-testable (see tests/signin.spec.ts) and can be reused
 * anywhere a URL needs classifying.
 */

/** Thrown when the portal is not in a signed-in state (expired/invalid session). */
export class PortalSignInError extends Error {
  constructor(url: string) {
    super(
      `Portal is not signed in (landed on ${url}). ` +
        `The saved session is missing or expired — run \`npm run auth:capture\` to refresh it.`,
    );
    this.name = 'PortalSignInError';
  }
}

/**
 * Does this URL belong to a Microsoft sign-in / auth flow rather than the portal
 * itself? Side-effect free so it is unit-testable without a browser.
 */
export function isLoginUrl(url: string): boolean {
  return /login\.(microsoftonline|live|windows)\.(com|net)|\/oauth2\/|\/common\/oauth2|logout/i.test(
    url,
  );
}
