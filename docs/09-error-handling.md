# 09 — Error Handling Strategy

Layered and **fail-soft per resource**: one bad resource never aborts the run.

## Failure taxonomy

| Layer | Failure | Handling |
|---|---|---|
| **Auth (data)** | `CredentialUnavailableError` / `AuthenticationError` | Fail fast with remediation message (run `az login` / set SP env vars). |
| **Auth (portal)** | Expired `storageState` (redirect to login) | Detect + instruct re-run of `npm run auth:capture`. |
| **Discovery** | HTTP 429 / 503 throttling | Exponential backoff + jitter ([../src/util/retry.ts](../src/util/retry.ts)). |
| **Discovery** | Empty result set | Valid "no resources in scope" — not an error. |
| **Validation** | Missing projected field | Record as `fail` with `actual: null` — never throw. |
| **Evidence** | Navigation/screenshot error | try/catch per finding; record `evidenceError`, continue. |
| **Evidence** | Value locator not found | Capture full-blade fallback screenshot, flag annotation-skipped. |
| **Reporting** | Crash mid-run | Always write partial results already collected. |

## Retry with backoff

Throttling (429/503) is retried with exponential backoff + jitter:

```ts
await withRetry(() => client.resources(request));
```

See [../src/util/retry.ts](../src/util/retry.ts).

## Per-resource isolation

`validateResource` maps each rule to a `Finding` and swallows missing-field cases
as failures. Evidence capture wraps each finding in try/catch so a single portal
hiccup can't fail the whole batch:

```ts
try {
  await portal.gotoResource(...);
  await highlightAndCapture(...);
} catch (err) {
  finding.evidenceError = (err as Error).message;
}
```

## Observability

- Structured, per-resource logging with a correlation id (resource id).
- End-of-run summary: totals, failures, and any `evidenceError` counts.
- Playwright traces retained on failure (`trace: 'retain-on-failure'`).

## Principle

> Prefer a **complete report with annotated gaps** over a hard failure. Auditors
> need to see what could and could not be verified.
