<#
.SYNOPSIS
  Provision (or tear down) test resources that exercise the compliance rules in
  ./rules, so a new user can run `npm run compliance` end-to-end on their own
  Azure subscription.

.DESCRIPTION
  Creates a resource group and a Storage Account configured to satisfy the
  passing checks (public access Disabled, default action Deny, blob anonymous
  access off, secure transfer on, plus `owner` + `environment` tags). Two checks
  fail by design to demonstrate a mixed report:
    * STG-TLS-001 expects TLS1_0 while modern accounts are TLS1_2.
    * SUB-ID-002 compares against a fake foreign subscription id.

  SUB-ID-001 and SUB-TEN-001 resolve their expected values from
  AZURE_SUBSCRIPTION_IDS / AZURE_TENANT_ID at rule-load, so they pass
  automatically for whatever subscription/tenant `az` is pointed at.

  It also provisions network resources that exercise the NSG and Azure Firewall
  rules (`nsg.rule.json`, `azure-firewall.rule.json`):
    * A Network Security Group (always) with one inbound rule that exposes RDP
      (3389) to the Internet, so NSG-INB-001 fails by design while the any-any
      inbound/outbound checks pass.
    * An Azure Firewall (only with -IncludeFirewall) plus the VNet,
      AzureFirewallSubnet, and Public IP it requires. Its default threat-intel
      mode (Alert) and absence of any-any network rules satisfy the firewall
      checks.

  With -IncludeKeyVault it also provisions an Azure Key Vault that exercises
  `key-vault.rule.json` (see that parameter for the pass/fail breakdown).

  With -IncludeAiFoundry it also provisions an Azure AI Foundry (Cognitive
  Services `AIServices`) account with a `gpt-5-mini` deployment and grants the
  signed-in user the data-plane "Cognitive Services OpenAI User" role. This lets
  the optional AI enrichment feature (AI_ENRICHMENT=true) be exercised
  end-to-end. Foundry itself has no standing cost; you pay per token for
  enrichment calls. See that parameter for details.

  The pipeline discovers and validates Storage Accounts, NSGs, Azure Firewalls,
  and Key Vaults. Provisioning these resources lets `npm run compliance` be
  validated end-to-end against real data.

  COST WARNING: An Azure Firewall is billed hourly (roughly USD 1.25/hour plus
  data processing) and is created only when you pass -IncludeFirewall. Remember
  to run `./scripts/teardown-test-data.ps1` when finished; teardown deletes the
  whole resource group, including the firewall, VNet, and Public IP.

  The resources are created in the CURRENT `az` subscription. Make sure that
  subscription's id / tenant match the values you put in `.env`.

.PARAMETER ResourceGroup
  Resource group name. Default: rg-compliance-test

.PARAMETER Location
  Azure region. Default: eastus2

.PARAMETER Name
  Storage account name (3-24 lowercase alphanumerics, globally unique).
  Default: a generated unique name like stgcompab1c2d3e4.

.PARAMETER OwnerEmail
  Value for the `owner` tag. Use an email so the masking feature is exercised.
  Default: owner-team@contoso.com

.PARAMETER Environment
  Value for the `environment` tag. Default: prod

.PARAMETER IncludeFirewall
  Also create an Azure Firewall (plus its VNet, AzureFirewallSubnet, and Public
  IP). Off by default because a firewall incurs real hourly cost. Provisioning
  can take several minutes.

.PARAMETER IncludeKeyVault
  Also create an Azure Key Vault that exercises the Key Vault rules
  (`key-vault.rule.json`). Purge protection and Azure RBAC are enabled so
  KV-PURGE-001 and KV-RBAC-001 pass, while public network access is left Enabled
  so KV-NET-001 (and the default-action check KV-NET-002) fail by design. A Key
  Vault has negligible cost. Off by default.

