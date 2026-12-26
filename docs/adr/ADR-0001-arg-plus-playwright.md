# ADR-0001 — Use Azure Resource Graph + Playwright

- Status: Accepted
- Date: 2026-07-18

## Context

We need to validate Azure resource configuration for compliance and produce
visual evidence. Three approaches were evaluated (see
[../01-architecture-decision.md](../01-architecture-decision.md)):

- **A. Pure Playwright** — read values from the portal DOM.
- **B. Azure SDK + Playwright** — authoritative data from per-RP ARM SDKs.
- **C. Azure Resource Graph + Playwright** — authoritative data from ARG (KQL).

Key forces: correctness must not depend on fragile portal DOM; the solution must
scale to hundreds/thousands of resources across subscriptions; long-term
maintenance cost must be low; visual evidence is a hard requirement.

## Decision

Adopt **Option C: Azure Resource Graph for validation data + Playwright for
evidence**, with an optional per-type SDK fallback adapter for the rare deep
property ARG does not project.

Guiding principle: **validate on data, prove on pixels.**

## Consequences

Positive:
- Validation correctness is decoupled from portal DOM → durable tests.
- One paginated KQL query scales across subscriptions.
- Playwright's surface shrinks to navigation + annotation.

Negative / risks:
- ARG has a small propagation delay vs a direct RP GET (acceptable for reporting).
- A few deep properties need an SDK fallback (see ADR-0004).

## Alternatives considered

- **A. Pure Playwright**: rejected — high DOM coupling, poor scale, high maintenance.
- **B. SDK + Playwright**: rejected as primary — more packages, per-resource calls
  and throttling, weaker cross-subscription querying. Retained as a targeted
  fallback only.
