<#
.SYNOPSIS
  Tear down the test resources created by `provision-test-data.ps1`.

.DESCRIPTION
  Deletes the resource group (and everything in it) that
  `provision-test-data.ps1` provisions: the Storage Account, Network Security
  Group, and any opt-in Azure Firewall, Key Vault, and Azure AI Foundry account
  (including its gpt-5-mini deployment and role assignment). Deleting the group
  removes all of these in one operation.

  COST NOTE: Run this when you are finished so opt-in resources such as an Azure
  Firewall (billed hourly) stop incurring cost.

  The group is deleted in the CURRENT `az` subscription. Make sure the signed-in
  subscription is the one that holds the test resources.

.PARAMETER ResourceGroup
  Resource group to delete. Default: rg-compliance-test

.PARAMETER SubscriptionId
  Azure subscription that holds the resource group. When provided, the script
  pins the `az` context with `az account set` before deleting anything, so the
  group is removed from the intended subscription even if the machine's default
  subscription differs (common when signed in to multiple tenants). Default: the
  current `az` context.

.PARAMETER Wait
  Wait for the deletion to finish before returning. By default the deletion is
  requested asynchronously (--no-wait) and runs in the background.

.EXAMPLE
  ./scripts/teardown-test-data.ps1

.EXAMPLE
  ./scripts/teardown-test-data.ps1 -SubscriptionId 00000000-0000-0000-0000-000000000000

.EXAMPLE
  ./scripts/teardown-test-data.ps1 -ResourceGroup rg-compliance-test -Wait
#>
[CmdletBinding()]
param(
  [string]$ResourceGroup = 'rg-compliance-test',
  [string]$SubscriptionId,
  [switch]$Wait
)

$ErrorActionPreference = 'Stop'

# In Windows PowerShell, $ErrorActionPreference does NOT turn a native command's
# non-zero exit code into a terminating error, so a failed `az` call would
# otherwise let the script continue and print a false "done" banner. Route every
# `az` call through this wrapper so any failure stops the run.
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

# Pin the target subscription so the group is deleted from the intended
# subscription even when the machine's default subscription differs.
if ($SubscriptionId) {
  Write-Host "Pinning az context to subscription '$SubscriptionId'..." -ForegroundColor Cyan
  Invoke-Az account set --subscription $SubscriptionId
  $account = az account show --query "{tenantId:tenantId, subscriptionId:id, user:user.name}" -o json
}
$ctx = $account | ConvertFrom-Json
Write-Host "Using subscription $($ctx.subscriptionId) (tenant $($ctx.tenantId)) as $($ctx.user)" -ForegroundColor Cyan

# --- Teardown ----------------------------------------------------------------
$exists = az group exists --name $ResourceGroup 2>$null
if ($LASTEXITCODE -ne 0) {
  throw "Could not query resource group '$ResourceGroup'."
}
if ($exists -ne 'true') {
  Write-Host "Resource group '$ResourceGroup' does not exist. Nothing to tear down." -ForegroundColor Yellow
  return
}

if ($Wait) {
  Write-Host "Deleting resource group '$ResourceGroup' (waiting for completion)..." -ForegroundColor Yellow
  Invoke-Az group delete --name $ResourceGroup --yes
  Write-Host "Resource group '$ResourceGroup' deleted." -ForegroundColor Green
}
else {
  Write-Host "Deleting resource group '$ResourceGroup' (async)..." -ForegroundColor Yellow
  Invoke-Az group delete --name $ResourceGroup --yes --no-wait
  Write-Host "Teardown requested. The group deletes in the background." -ForegroundColor Green
}
