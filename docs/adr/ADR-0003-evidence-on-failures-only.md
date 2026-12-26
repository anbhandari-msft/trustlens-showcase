# ADR-0003 — Generate evidence for failures only (configurable)

- Status: Accepted
- Date: 2026-07-18

## Context

Evidence capture is browser-driven and is the runtime bottleneck. In a typical
estate, most resources pass, so capturing a screenshot for every check is
expensive and mostly redundant.

## Decision

Default `EVIDENCE_MODE=failures`: capture annotated evidence only for failing
findings. Provide `all` and `none` modes for full audit packs and fast data-only
sweeps respectively.

## Consequences

Positive:
- Evidence volume scales with failures, not total resources.
- Enables tiered runs: hourly data sweeps (`none`), daily evidence
  (`failures`), on-demand full packs (`all`). See [../10-scalability.md](../10-scalability.md).

Negative:
- A fully-compliant run produces no screenshots by default; use `all` when an
  auditor requires proof of passing controls too.

## Alternatives considered

- Always capture everything: rejected as default due to cost; available via
  `EVIDENCE_MODE=all`.
