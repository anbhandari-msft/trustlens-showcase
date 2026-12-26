/**
 * KQL query catalog. Each query projects the raw resource properties into the
 * flat field names referenced by rules/*.rule.json.
 *
 * KQL reference:
 * https://learn.microsoft.com/azure/governance/resource-graph/concepts/query-language
 */

/** Storage accounts with the properties needed for TLS / networking / tag checks. */
export const storageComplianceQuery = `
resources
| where type =~ 'microsoft.storage/storageAccounts'
| project
    id,
    name,
    type,
    resourceGroup,
    subscriptionId,
    tenantId,
    location,
    tags,
    minTlsVersion = tostring(properties.minimumTlsVersion),
    supportsHttpsOnly = tobool(properties.supportsHttpsTrafficOnly),
    publicNetworkAccess = tostring(properties.publicNetworkAccess),
    defaultNetworkAction = tostring(properties.networkAcls.defaultAction),
    allowBlobPublicAccess = tobool(properties.allowBlobPublicAccess)
`;

/**
 * Network Security Groups, projected to scalar verdict fields the NSG rules
 * consume. Array reasoning is done here — over the CUSTOM
 * `properties.securityRules`, never the built-in `defaultSecurityRules` — so
 * rules stay simple scalar comparisons:
 *   - openManagementPorts  — any inbound Allow from the Internet to 22/3389
 *   - anyAnyInboundAllow   — any inbound  Allow *->*:*
 *   - anyAnyOutboundAllow  — any outbound Allow *->*:*
 * Both singular (`sourceAddressPrefix`) and plural (`sourceAddressPrefixes`)
 * forms are considered.
 *
 * IMPORTANT: Azure Resource Graph's KQL subset does NOT support `mv-apply`, so
 * the per-rule flattening is expressed with `mv-expand` + `summarize ... by id`
 * in a subquery that is `join`ed back to the base resource projection. A
 * one-element sentinel array keeps NSGs with no custom rules from being dropped
 * by `mv-expand`. NOTE: the KQL semantics are validated on the live data path;
 * offline specs assert the query shape only.
 */
export const nsgComplianceQuery = `
resources
| where type =~ 'microsoft.network/networkSecurityGroups'
| project id, name, type, resourceGroup, subscriptionId, tenantId, location, tags
| join kind=leftouter (
    resources
    | where type =~ 'microsoft.network/networkSecurityGroups'
    | mv-expand _rule = iff(array_length(coalesce(properties.securityRules, dynamic([]))) == 0, dynamic([dynamic({})]), properties.securityRules)
    | extend _p = _rule.properties
    | extend _dir = tostring(_p.direction), _acc = tostring(_p.access)
    | extend _src = tostring(_p.sourceAddressPrefix), _dst = tostring(_p.destinationAddressPrefix)
    | extend _srcs = coalesce(_p.sourceAddressPrefixes, dynamic([])), _dsts = coalesce(_p.destinationAddressPrefixes, dynamic([]))
    | extend _portsAll = iff(array_length(coalesce(_p.destinationPortRanges, dynamic([]))) == 0, pack_array(tostring(_p.destinationPortRange)), _p.destinationPortRanges)
    | mv-expand _port = _portsAll to typeof(string)
    | extend _fromInternet = _src in ('*', '0.0.0.0/0', 'Internet', 'internet') or set_has_element(_srcs, '*') or set_has_element(_srcs, '0.0.0.0/0') or set_has_element(_srcs, 'Internet') or set_has_element(_srcs, 'internet')
    | extend _srcAny = _src in ('*', '0.0.0.0/0') or set_has_element(_srcs, '*') or set_has_element(_srcs, '0.0.0.0/0')
    | extend _anyDst = _dst in ('*', '0.0.0.0/0') or set_has_element(_dsts, '*') or set_has_element(_dsts, '0.0.0.0/0')
    | extend _lo = toint(split(_port, '-')[0]), _hi = toint(split(_port, '-')[1])
    | extend _coversMgmt = _port == '*' or _port in ('22', '3389') or (_lo <= 22 and _hi >= 22) or (_lo <= 3389 and _hi >= 3389)
    | extend _anyPort = _port == '*'
    | summarize _openMgmt = countif(_dir =~ 'Inbound' and _acc =~ 'Allow' and _fromInternet and _coversMgmt) > 0, _anyIn = countif(_dir =~ 'Inbound' and _acc =~ 'Allow' and _fromInternet and _anyDst and _anyPort) > 0, _anyOut = countif(_dir =~ 'Outbound' and _acc =~ 'Allow' and _srcAny and _anyDst and _anyPort) > 0 by id
  ) on id
| project
    id,
    name,
    type,
    resourceGroup,
    subscriptionId,
    tenantId,
    location,
    tags,
    openManagementPorts = coalesce(_openMgmt, false),
    anyAnyInboundAllow = coalesce(_anyIn, false),
    anyAnyOutboundAllow = coalesce(_anyOut, false)
`;

