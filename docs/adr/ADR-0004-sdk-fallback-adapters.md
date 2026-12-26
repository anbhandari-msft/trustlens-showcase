# ADR-0004 — SDK fallback adapters for non-projectable properties

- Status: Accepted
- Date: 2026-07-18

## Context

Azure Resource Graph covers the large majority of compliance-relevant properties,
but a small number of deep or newly-added properties may not be projected into
ARG (or lag behind the resource provider).

## Decision

Allow **targeted, per-resource-type SDK fallback adapters** under
`src/validation/fallbacks/`. These call `@azure/arm-*` clients to fetch specific
deep properties. ARG remains the primary source; fallbacks are used only where
ARG cannot provide a value.

The relevant SDK package (e.g. `@azure/arm-storage`) is intentionally **not** a
default dependency, to keep the MVP lean; add it when a fallback is actually
needed.

## Consequences

Positive:
- Complete property coverage without abandoning the ARG-first architecture.
- Fallbacks are isolated and opt-in.

Negative:
- Fallbacks reintroduce per-resource API calls (and throttling) for those specific
  properties; use sparingly.
- Additional dependencies when enabled.

## Alternatives considered

- Switch entirely to SDK-based discovery (Option B): rejected — loses ARG's scale
  and cross-subscription querying for the sake of a few properties.
