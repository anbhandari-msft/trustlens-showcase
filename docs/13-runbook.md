# 13 — Runbook

Operational guide for running and troubleshooting the platform.

## Prerequisites

- **Node.js ≥ 18** — verify with `node --version`.
- **Git** — to clone the repository.
- **Azure CLI** — for local authentication. Install on Windows with
  `winget install --exact --id Microsoft.AzureCLI`, then **reopen the terminal**
  so `az` is on `PATH`.
- Azure identity with **Reader** on target subscriptions (for Resource Graph).
- An Entra ID account that can sign in to the Azure Portal (for evidence).

> **Tip:** A **work/school (Entra) account** is strongly recommended for
> `auth:capture`. Personal Microsoft accounts (`@hotmail`/`@outlook.com`) are
> often blocked by the portal's automation detection during MFA
> (*"Please retry with a different device or other authentication method"*).

## First-time setup

Commands below show bash; the PowerShell equivalent is noted where it differs.

```bash
# 1. Clone and install
git clone https://github.com/anbhandari-msft/trustlens-showcase.git
cd trustlens-showcase
npm install
npx playwright install chromium

# 2. Authenticate to Azure (DefaultAzureCredential picks up this session)
az login --tenant <YOUR_TENANT_ID>
#   --tenant avoids AADSTS50076 (MFA) errors on multi-tenant accounts.
#   Add --use-device-code if the browser popup misbehaves.
az account show --query "{tenant:tenantId, subscription:id, user:user.name}" -o table

# 3. Configure environment
cp .env.example .env            # PowerShell: Copy-Item .env.example .env
# edit .env: AZURE_TENANT_ID, AZURE_SUBSCRIPTION_IDS
#   (leave AZURE_CLIENT_ID/SECRET blank to use the `az login` session)

# 4. (Optional) Capture a portal session — only needed for screenshots
npm run auth:capture            # interactive portal login -> .auth/state.json
```

Then verify the data path works before a full run:

```bash
npm test                        # discovery + validation + CI-safe unit tests, no portal session
```

## Test data

TrustLens discovers **Storage Accounts, Network Security Groups, Azure
Firewalls, and Key Vaults** (plus subscription- and tag-level checks) via live
Resource Graph queries. The test data below provisions a Storage Account (and
optionally an NSG/Firewall) that exercises the storage rules — if the scanned
subscription has none of the supported resource types, discovery finds nothing
and there is nothing to validate.

Provision a ready-made test account that exercises all checks:

```powershell
# Windows / PowerShell (creates rg-compliance-test + a unique storage account)
./scripts/provision-test-data.ps1

# Custom name/region, or tear it down when finished
./scripts/provision-test-data.ps1 -Name myteststg123 -Location westus2
./scripts/teardown-test-data.ps1
```

The script also provisions a Network Security Group by default, and an Azure
Firewall with `-IncludeFirewall`. Both **are** discovered and validated by
`npm run compliance`, alongside Storage Accounts and Key Vaults (see
`src/discovery/queries.ts`). An Azure Firewall incurs real hourly cost, so
`-IncludeFirewall` is opt-in; `./scripts/teardown-test-data.ps1` removes
everything, including the firewall and its VNet.

The equivalent raw `az` commands (cross-platform) are:

```bash
az group create -n rg-compliance-test -l eastus2
az storage account create -n <UNIQUE_NAME> -g rg-compliance-test -l eastus2 \
  --sku Standard_LRS --kind StorageV2 \
  --min-tls-version TLS1_2 --https-only true \
  --allow-blob-public-access false \
  --public-network-access Disabled --default-action Deny \
  --tags owner=owner-team@contoso.com environment=prod
# clean up: az group delete -n rg-compliance-test --yes --no-wait
```

What this account exercises:

