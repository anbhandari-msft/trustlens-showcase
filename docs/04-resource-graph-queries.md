# 04 — Resource Graph Queries

Azure Resource Graph is queried with a subset of KQL. Each query **projects raw
resource properties into the flat field names** that rules reference.

Query catalog: [../src/discovery/queries.ts](../src/discovery/queries.ts)
Client + pagination: [../src/discovery/resourceGraphClient.ts](../src/discovery/resourceGraphClient.ts)

## Storage compliance query

```kusto
resources
| where type =~ 'microsoft.storage/storageAccounts'
| project
    id,
    name,
    type,
    resourceGroup,
    subscriptionId,
    location,
    tags,
    minTlsVersion       = tostring(properties.minimumTlsVersion),
    supportsHttpsOnly   = tobool(properties.supportsHttpsTrafficOnly),
    publicNetworkAccess = tostring(properties.publicNetworkAccess),
    defaultNetworkAction= tostring(properties.networkAcls.defaultAction),
    allowBlobPublicAccess = tobool(properties.allowBlobPublicAccess)
```

## Scoping a run to specific resources

By default the query returns **every** storage account in the configured
subscriptions. A run can be narrowed with optional env vars, which
`buildStorageQuery()` composes into a **server-side** `where` clause (so
pagination is preserved — never filter in memory):

| Env var | KQL added |
|---|---|
| `AZURE_RESOURCE_GROUPS=rg-a,rg-b` | `\| where resourceGroup in~ ('rg-a', 'rg-b')` |
| `AZURE_RESOURCE_NAMES=stg1,stg2` | `\| where name in~ ('stg1', 'stg2')` |
| `AZURE_RESOURCE_ID=/subscriptions/.../storageAccounts/stg1` | `\| where id =~ '<id>'` |

- Groups and names are **ANDed** together. An explicit `AZURE_RESOURCE_ID` takes
  precedence and is the only filter applied.
- Matching is case-insensitive (`in~` / `=~`).
- Values are quote-rejected before interpolation as a KQL injection guard
  (resource-group / account names and ids never contain quotes).

## Property → field mapping

| Rule field | ARG source | Used by rule |
|---|---|---|
| `minTlsVersion` | `properties.minimumTlsVersion` | `STG-TLS-001` |
| `supportsHttpsOnly` | `properties.supportsHttpsTrafficOnly` | `STG-HTTPS-002` |
| `publicNetworkAccess` | `properties.publicNetworkAccess` | `STG-NET-001` |
| `defaultNetworkAction` | `properties.networkAcls.defaultAction` | `STG-NET-002` |
| `allowBlobPublicAccess` | `properties.allowBlobPublicAccess` | `STG-NET-003` |
| `tags.owner` | `tags` | `STG-TAG-001` |

## Pagination

Resource Graph pages large result sets with a `skipToken`. The client loops until
the token is empty, so callers get the full set regardless of size:

```ts
do {
  const resp = await client.resources({ subscriptions, query, options: { skipToken, top: 1000 } });
  results.push(...resp.data);
  skipToken = resp.skipToken;
} while (skipToken);
```

## Adding a new resource type

Discovery runs **one query per resource type** and concatenates the rows.
`complianceQueries(selection)` returns that ordered set, and
`discoverResources()` executes each independently so one type's query failing
can never erase the others' results (see
[09-error-handling.md](09-error-handling.md)).

