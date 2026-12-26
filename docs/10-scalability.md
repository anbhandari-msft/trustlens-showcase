# 10 — Scalability

Target: validate **hundreds to thousands** of Azure resources per run.

## Where the cost is

```mermaid
flowchart TB
    ARG[Single ARG query<br/>all subs, paginated] --> V[Parallel in-memory validation]
    V --> F{Failures?}
    F -- yes --> Pool[Browser worker pool<br/>p-limit concurrency]
    Pool --> E[Evidence PNGs]
    F -- no --> Skip[No evidence needed]
    E --> R[Aggregate report]
    Skip --> R
```

| Phase | Cost profile | Notes |
|---|---|---|
| Discovery | O(1) queries | One paginated KQL query, not O(n) UI clicks. |
| Validation | CPU-bound, fast | Pure/in-memory; trivially parallel. |
| **Evidence** | **Bottleneck** | Browser-driven; the thing to optimize. |
| Reporting | Cheap | Serialize + render once. |

## Levers

- **Only screenshot failures** (default `EVIDENCE_MODE=failures`). Most resources
  pass, so evidence volume is a fraction of total.
- **Worker pool**: `p-limit` bounds concurrent browser contexts
  (`EVIDENCE_CONCURRENCY`, default 2). One browser, many contexts/pages.
- **Respect portal limits**: keep concurrency modest; back off on throttling.
- **Batch by blade/type** to reduce navigation churn.
- **Sharding**: partition by subscription or resource group across CI jobs.
- **Incremental runs**: hash resource config; only re-capture evidence when a
  resource's config changes.
- **Config-driven phases**: `EVIDENCE_MODE=none` for fast hourly data-only sweeps,
  full-evidence runs daily.

## Concurrency implementation

Evidence capture uses `p-limit` in
[../src/orchestrator/runCompliance.ts](../src/orchestrator/runCompliance.ts):

```ts
const limit = pLimit(env.evidenceConcurrency);
await Promise.all(findings.map(f => limit(async () => { /* capture */ })));
```

## Rough scaling model

- Discovery: seconds for thousands of resources (single query + paging).
- Validation: milliseconds for thousands of findings.
- Evidence: ~(failures ÷ concurrency) × per-screenshot time. Tuning
  `EVIDENCE_CONCURRENCY` and `EVIDENCE_MODE` controls total runtime.

## Cost/time controls

Run tiers:

| Tier | Frequency | Mode | Purpose |
|---|---|---|---|
| Data sweep | Hourly | `none` | Fast pass/fail signal, CI gate. |
| Evidence run | Daily | `failures` | Visual proof of gaps. |
| Full evidence | On demand | `all` | Complete audit pack. |
