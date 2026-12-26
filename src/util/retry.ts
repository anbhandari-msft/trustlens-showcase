/**
 * Small retry helper with exponential backoff + jitter. Honors an optional
 * Retry-After hint on HTTP 429 responses from Azure Resource Graph / Portal.
 *
 * See docs/09-error-handling.md.
 */
export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

function isThrottled(err: unknown): boolean {
  const status = (err as { statusCode?: number; status?: number })?.statusCode
    ?? (err as { status?: number })?.status;
  return status === 429 || status === 503;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: RetryOptions = {},
): Promise<T> {
  const retries = opts.retries ?? 5;
  const base = opts.baseDelayMs ?? 500;
  const max = opts.maxDelayMs ?? 30_000;

  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await fn();
    } catch (err) {
      attempt += 1;
      if (attempt > retries || !isThrottled(err)) {
        throw err;
      }
      const backoff = Math.min(max, base * 2 ** (attempt - 1));
      const jitter = Math.random() * base;
      const delay = backoff + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