.PARAMETER IncludeAiFoundry
  Also create an Azure AI Foundry (Cognitive Services `AIServices`, SKU S0)
  account with a custom subdomain, deploy the `gpt-5-mini` model, and assign the
  signed-in user the data-plane "Cognitive Services OpenAI User" role scoped to
  the account. This provisions everything the optional AI enrichment feature
  needs; set AI_ENRICHMENT=true, AZURE_OPENAI_ENDPOINT, and
  AZURE_OPENAI_DEPLOYMENT in your .env (values are printed at the end) to draft
  grounded explanations for failing findings. The account has no standing cost;
  you pay per token for enrichment calls. gpt-5-mini availability varies by
  region, so pick a supported -Location. Off by default.

.PARAMETER FoundryName
  Azure AI Foundry account name (2-64 chars, letters, numbers, hyphens; used as
  the globally unique custom subdomain). Default: a generated unique name like
  trustlens-foundryab1c2d3e.

.PARAMETER FoundryDeployment
  Model deployment name. Default: gpt-5-mini.

.PARAMETER FoundryModelVersion
  gpt-5-mini model version. Default: 2025-08-07.

.PARAMETER FoundryCapacity
  Deployment capacity for the GlobalStandard SKU (thousands of tokens/min).
  Default: 250. Lower it if your subscription quota is limited.

.PARAMETER SubscriptionId
  Azure subscription to provision into. When provided, the script pins the `az`
  context with `az account set` before creating anything, so resources land in
  the intended subscription even if the machine's default subscription differs
  (common when signed in to multiple tenants). Default: the current `az`
  context.

.EXAMPLE
  ./scripts/provision-test-data.ps1

.EXAMPLE
  ./scripts/provision-test-data.ps1 -Name myteststg123 -Location westus2

.EXAMPLE
  ./scripts/provision-test-data.ps1 -SubscriptionId 00000000-0000-0000-0000-000000000000

.EXAMPLE
  ./scripts/provision-test-data.ps1 -IncludeFirewall

.EXAMPLE
  ./scripts/provision-test-data.ps1 -IncludeKeyVault

.EXAMPLE
  ./scripts/provision-test-data.ps1 -IncludeAiFoundry
#>
[CmdletBinding()]
param(
  [string]$ResourceGroup = 'rg-compliance-test',
  [string]$Location = 'eastus2',
  [string]$Name,
  [string]$SubscriptionId,
  [string]$OwnerEmail = 'owner-team@contoso.com',
  [string]$Environment = 'prod',
  [string]$NsgName = 'nsg-compliance-test',
  [string]$VnetName = 'vnet-compliance-test',
  [string]$FirewallName = 'fw-compliance-test',
  [string]$FirewallPublicIpName = 'pip-fw-compliance-test',
  [string]$KeyVaultName,
  [string]$FoundryName,
  [string]$FoundryDeployment = 'gpt-5-mini',
  [string]$FoundryModelVersion = '2025-08-07',
  [int]$FoundryCapacity = 250,
  [switch]$IncludeFirewall,
  [switch]$IncludeKeyVault,
  [switch]$IncludeAiFoundry
)

$ErrorActionPreference = 'Stop'

# In Windows PowerShell, $ErrorActionPreference does NOT turn a native command's
# non-zero exit code into a terminating error, so a failed `az` call would
# otherwise let the script continue and print a false "provisioned" banner. Route
# every provisioning `az` call through this wrapper so any failure stops the run.
function Invoke-Az {
  az @args
  if ($LASTEXITCODE -ne 0) {
    throw "Azure CLI command failed (exit $LASTEXITCODE): az $($args -join ' ')"
  }
}

# --- Preconditions -----------------------------------------------------------
if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
  throw "Azure CLI ('az') is not on PATH. Install it and reopen the terminal."
}

$account = az account show --query "{tenantId:tenantId, subscriptionId:id, user:user.name}" -o json 2>$null
if (-not $account) {
  throw "Not signed in to Azure. Run 'az login --tenant <YOUR_TENANT_ID>' first."
}