| Check | Config | Result |
|---|---|---|
| STG-TLS-001 | rule expects `TLS1_0`; account is `TLS1_2` | **fails (by design)** |
| STG-HTTPS-002 | `--https-only true` | pass |
| STG-NET-001 | `--public-network-access Disabled` | pass |
| STG-NET-002 | `--default-action Deny` | pass |
| STG-NET-003 | `--allow-blob-public-access false` | pass |
| STG-TAG-001 | `owner` tag (an email → exercises masking) | pass |
| STG-TAG-002 | `environment` tag | pass |
| SUB-ID-001 | account's subscription = `AZURE_SUBSCRIPTION_IDS[0]` | pass (from env) |
| SUB-ID-002 | fake foreign subscription `1111…` | **fails (by design)** |
| SUB-TEN-001 | account's tenant = `AZURE_TENANT_ID` | pass (from env) |
| NSG-INB-001 | NSG has an inbound rule exposing RDP (3389) to the Internet | **fails (by design)** |
| NSG-INB-002 | no inbound rule allows Any source → Any destination/port | pass |
| NSG-OUT-001 | no outbound rule allows Any source → Any destination/port | pass |

Expected result: **13 checks, 3 failing** (the Storage account and the NSG the
script always provisions). `-IncludeFirewall` and `-IncludeKeyVault` add their
own resources and checks. Point `AZURE_TENANT_ID` /
`AZURE_SUBSCRIPTION_IDS` in `.env` at the same subscription/tenant the account
was created in (the script prints these). The identity also needs **Reader** on
that subscription (and, for portal evidence, the ability to view the account's
blades).

> The three failing checks are intentional demo cases. Pointing the tool at a
> pre-existing account you don't control will still produce a valid report — the
> pass/fail mix just depends on that account's real configuration.

## Running

```bash
# Full run: discover -> validate -> evidence -> reports
npm run compliance

# Data-only fast sweep (no browser)
EVIDENCE_MODE=none npm run compliance      # PowerShell: $env:EVIDENCE_MODE='none'; npm run compliance

# Evidence for all findings (not just failures)
EVIDENCE_MODE=all npm run compliance
```

Outputs: `output/reports/compliance.{json,html,pdf}`, `output/reports/automation-summary.json`, and `output/evidence/*.png`.

## Ambient scheduled runs

TrustLens can run **unattended on a schedule** as the "ambient" trigger — the
same deterministic pipeline, started by a clock instead of a person. This is
implemented as an Azure DevOps scheduled pipeline (`azure-pipelines.yml`).

```
        ┌──────────────┐   schedule (cron)   ┌───────────────────────────┐
        │  ADO pipeline │ ──────────────────▶ │ npm run compliance         │
        │  (06:00 UTC)  │                     │ discover→validate→report→  │
        └──────────────┘                     │ remediation→ADO publish    │
               ▲                              └───────────┬───────────────┘
               │                                          │
               │                        ┌─────────────────┴─────────────────┐
               │                        ▼                                   ▼
               │             automation-summary.json           ReviewRequired ADO
               │             (+ masked reports)                work items (idempotent)
               │                        │                                   │
               └──────── human reviews artifact + tickets ◀─────────────────┘
```

- Deterministic rules alone decide pass/fail; the schedule only decides **when**.
- Azure access is **Reader**; TrustLens never modifies Azure resources.
- Hosted runs use `EVIDENCE_MODE=none` (portal storage state is too sensitive for
  CI); visual evidence stays a local/operator step.
- `TRUSTLENS_TRIGGER=schedule` is recorded in `automation-summary.json`, which
  also carries `reviewRequired` for a non-clean run. The masked reports plus this
  summary are published as the `trustlens-reports` pipeline artifact (repository
  policy permits masked report packs); portal storage state is never included.
- Publishing starts in **dry-run** (`ADO_DRY_RUN=true`, no tickets); flip to
  `false` once the output is trusted. Re-runs are idempotent (`created=0`,
  `skipped=N`).
- One-time setup (GitHub + ARM service connections, pipeline variables) is
  documented at the top of `azure-pipelines.yml`.

### Evidence in the pipeline (opt-in)

By default the scheduled run is **data-only** (`captureEvidence` parameter is
`false`, so `EVIDENCE_MODE=none`) — no browser, no portal session, and the secure
file is **not** required for the pipeline to validate or run. To also capture and
attach **masked portal screenshots** for failing findings:

1. **Capture the session locally** (interactive SSO/MFA), producing the
   storageState credential:
   ```bash
   npm run auth:capture      # writes ./.auth/state.json
   ```
   Prefer a **dedicated automation account** so a personal token is not shipped to
   CI. The session is Reader-scoped to Azure and grants no resource write.