/**
 * Azure Firewalls, projected to scalar verdict fields the firewall rules
 * consume:
 *   - threatIntelMode    — properties.threatIntelMode (direct scalar)
 *   - anyAnyNetworkAllow — any network rule collection with an Allow *->*:* rule
 * The any-any detection flattens `networkRuleCollections[].properties.rules[]`
 * with nested `mv-expand` (ARG does not support `mv-apply`) + `summarize by id`,
 * joined back to the base projection. Sentinel arrays keep firewalls with no
 * collections/rules from being dropped. NOTE: KQL semantics are validated on the
 * live data path; offline specs assert the query shape only.
 */
export const firewallComplianceQuery = `
resources
| where type =~ 'microsoft.network/azureFirewalls'
| project id, name, type, resourceGroup, subscriptionId, tenantId, location, tags, threatIntelMode = tostring(properties.threatIntelMode)
| join kind=leftouter (
    resources
    | where type =~ 'microsoft.network/azureFirewalls'
    | mv-expand _coll = iff(array_length(coalesce(properties.networkRuleCollections, dynamic([]))) == 0, dynamic([dynamic({})]), properties.networkRuleCollections)
    | extend _action = tostring(_coll.properties.action.type)
    | mv-expand _r = iff(array_length(coalesce(_coll.properties.rules, dynamic([]))) == 0, dynamic([dynamic({})]), _coll.properties.rules)
    | extend _anyAny = _action =~ 'Allow' and set_has_element(coalesce(_r.sourceAddresses, dynamic([])), '*') and set_has_element(coalesce(_r.destinationAddresses, dynamic([])), '*') and set_has_element(coalesce(_r.destinationPorts, dynamic([])), '*')
    | summarize _hit = countif(_anyAny) > 0 by id
  ) on id
| project
    id,
    name,
    type,
    resourceGroup,
    subscriptionId,
    tenantId,
    location,
    tags,
    threatIntelMode,
    anyAnyNetworkAllow = coalesce(_hit, false)
`;

/**
 * Key Vaults, projected to the scalar fields the Key Vault rules consume. Every
 * field is a direct scalar property, so no array flattening (mv-expand/join) is
 * required. Nullable properties (e.g. `enablePurgeProtection`,
 * `publicNetworkAccess`) project as null when unset; the rules use `eq` so an
 * unset "protection" property correctly evaluates to fail. NOTE: exact ARG
 * property shapes are validated on the live data path; offline specs assert the
 * query shape only.
 */
export const keyVaultComplianceQuery = `
resources
| where type =~ 'microsoft.keyvault/vaults'
| project
    id,
    name,
    type,
    resourceGroup,
    subscriptionId,
    tenantId,
    location,
    tags,
    publicNetworkAccess = tostring(properties.publicNetworkAccess),
    defaultNetworkAction = tostring(properties.networkAcls.defaultAction),
    softDeleteEnabled = tobool(properties.enableSoftDelete),
    softDeleteRetentionDays = toint(properties.softDeleteRetentionInDays),
    purgeProtectionEnabled = tobool(properties.enablePurgeProtection),
    rbacAuthorizationEnabled = tobool(properties.enableRbacAuthorization)
`;

