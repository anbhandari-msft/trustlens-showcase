/**
 * Pure, dependency-free masking helpers. No `env`/browser imports, so they are
 * trivially unit-testable (see tests/mask.spec.ts) and safe to inline into an
 * in-page redaction script.
 *
 * Convention (style A): reveal the first `start` and last `end` characters,
 * replace every other alphanumeric with `*`, and preserve structural characters
 * (`-`, `@`, `.`) so the value's shape stays recognisable. A value is never
 * revealed in full — if `start + end >= length`, all alphanumerics are masked.
 */

export interface MaskOptions {
  start?: number;
  end?: number;
}

/** Regex sources (no flags) so they can be shipped into a browser context. */
export const GUID_SRC = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const EMAIL_SRC = '[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}';

const GUID_RE = new RegExp(GUID_SRC, 'gi');
const EMAIL_RE = new RegExp(EMAIL_SRC, 'gi');

/** Masks a single token per the style-A convention. */
export function maskString(value: string, { start = 8, end = 4 }: MaskOptions = {}): string {
  const n = value.length;
  if (n === 0) return value;
  const revealStart = Math.min(Math.max(start, 0), n);
  const revealEnd = Math.min(Math.max(end, 0), n);
  const revealAllowed = revealStart + revealEnd < n; // never reveal the whole value

  let out = '';
  for (let i = 0; i < n; i++) {
    const c = value[i];
    if (!/[0-9a-z]/i.test(c)) {
      out += c; // preserve structural characters
      continue;
    }
    const inWindow = i < revealStart || i >= n - revealEnd;
    out += inWindow && revealAllowed ? c : '*';
  }
  return out;
}

/**
 * Masks an email so the start of the local part and the domain shape stay
 * recognisable while the rest is hidden: reveal the first `EMAIL_LOCAL_REVEAL`
 * chars of the local part, the first char of the domain host, and keep the TLD.
 * e.g. `synthuser1985@example.com` → `synth********@e******.com`.
 */
export const EMAIL_LOCAL_REVEAL = 5;

export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return maskString(email, { start: 1, end: 0 });
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const maskedLocal = maskString(local, { start: EMAIL_LOCAL_REVEAL, end: 0 });
  const dot = domain.lastIndexOf('.');
  const maskedDomain =
    dot <= 0
      ? maskString(domain, { start: 1, end: 0 })
      : maskString(domain.slice(0, dot), { start: 1, end: 0 }) + domain.slice(dot);
  return `${maskedLocal}@${maskedDomain}`;
}

/**
 * Replaces every GUID/email occurrence *inside* a larger string. Emails keep the
 * local-part start + domain shape (see `maskEmail`); GUIDs use the style-A reveal.
 */
export function scrub(text: unknown, opts: MaskOptions = {}): string {
  return String(text ?? '')
    .replace(EMAIL_RE, (m) => maskEmail(m))
    .replace(GUID_RE, (m) => maskString(m, opts));
}