2. **Upload it as a secure file:** Pipelines → Library → **Secure files** → upload
   `./.auth/state.json` as `trustlens-portal-state`. Authorize it to this pipeline
   only. Never commit it or add it to an artifact.
3. **Enable evidence:** run the pipeline manually (**Run pipeline**) and tick the
   **`captureEvidence`** parameter. Only then does the compiled pipeline include the
   secure-file download, install Chromium, point `PORTAL_STORAGE_STATE` at the
   downloaded path, and capture + attach masked screenshots. This is a compile-time
   gate — a runtime `condition:` cannot be used because `DownloadSecureFile@1`
   validates the secure file during compilation. `ADO_ATTACH_EVIDENCE` (default
   true) links each screenshot to its work item in live mode.

**Session expiry.** Portal sessions go stale (SSO/MFA/conditional-access
lifetimes); an unattended run cannot complete MFA. When the session is
missing/expired the run still completes with full data reports and ADO items, and
`automation-summary.json` reports `evidence.degraded = true` (each finding also
carries an `evidenceError`). To refresh: re-run `npm run auth:capture` and
re-upload the secure file. The masked evidence PNGs (`output/evidence/*.png`) are
published as a **separate, confidential `trustlens-evidence` artifact** — but only
on a `captureEvidence=true` run, and only when a fail-closed gate confirms
`evidence.masked === true` in `automation-summary.json` and at least one
screenshot exists (an unmasked run skips the publish with a warning). The durable
evidence surface remains the ADO work-item attachment. **Thumbnail tip:** the HTML
report links screenshots by relative path (`../evidence/<file>.png`), so to see the
thumbnails render, download both `trustlens-reports` and `trustlens-evidence` and
place them as sibling `reports/` and `evidence/` folders.

### Going live with ADO ticketing (`ADO_DRY_RUN=false`)

By default the pipeline **builds but does not submit** work items
(`ADO_PUBLISH=true`, `ADO_DRY_RUN=true`): each failing candidate becomes a
JSON Patch payload in `output/reports/devops-payloads.json`, and
`automation-summary.json.azureDevOps.dryRun` is `true`. The publish path is the
only WRITE path and uses a **separate, least-privilege credential** — never the
Reader Azure service connection.

1. **Pre-flight dry-run.** Run as-is, download `trustlens-reports`, and confirm
   `devops-payloads.json` has one payload per failed candidate with the expected
   title, `AutomatedFinding`+`ReviewRequired` tags, and human-review banner.
2. **Set the target variables** (Edit pipeline → Variables, or Library):
   - `AZURE_DEVOPS_ORG_URL` — e.g. `https://dev.azure.com/your-org`
   - `AZURE_DEVOPS_PROJECT` — e.g. `TrustLens`
   - `AZURE_DEVOPS_WORK_ITEM_TYPE` — only if the project process lacks `Issue`
     (Basic has it; Agile/Scrum/CMMI may not).
3. **Choose a write credential:**
   - **PAT (simplest):** add `AZURE_DEVOPS_PAT` as a **secret** variable, scoped
     to **Work Items (Read & Write)** only, short expiry.
   - **Keyless AAD:** leave `AZURE_DEVOPS_PAT` unset and grant the
     `trustlens-azure` service principal ADO project membership with work-item
     write; the client falls back to `DefaultAzureCredential`. An unset PAT
     variable is passed as an unexpanded `$(AZURE_DEVOPS_PAT)` macro, which is
     sanitized to empty (`src/config/envValue.ts`) so it does **not** force a
     Basic-auth 401.
4. **Flip the switch:** add/set the pipeline variable **`ADO_DRY_RUN=false`** and
   run. (It is deliberately **not** pinned in `azure-pipelines.yml` — a root-level
   YAML variable overrides the UI value, so pinning it would make the switch
   un-toggleable without a code change. Unset stays dry-run via the code default.)
   Verify one work item per candidate and
   `automation-summary.json.azureDevOps.dryRun=false` with correct
   `created`/`skipped`/`failed` counts.
5. **Confirm idempotency:** re-run and confirm `created=0`, `skipped=N` (no
   duplicates; matched by the candidate-id tag).