# Pin the target subscription so resources land where intended even when the
# machine's default subscription differs (e.g. multiple tenants signed in).
if ($SubscriptionId) {
  Write-Host "Pinning az context to subscription '$SubscriptionId'..." -ForegroundColor Cyan
  Invoke-Az account set --subscription $SubscriptionId
  $account = az account show --query "{tenantId:tenantId, subscriptionId:id, user:user.name}" -o json
}
$ctx = $account | ConvertFrom-Json
Write-Host "Using subscription $($ctx.subscriptionId) (tenant $($ctx.tenantId)) as $($ctx.user)" -ForegroundColor Cyan

# --- Provision ---------------------------------------------------------------
if (-not $Name) {
  $suffix = -join ((0..7) | ForEach-Object { '0123456789abcdef'[(Get-Random -Maximum 16)] })
  $Name = "stgcomp$suffix"
}
if ($Name -notmatch '^[a-z0-9]{3,24}$') {
  throw "Storage account name '$Name' must be 3-24 lowercase alphanumeric characters."
}

Write-Host "Creating resource group '$ResourceGroup' in '$Location'..." -ForegroundColor Cyan
Invoke-Az group create --name $ResourceGroup --location $Location --output none

Write-Host "Creating storage account '$Name'..." -ForegroundColor Cyan
$createArgs = @(
  'storage', 'account', 'create',
  '--name', $Name,
  '--resource-group', $ResourceGroup,
  '--location', $Location,
  '--sku', 'Standard_LRS',
  '--kind', 'StorageV2',
  '--min-tls-version', 'TLS1_2',
  '--https-only', 'true',
  '--allow-blob-public-access', 'false',
  '--public-network-access', 'Disabled',
  '--default-action', 'Deny',
  '--tags', "owner=$OwnerEmail", "environment=$Environment",
  '--output', 'none'
)
Invoke-Az @createArgs

