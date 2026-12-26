# 01 — Architecture Decision: Discovery & Validation Approach

Status: **Accepted** · See also [adr/ADR-0001-arg-plus-playwright.md](adr/ADR-0001-arg-plus-playwright.md)

## Options considered

### Option A — Pure Playwright (UI-only)

Everything is driven through the portal DOM: log in, search, click into each
resource, read displayed values, screenshot.

```mermaid
flowchart LR
    A[Playwright] --> B[portal.azure.com]
    B --> C[Read DOM values]
    C --> D[Compare vs expected]
    D --> E[Screenshot + annotate]
    E --> F[Report]
```

### Option B — Azure SDK + Playwright hybrid

Use `@azure/arm-*` management SDK clients to fetch authoritative config per
resource type, then use Playwright only for visual evidence.

```mermaid
flowchart LR
    subgraph Data
      S[Azure ARM SDK clients] --> V[Validation engine]
    end
    subgraph Evidence
      P[Playwright] --> SC[Screenshot + annotate]
    end
    V --> R[Report]
    SC --> R
```

### Option C — Azure Resource Graph + Playwright hybrid (chosen)

Use Resource Graph (KQL over the `resources` table) for fast, cross-subscription
authoritative data; Playwright provides visual proof and annotation.

```mermaid
flowchart LR
    ARG[Azure Resource Graph<br/>KQL query] --> N[Normalize to internal model]
    N --> VE[Validation Engine<br/>rule evaluation]
    VE --> RES[Findings: pass/fail]
    RES --> PW[Playwright: navigate to deep link]
    PW --> ANN[Screenshot + highlight mismatches]
    RES --> REP[Reports: JSON / HTML / PDF]
    ANN --> REP
```

## Comparison

| Criteria | A: Pure Playwright | B: SDK + Playwright | C: Resource Graph + Playwright |
|---|---|---|---|
| Source of truth | Portal DOM (fragile) | Authoritative per-RP API | Authoritative, indexed |
| DOM coupling | Very high | Low | Low |
| Scale (100s–1000s) | Poor (serial UI nav) | Medium (per-resource calls, throttling) | Excellent (one KQL query, paginated) |
| Cross-subscription | Painful | Manual iteration | Native |
| Query flexibility | None | Limited | High (KQL project/join/filter) |
| Setup complexity | Low | High (many SDK packages) | Low (one client) |
| Data freshness | Real-time | Real-time | Near real-time (seconds) |
| Property coverage | Whatever UI shows | Deepest / complete | Broad; deep props may need SDK fallback |
| Visual evidence | Yes | Yes | Yes |
| Maintenance cost | High | Medium | Low |

## Decision

**Option C — Azure Resource Graph + Playwright**, with an optional per-resource-type
**SDK fallback adapter** for the rare deep property ARG does not project.

## Rationale

- **Authoritative data decoupled from portal DOM** → durable, low-maintenance checks.
- **Fast at scale** → one paginated query returns hundreds of resources.
- **Playwright's role shrinks** to navigation + evidence, so DOM changes rarely
  break validation logic (only annotation coordinates).
- **Separation of concerns**: validation correctness (ARG) is independent from
  evidence generation (Playwright).

## Consequences

- Some deep properties require a targeted SDK fallback (`src/validation/fallbacks/`).
- Resource Graph data has a small propagation delay vs a direct RP GET; acceptable
  for compliance reporting.