**Safety & rollback.** If org/project are unset, or the credential is wrong, the
stage degrades to dry-run or records `azureDevOps.degraded=true` while the
reports/export/summary still succeed. Roll back at any time by setting
`ADO_DRY_RUN=true`.

## Environment variables

| Var | Required | Default | Purpose |
|---|---|---|---|
| `AZURE_TENANT_ID` | ✓ | — | Tenant for deep links + auth. |
| `AZURE_SUBSCRIPTION_IDS` | ✓ | — | Comma-separated scan scope. |
| `AZURE_RESOURCE_GROUPS` | — | _(all)_ | Comma-separated resource groups to scope the run to (case-insensitive). |
| `AZURE_RESOURCE_NAMES` | — | _(all)_ | Comma-separated storage-account names to scope to (case-insensitive). |
| `AZURE_RESOURCE_ID` | — | _(none)_ | Single explicit ARM resource id; when set it is the only resource filter. |
| `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` | — | — | Service principal (else use `az login`). |
| `PORTAL_STORAGE_STATE` | — | `./.auth/state.json` | Portal session path. |
| `SIGNED_IN_URL_INCLUDES` | — | `portal.azure.com` | URL substring that marks a signed-in portal; a login redirect fails loud instead of being captured. |
| `PORTAL_LOGIN_TIMEOUT_MS` | — | `180000` | Wait budget for interactive `auth:capture` sign-in and the pre-run probe. |
| `TRUSTLENS_TRIGGER` | — | `manual` | Run provenance recorded in `automation-summary.json`: `manual` \| `schedule` \| `workflow_dispatch`. Provenance only — never changes verdicts or which stages run. |
| `EVIDENCE_MODE` | — | `failures` | `failures` \| `all` \| `none`. |
| `EVIDENCE_CONCURRENCY` | — | `2` | Concurrent captures; each runs in its own isolated browser context to avoid portal token-refresh races. Raise for speed, lower for reliability. |
| `MASK_SENSITIVE` | — | `true` | Master switch: mask subscription/tenant ids + emails in reports and screenshots. |
| `MASK_IN_EVIDENCE` | — | `true` | Apply in-DOM redaction to screenshots (requires `MASK_SENSITIVE`). |
| `MASK_REVEAL_START` | — | `8` | Leading chars kept when masking. |
| `MASK_REVEAL_END` | — | `4` | Trailing chars kept when masking. |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Missing required env var` | `.env` not filled | Copy `.env.example`, set values. |
| `'az' is not recognized` | Azure CLI not on PATH | Install via winget, then reopen the terminal. |
| `AADSTS50076` on `az login` | MFA required across tenants | Use `az login --tenant <TENANT_ID>` (add `--use-device-code` if needed). |
| `CredentialUnavailableError` | No data-plane auth | `az login`, or set SP env vars. |
| Evidence step fails with `ENOENT ... .auth/state.json` | Findings need evidence but no portal session captured | Run `npm run auth:capture`, or set `EVIDENCE_MODE=none` to generate reports without screenshots. |
| Portal login shows *"retry with a different device / authentication method"* | Automation detection blocking a personal Microsoft account | Use a work/school (Entra) account for `auth:capture`. |
| Evidence step redirects to login | `storageState` expired | Re-run `npm run auth:capture`. |
| Some captures on a large run show a sign-in error | Portal session lapsed mid-run | Each capture runs in its own isolated context and retries a login bounce once; if many fail, re-run `npm run auth:capture` for a fresh session before the run and/or lower `EVIDENCE_CONCURRENCY`. |
| 429 errors in logs | Throttling | Automatic backoff; lower `EVIDENCE_CONCURRENCY`. |
| Empty findings | No matching resources / wrong subscription | Verify `AZURE_SUBSCRIPTION_IDS` + query type. |
| Screenshot has no highlight | Value label not located | Full-blade fallback captured; check `evidenceError`. |

## CI notes

- Run the data path (`npm test`) as a gate — no interactive login required if a
  service principal + Reader are configured.
- For evidence in CI, provision a refreshed `storageState` via a dedicated
  automation account; store it as a secure file artifact.
- Keep `EVIDENCE_CONCURRENCY` low in CI to avoid portal throttling.
