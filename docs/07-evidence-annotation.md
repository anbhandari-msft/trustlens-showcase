# 07 — Evidence & Annotation

Evidence is a portal screenshot with the **mismatched value highlighted**.

Implementation: [../src/evidence/annotate.ts](../src/evidence/annotate.ts) and
[../src/evidence/screenshot.ts](../src/evidence/screenshot.ts).

## Approach: DOM overlay (preferred)

Before screenshotting, we inject a red outline + label around the located value
via `locator.evaluate`, capture, then remove the overlay.

```mermaid
flowchart LR
    L[Locate value by text] --> S[Inject overlay box + label]
    S --> C[page.screenshot]
    C --> R[Remove overlay]
```

Why DOM overlay over pixel-coordinate math:

- Resilient to layout, zoom, and scroll changes.
- No fragile absolute coordinates to maintain.
- The annotation label carries the expected-vs-actual message inline.

## Fallback

If the specific value can't be located (portal label changed, value rendered
differently), the pipeline captures a **full-blade screenshot** without a
highlight and flags it, rather than failing. See
[09-error-handling.md](09-error-handling.md).

## Alternative: post-render compositing

For pixel-perfect artifacts (blurring subscription ids, legends, watermarks),
composite over the captured PNG with an image library (e.g. `sharp`/`jimp`).
Not required for the MVP; DOM overlay is faster to build and maintain.

## Naming convention

```
output/evidence/{resourceName}-{ruleId}.png
```

This keeps evidence deterministically linked to the finding in the report.

## Redaction

Sensitive identifiers (subscription ids, tenant ids, and emails found in tags)
are masked **in-DOM before the screenshot** — the agreed "readable masked text"
approach (not black boxes). `src/evidence/redactDom.ts` `redactFrames(page)`
walks the text nodes **and** `input`/`textarea` values of **every frame** (portal
blade content lives in child iframes) and rewrites any GUID/email match with an
equal-length masked string via `src/util/mask.ts` (so layout does not reflow).
It runs after the blade settles and before `highlightAndCapture`/`captureBlade`,
gated on `MASK_SENSITIVE` + `MASK_IN_EVIDENCE`. The annotation label we draw is
built from the **masked** `expected`/`actual` too. Result: e.g. the Overview
blade shows `11111111-****-****-****-********5555`. See
[11-security-compliance.md](11-security-compliance.md).

> Note: functions shipped into `frame.evaluate` must define a `__name` no-op shim
> first — tsx/esbuild `keepNames` wraps named inner functions with `__name`, which
> is undefined in the browser and otherwise throws silently.
