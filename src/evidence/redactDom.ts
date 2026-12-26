import { Page } from '@playwright/test';
import { GUID_SRC, EMAIL_SRC, MaskOptions } from '../util/mask.js';

/**
 * In-DOM redaction (agreed option B1): before screenshotting, replace every
 * GUID/email in the visible text of each frame with a masked, equal-length
 * string so the evidence image shows readable masked text (not black boxes) and
 * matches the report. Never throws — masking must not cost us the screenshot.
 *
 * The masking logic is re-implemented inline because it runs inside the browser
 * context; it mirrors src/util/mask.ts (structural chars preserved; emails use a
 * minimal first-char reveal).
 */
export async function redactFrames(page: Page, opts: MaskOptions = {}): Promise<void> {
  const start = opts.start ?? 8;
  const end = opts.end ?? 4;

  for (const frame of page.frames()) {
    await frame
      .evaluate(
        ({ start, end, guidSrc, emailSrc }) => {
          // tsx/esbuild `keepNames` wraps named inner functions with a `__name`
          // helper that does not exist in the browser context. Define a no-op
          // shim first so the transpiled code below runs instead of throwing
          // `ReferenceError: __name is not defined` (which the outer .catch
          // would silently swallow, leaving values un-redacted).
          const glob = globalThis as unknown as { __name?: (fn: unknown) => unknown };
          if (!glob.__name) glob.__name = (fn: unknown) => fn;

          const G = new RegExp(guidSrc, 'gi');
          const E = new RegExp(emailSrc, 'gi');

          const maskTok = (tok: string, s: number, e: number): string => {
            const n = tok.length;
            const rs = Math.min(Math.max(s, 0), n);
            const re = Math.min(Math.max(e, 0), n);
            const allow = rs + re < n;
            let out = '';
            for (let i = 0; i < n; i++) {
              const c = tok[i];
              if (!/[0-9a-z]/i.test(c)) {
                out += c;
                continue;
              }
              out += (i < rs || i >= n - re) && allow ? c : '*';
            }
            return out;
          };
          const maskEmail = (email: string): string => {
            const at = email.lastIndexOf('@');
            if (at <= 0) return maskTok(email, 1, 0);
            const local = email.slice(0, at);
            const domain = email.slice(at + 1);
            const mLocal = maskTok(local, 5, 0);
            const dot = domain.lastIndexOf('.');
            const mDomain =
              dot <= 0
                ? maskTok(domain, 1, 0)
                : maskTok(domain.slice(0, dot), 1, 0) + domain.slice(dot);
            return `${mLocal}@${mDomain}`;
          };
          const scrub = (t: string): string =>
            t
              .replace(E, (m) => maskEmail(m))
              .replace(G, (m) => maskTok(m, start, end));

          const root = document.body || document.documentElement;
          if (!root) return;
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          const targets: Text[] = [];
          let node: Node | null;
          while ((node = walker.nextNode())) {
            const v = node.nodeValue ?? '';
            G.lastIndex = 0;
            E.lastIndex = 0;
            if (G.test(v) || E.test(v)) targets.push(node as Text);
          }
          for (const tn of targets) tn.nodeValue = scrub(tn.nodeValue ?? '');

          // Some blades (e.g. Tags) render sensitive values inside editable
          // <input>/<textarea> elements, whose value is a property, not a text
          // node, so the TreeWalker above never sees it. Mask those too.
          const fields = root.querySelectorAll('input, textarea');
          for (const el of Array.from(fields)) {
            const field = el as HTMLInputElement | HTMLTextAreaElement;
            const val = field.value ?? '';
            G.lastIndex = 0;
            E.lastIndex = 0;
            if (G.test(val) || E.test(val)) field.value = scrub(val);
          }
        },
        { start, end, guidSrc: GUID_SRC, emailSrc: EMAIL_SRC },
      )
      .catch(() => {});
  }
}