# --- Network Security Group (always) -----------------------------------------
# Provisioned for the NSG rules (rules/nsg.rule.json).
# One inbound rule exposes RDP (3389) to the Internet so the planned NSG-INB-001
# check fails by design; no any-any rules are added, so the any-any checks pass.
Write-Host "Creating network security group '$NsgName'..." -ForegroundColor Cyan
Invoke-Az network nsg create `
  --name $NsgName `
  --resource-group $ResourceGroup `
  --location $Location `
  --tags "owner=$OwnerEmail" "environment=$Environment" `
  --output none

Write-Host "  Adding inbound Allow RDP-from-Internet rule (fails NSG-INB-001 by design)..." -ForegroundColor Cyan
Invoke-Az network nsg rule create `
  --resource-group $ResourceGroup `
  --nsg-name $NsgName `
  --name 'Allow-RDP-Internet' `
  --priority 1000 `
  --direction Inbound `
  --access Allow `
  --protocol Tcp `
  --source-address-prefixes 'Internet' `
  --source-port-ranges '*' `
  --destination-address-prefixes '*' `
  --destination-port-ranges 3389 `
  --output none

# --- Azure Firewall (opt-in) -------------------------------------------------
if ($IncludeFirewall) {
  Write-Host ''
  Write-Host "Creating Azure Firewall and its dependencies (this can take several minutes)..." -ForegroundColor Yellow
  Write-Host "  NOTE: an Azure Firewall is billed hourly. Run ./scripts/teardown-test-data.ps1 when done." -ForegroundColor Yellow

  Write-Host "  Creating VNet '$VnetName' with AzureFirewallSubnet..." -ForegroundColor Cyan
  Invoke-Az network vnet create `
    --resource-group $ResourceGroup `
    --name $VnetName `
    --location $Location `
    --address-prefixes '10.0.0.0/16' `
    --subnet-name 'AzureFirewallSubnet' `
    --subnet-prefixes '10.0.1.0/26' `
    --output none

  Write-Host "  Creating Public IP '$FirewallPublicIpName' (Standard, static)..." -ForegroundColor Cyan
  Invoke-Az network public-ip create `
    --resource-group $ResourceGroup `
    --name $FirewallPublicIpName `
    --location $Location `
    --sku Standard `
    --allocation-method Static `
    --output none

  Write-Host "  Creating firewall '$FirewallName' (default threat-intel mode Alert passes FW-TI-001)..." -ForegroundColor Cyan
  Invoke-Az network firewall create `
    --resource-group $ResourceGroup `
    --name $FirewallName `
    --location $Location `
    --tags "owner=$OwnerEmail" "environment=$Environment" `
    --output none

  Write-Host "  Associating firewall IP configuration..." -ForegroundColor Cyan
  Invoke-Az network firewall ip-config create `
    --resource-group $ResourceGroup `
    --firewall-name $FirewallName `
    --name 'fw-ipconfig' `
    --public-ip-address $FirewallPublicIpName `
    --vnet-name $VnetName `
    --output none
}

# --- Key Vault (opt-in) ------------------------------------------------------
# Exercises key-vault.rule.json. Purge protection and Azure RBAC are enabled so
# KV-PURGE-001 and KV-RBAC-001 pass; soft-delete is on by default so KV-DEL-001
# passes. Public network access is left Enabled (the default) so KV-NET-001 and
# the network default-action check KV-NET-002 fail by design, giving a mixed
# report. A Key Vault has negligible cost.
if ($IncludeKeyVault) {
  if (-not $KeyVaultName) {
    $suffix = -join ((0..7) | ForEach-Object { '0123456789abcdef'[(Get-Random -Maximum 16)] })
    $KeyVaultName = "kvcomp$suffix"
  }
  if ($KeyVaultName -notmatch '^[a-zA-Z][a-zA-Z0-9-]{1,22}[a-zA-Z0-9]$') {
    throw "Key Vault name '$KeyVaultName' must be 3-24 chars, start with a letter, and contain only letters, numbers, and hyphens."
  }

  Write-Host ''
  Write-Host "Creating Key Vault '$KeyVaultName' (purge protection + RBAC on; public access left Enabled so KV-NET-001/002 fail by design)..." -ForegroundColor Cyan
  Invoke-Az keyvault create `
    --name $KeyVaultName `
    --resource-group $ResourceGroup `
    --location $Location `
    --enable-purge-protection true `
    --enable-rbac-authorization true `
    --public-network-access Enabled `
    --tags "owner=$OwnerEmail" "environment=$Environment" `
    --output none
}

# --- Azure AI Foundry (opt-in) -----------------------------------------------
# Provisions a Cognitive Services `AIServices` account (SKU S0) with a custom
# subdomain (required for Entra ID / DefaultAzureCredential token auth), deploys
# gpt-5-mini, and grants the signed-in user the data-plane "Cognitive Services
# OpenAI User" role so `AI_ENRICHMENT=true` can draft grounded explanations.
# The account has no standing cost; enrichment calls are billed per token.
if ($IncludeAiFoundry) {
  if (-not $FoundryName) {
    $suffix = -join ((0..7) | ForEach-Object { '0123456789abcdef'[(Get-Random -Maximum 16)] })
    $FoundryName = "trustlens-foundry$suffix"
  }
  if ($FoundryName -notmatch '^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}[a-zA-Z0-9]$') {
    throw "Foundry name '$FoundryName' must be 2-64 chars using letters, numbers, and hyphens (used as a globally unique subdomain)."
  }

  Write-Host ''
  Write-Host "Creating Azure AI Foundry account '$FoundryName' (AIServices, S0)..." -ForegroundColor Cyan
  Write-Host "  NOTE: gpt-5-mini availability varies by region; using '$Location'." -ForegroundColor Yellow
  Invoke-Az cognitiveservices account create `
    --name $FoundryName `
    --resource-group $ResourceGroup `
    --location $Location `
    --kind AIServices `
    --sku S0 `
    --custom-domain $FoundryName `
    --tags "owner=$OwnerEmail" "environment=$Environment" `
    --yes `
    --output none

  Write-Host "  Deploying model '$FoundryDeployment' (gpt-5-mini $FoundryModelVersion, GlobalStandard, capacity $FoundryCapacity)..." -ForegroundColor Cyan
  Invoke-Az cognitiveservices account deployment create `
    --name $FoundryName `
    --resource-group $ResourceGroup `
    --deployment-name $FoundryDeployment `
    --model-name 'gpt-5-mini' `
    --model-version $FoundryModelVersion `
    --model-format OpenAI `
    --sku-name GlobalStandard `
    --sku-capacity $FoundryCapacity `
    --output none

  Write-Host "  Assigning 'Cognitive Services OpenAI User' role to the signed-in user..." -ForegroundColor Cyan
  $foundryId = az cognitiveservices account show --name $FoundryName --resource-group $ResourceGroup --query id -o tsv
  if ($LASTEXITCODE -ne 0 -or -not $foundryId) {
    throw "Could not resolve the Foundry account resource id for role assignment."
  }
  $principalId = az ad signed-in-user show --query id -o tsv 2>$null
  if (-not $principalId) {
    Write-Host "  WARNING: could not resolve the signed-in user's object id (are you signed in as a service principal?)." -ForegroundColor Yellow
    Write-Host "  Assign 'Cognitive Services OpenAI User' on '$FoundryName' manually before running enrichment." -ForegroundColor Yellow
  }
  else {
    # Idempotent: az role assignment create is a no-op if the assignment exists.
    Invoke-Az role assignment create `
      --assignee-object-id $principalId `
      --assignee-principal-type User `
      --role 'Cognitive Services OpenAI User' `
      --scope $foundryId `
      --output none
  }

  $foundryEndpoint = az cognitiveservices account show --name $FoundryName --resource-group $ResourceGroup --query "properties.endpoint" -o tsv
}

