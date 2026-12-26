# 05 — Rule Authoring Guide

Compliance checks are authored as **data**, not code. Rules live in
`rules/*.rule.json` and are validated against
[schemas/compliance-rule.schema.json](schemas/compliance-rule.schema.json).

## Rule shape

```json
{
  "id": "STG-TLS-001",
  "description": "Minimum TLS version must be 1.2",
  "appliesToType": "microsoft.storage/storageAccounts",
  "field": "minTlsVersion",
  "operator": "eq",
  "expected": "TLS1_2",
  "bladePath": "configuration",
  "uiLabel": "Minimum TLS version"
}
```

| Field | Required | Purpose |
|---|---|---|
| `id` | ✓ | Stable identifier (`^[A-Z0-9-]+$`), shown in reports. |
| `description` | ✓ | Human-readable; used in reports + annotations. |
| `appliesToType` | ✓ | ARM type, or `*` for all resource types. |
| `field` | ✓ | Projected field name; supports dotted tag paths (`tags.owner`). |
| `operator` | ✓ | One of `eq`, `neq`, `gte`, `lte`, `in`, `exists`, `regex`. |
| `expected` | conditional | Required for all operators except `exists`. |
| `bladePath` | — | Portal blade to deep-link into for evidence. |
| `uiLabel` | — | Visible label/value to locate + highlight. |
| `controlMappings` | — | Selected compliance controls this rule maps to (see below). |

## Control mappings

A rule may declare `controlMappings` linking it to selected compliance controls.
These are **deterministic, authored metadata**: they appear in the JSON report
and in a **Controls** column in the HTML/PDF report, but they **never** affect a
finding's `pass`/`fail` verdict.

```json
{
  "id": "STG-TLS-001",
  "description": "Minimum TLS version must be 1.2",
  "appliesToType": "microsoft.storage/storageAccounts",
  "field": "minTlsVersion",
  "operator": "eq",
  "expected": "TLS1_2",
  "controlMappings": [
    {
      "framework": "HITRUST",
      "controlId": "<approved-control-id>",
      "title": "<approved-short-title>",
      "rationale": "<project-authored mapping rationale>"
    }
  ]
}
```

| Field | Required | Purpose |
|---|---|---|
| `framework` | ✓ | Control framework, e.g. `HITRUST`. |
| `controlId` | ✓ | Approved control identifier from an authorized source. |
| `title` | ✓ | Approved short control title. |
| `rationale` | ✓ | Project-authored reason this rule maps to the control. |

Use only approved control IDs and short titles plus a project-authored
rationale. **Do not** copy licensed or confidential control text into rule
files. Describe coverage as **"mapped to selected HITRUST controls"** or
**"HITRUST-aligned"** — never "HITRUST certified". A compliance SME should
validate each mapping.

## Operators

| Operator | Semantics | `expected` type |
|---|---|---|
| `eq` | strict equality | any |
| `neq` | strict inequality | any |
| `gte` | numeric `actual >= expected` | number |
| `lte` | numeric `actual <= expected` | number |
| `in` | `expected` array includes `actual` | array |
| `exists` | value is present and non-empty | (omit) |
| `regex` | `expected` regex matches `String(actual)` | string |

Implementation: [../src/rules/operators.ts](../src/rules/operators.ts).

## Field resolution

`field` is resolved against the projected `ResourceRecord`. Dotted paths traverse
nested objects — most commonly tags: `tags.owner`, `tags.environment`.

## Adding a rule

1. Add or edit a file in `rules/` (group by theme, e.g. `networking.rule.json`).
2. Ensure the referenced `field` is projected by a query in
   [04-resource-graph-queries.md](04-resource-graph-queries.md).
3. Run `npm test` — the data-path test evaluates every rule.

## Validating rule files

Validate against the JSON Schema (e.g. with any Draft-07 validator / editor
integration):

```
docs/schemas/compliance-rule.schema.json
```

## Good practice

- Keep rule IDs stable — they appear in historical audit reports.
- One assertion per rule (single `field`/`operator`) for clear evidence.
- Prefer explicit `expected` values matching the ARG-cast type (e.g. boolean
  `true`, not string `"true"`).
- Rules compare **one scalar field per resource**; the resolver does not iterate
  arrays. For array-based checks (e.g. "any NSG rule allows the Internet to
  RDP"), flatten the array to a scalar verdict field in the KQL query and have
  the rule assert that scalar. See the NSG/Firewall queries in
  [04-resource-graph-queries.md](04-resource-graph-queries.md).

## Rule sets

| File | Type | Rules |
|---|---|---|
| `storage-tls.rule.json` | Storage | `STG-TLS-001`, `STG-HTTPS-002` |
| `networking.rule.json` | Storage | `STG-NET-001..003` |
| `tags.rule.json` | Storage | tag ownership checks |
| `subscription.rule.json` | Subscription | subscription-scope checks |
| `nsg.rule.json` | Network Security Group | `NSG-INB-001`, `NSG-INB-002`, `NSG-OUT-001` |
| `azure-firewall.rule.json` | Azure Firewall | `FW-TI-001`, `FW-NET-001` |
| `key-vault.rule.json` | Key Vault | `KV-NET-001`, `KV-NET-002`, `KV-DEL-001`, `KV-PURGE-001`, `KV-RBAC-001` |