1. Add a new exported query string in `queries.ts`, projecting the properties you
   need to flat, **scalar** field names. Array reasoning (e.g. "any rule allows
   *→*") must be flattened in KQL — rules compare one scalar per resource and do
   not iterate arrays. **ARG's KQL subset does not support `mv-apply`**, so use
   `mv-expand` + `summarize … by id` in a subquery `join`ed back to the base
   projection (see the NSG/Firewall queries below).
2. Add a `build<Type>Query()` wrapper that calls the shared `applySelection()`
   composer (so scoping + the injection guard behave identically) and append it
   to `complianceQueries()`.
3. Reference the projected fields from `rules/*.rule.json`.

## Network Security Group compliance query

Custom inbound/outbound security rules (`properties.securityRules`) are flattened
to scalar verdict fields. The built-in `properties.defaultSecurityRules` (e.g.
`AllowVnetInBound`, `DenyAllOutBound`) are **deliberately excluded** — they are
Azure-managed and would produce false positives.

`mv-expand` drops resources whose array is empty, so a one-element sentinel
(`iff(array_length(...)==0, dynamic([dynamic({})]), ...)`) preserves NSGs with no
custom rules. Booleans come back from ARG as `1`/`0`, which the operator layer
tolerates.

```kusto
resources
| where type =~ 'microsoft.network/networkSecurityGroups'
| project id, name, type, resourceGroup, subscriptionId, tenantId, location, tags
| join kind=leftouter (
    resources
    | where type =~ 'microsoft.network/networkSecurityGroups'
    | mv-expand _rule = iff(array_length(...)==0, dynamic([dynamic({})]), properties.securityRules)
    // handle singular + plural source/destination prefixes and destinationPortRange(s)
    | mv-expand _port = ...
    | summarize
        _openMgmt = countif(...) > 0,   // inbound Allow from Internet to 22/3389
        _anyIn    = countif(...) > 0,   // inbound  Allow *→*:*
        _anyOut   = countif(...) > 0    // outbound Allow *→*:*
      by id
  ) on id
| project id, name, ..., openManagementPorts = coalesce(_openMgmt, false), ...
```

| Rule field | Meaning | Used by rule |
|---|---|---|
| `openManagementPorts` | Inbound Allow from Internet to SSH/RDP (22/3389) | `NSG-INB-001` |
| `anyAnyInboundAllow` | Inbound Allow any→any:any | `NSG-INB-002` |
| `anyAnyOutboundAllow` | Outbound Allow any→any:any | `NSG-OUT-001` |

## Azure Firewall compliance query

`threatIntelMode` is a direct scalar; `anyAnyNetworkAllow` flattens
`networkRuleCollections[].properties.rules[]` with nested `mv-expand` +
`summarize by id`, joined back to the base projection (same no-`mv-apply`
pattern as the NSG query).

```kusto
resources
| where type =~ 'microsoft.network/azureFirewalls'
| project id, name, ..., threatIntelMode = tostring(properties.threatIntelMode)
| join kind=leftouter (
    resources
    | where type =~ 'microsoft.network/azureFirewalls'
    | mv-expand _coll = iff(array_length(...)==0, dynamic([dynamic({})]), properties.networkRuleCollections)
    | mv-expand _r = iff(array_length(...)==0, dynamic([dynamic({})]), _coll.properties.rules)
    | summarize _hit = countif(...) > 0 by id   // any network rule allows *→*:*
  ) on id
| project id, name, ..., threatIntelMode, anyAnyNetworkAllow = coalesce(_hit, false)
```

| Rule field | Meaning | Used by rule |
|---|---|---|
| `threatIntelMode` | `properties.threatIntelMode` (Alert / Deny / Off) | `FW-TI-001` |
| `anyAnyNetworkAllow` | A network rule collection Allows any→any:any | `FW-NET-001` |

> The NSG and Firewall KQL do non-trivial array flattening. Offline specs assert
> the **query shape** only; the aggregation semantics are validated on the live
> Azure data path (see [tests.instructions.md](../.github/instructions/tests.instructions.md)).

## Key Vault compliance query

Every Key Vault field is a direct scalar property, so no array flattening
(`mv-expand`/`join`) is required. Nullable "protection" properties (e.g.
`enablePurgeProtection`, `publicNetworkAccess`) project as null when unset; the
rules use `eq`, so an unset property correctly evaluates to a failing finding.

```kusto
resources
| where type =~ 'microsoft.keyvault/vaults'
| project
    id, name, type, resourceGroup, subscriptionId, tenantId, location, tags,
    publicNetworkAccess = tostring(properties.publicNetworkAccess),
    defaultNetworkAction = tostring(properties.networkAcls.defaultAction),
    softDeleteEnabled = tobool(properties.enableSoftDelete),
    softDeleteRetentionDays = toint(properties.softDeleteRetentionInDays),
    purgeProtectionEnabled = tobool(properties.enablePurgeProtection),
    rbacAuthorizationEnabled = tobool(properties.enableRbacAuthorization)
```

| Rule field | Meaning | Used by rule |
|---|---|---|
| `publicNetworkAccess` | `properties.publicNetworkAccess` (Enabled / Disabled) | `KV-NET-001` |
| `defaultNetworkAction` | `properties.networkAcls.defaultAction` (Allow / Deny) | `KV-NET-002` |
| `softDeleteEnabled` | `properties.enableSoftDelete` | `KV-DEL-001` |
| `purgeProtectionEnabled` | `properties.enablePurgeProtection` | `KV-PURGE-001` |
| `rbacAuthorizationEnabled` | `properties.enableRbacAuthorization` | `KV-RBAC-001` |

> The exact ARG property shapes and the portal `bladePath`/`uiLabel` tokens are
> confirmed on the live Azure data path; offline specs assert the query shape
> only.

## Tips

- Use `=~` for case-insensitive type/string comparisons.
- Cast explicitly (`tostring`, `tobool`, `toint`) so rule operators compare
  predictable types.
- Test queries interactively in the portal's **Resource Graph Explorer** first.

See [references.md](references.md) for KQL and Resource Graph documentation links.