Write-Host ''
Write-Host "Test resources provisioned." -ForegroundColor Green
Write-Host "  Resource group : $ResourceGroup"
Write-Host "  Account name   : $Name"
Write-Host "  Tags           : owner=$OwnerEmail, environment=$Environment"
Write-Host "  NSG            : $NsgName (inbound RDP-from-Internet rule)"
if ($IncludeFirewall) {
  Write-Host "  Azure Firewall : $FirewallName (VNet $VnetName, Public IP $FirewallPublicIpName)"
}
if ($IncludeKeyVault) {
  Write-Host "  Key Vault      : $KeyVaultName (purge protection + RBAC on; public access Enabled)"
}
if ($IncludeAiFoundry) {
  Write-Host "  AI Foundry     : $FoundryName (deployment $FoundryDeployment; role 'Cognitive Services OpenAI User' granted)"
}
Write-Host ''
Write-Host "Set these in your .env so SUB-ID-001 / SUB-TEN-001 pass:" -ForegroundColor Cyan
Write-Host "  AZURE_TENANT_ID=$($ctx.tenantId)"
Write-Host "  AZURE_SUBSCRIPTION_IDS=$($ctx.subscriptionId)"
if ($IncludeAiFoundry) {
  Write-Host ''
  Write-Host "Set these in your .env to enable AI enrichment for failing findings:" -ForegroundColor Cyan
  Write-Host "  AI_ENRICHMENT=true"
  Write-Host "  AZURE_OPENAI_ENDPOINT=$foundryEndpoint"
  Write-Host "  AZURE_OPENAI_DEPLOYMENT=$FoundryDeployment"
}
Write-Host ''
Write-Host "Then run:  npm run compliance" -ForegroundColor Cyan
Write-Host "The run discovers and validates the Storage account, the NSG$(if ($IncludeFirewall) { ', Azure Firewall' })$(if ($IncludeKeyVault) { ', and Key Vault' }) provisioned above."
Write-Host "Several checks fail by design (e.g. STG-TLS-001, SUB-ID-002, NSG-INB-001$(if ($IncludeKeyVault) { ', KV-NET-001/002' }))."
Write-Host ''
Write-Host "Clean up later with:  ./scripts/teardown-test-data.ps1"