/** Existence check helper: returns a single row per resource id in scope. */
export function resourceExistsQuery(resourceType: string): string {
  return `
resources
| where type =~ '${resourceType}'
| project id, name, type, resourceGroup, subscriptionId, location, tags
`;
}

/** Optional narrowing of a discovery query to specific resources. */
export interface ResourceSelection {
  /** Resource-group names; matched case-insensitively. */
  resourceGroups?: string[];
  /** Storage-account names; matched case-insensitively. */
  resourceNames?: string[];
  /** A single explicit ARM resource id; when set, it is the only filter used. */
  resourceId?: string;
}

/**
 * KQL string literals are single-quoted, so a value containing a quote could
 * break out of the literal. Resource-group / storage-account names and resource
 * ids never contain quotes, so we simply reject them — a cheap injection guard.
 */
function toKqlLiteral(value: string): string {
  if (/['"`]/.test(value)) {
    throw new Error(`Invalid resource selector (quotes are not allowed): ${value}`);
  }
  return `'${value}'`;
}

const kqlList = (values: string[]): string => values.map(toKqlLiteral).join(', ');

/**
 * Composes a base compliance query with an optional `where` filter so a run can
 * target specific resource groups / names / id instead of every resource of that
 * type in scope. Filtering happens **server-side in KQL** to preserve
 * `skipToken` pagination. Precedence: an explicit `resourceId` wins; otherwise
 * resource-group and name filters are ANDed together. Empty selection returns
 * the base query unchanged (current behaviour). Shared by every resource type so
 * the injection guard and semantics stay identical.
 */
function applySelection(baseQuery: string, selection: ResourceSelection): string {
  const id = selection.resourceId?.trim();
  if (id) {
    return `${baseQuery}\n| where id =~ ${toKqlLiteral(id)}`;
  }

  const groups = (selection.resourceGroups ?? []).map((s) => s.trim()).filter(Boolean);
  const names = (selection.resourceNames ?? []).map((s) => s.trim()).filter(Boolean);

  const clauses: string[] = [];
  if (groups.length) clauses.push(`| where resourceGroup in~ (${kqlList(groups)})`);
  if (names.length) clauses.push(`| where name in~ (${kqlList(names)})`);

  return clauses.length ? `${baseQuery}\n${clauses.join('\n')}` : baseQuery;
}

/** Storage compliance query, optionally scoped to specific resources. */
export function buildStorageQuery(selection: ResourceSelection = {}): string {
  return applySelection(storageComplianceQuery, selection);
}

/** NSG compliance query, optionally scoped to specific resources. */
export function buildNsgQuery(selection: ResourceSelection = {}): string {
  return applySelection(nsgComplianceQuery, selection);
}

/** Azure Firewall compliance query, optionally scoped to specific resources. */
export function buildFirewallQuery(selection: ResourceSelection = {}): string {
  return applySelection(firewallComplianceQuery, selection);
}

/** Key Vault compliance query, optionally scoped to specific resources. */
export function buildKeyVaultQuery(selection: ResourceSelection = {}): string {
  return applySelection(keyVaultComplianceQuery, selection);
}

/**
 * Every discovery query a compliance run executes, in order. The orchestrator
 * runs each independently and concatenates the results, so a new resource type
 * is added by appending one builder here — no orchestrator branching.
 */
export function complianceQueries(selection: ResourceSelection = {}): string[] {
  return [
    buildStorageQuery(selection),
    buildNsgQuery(selection),
    buildFirewallQuery(selection),
    buildKeyVaultQuery(selection),
  ];
}
