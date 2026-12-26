# ADR-0002 — Deep-link navigation instead of UI click-through

- Status: Accepted
- Date: 2026-07-18

## Context

For evidence capture, Playwright must reach each resource's blade in the portal.
Two navigation strategies exist:

1. Use global search + clicking through result lists per resource.
2. Navigate directly via a deep-link URL keyed on the resource id.

Search-based navigation depends on search suggestion timing and multiple DOM
selectors, which are brittle and slow at scale.

## Decision

Navigate directly using the resource-id deep link:

```
https://portal.azure.com/#@{tenantId}/resource{resourceId}/{blade}
```

## Consequences

Positive:
- Removes most DOM coupling from the navigation path.
- Deterministic and fast; no dependency on search UI timing.
- The only selectors that matter are for the value being highlighted.

Negative:
- Deep-link URL format is a portal convention that could change (low risk,
  isolated to `BasePortalPage.gotoResource`).

## Alternatives considered

- Global search click-through: retained only for name-based discovery demos
  (`GlobalSearch`), not used in the validation pipeline.
