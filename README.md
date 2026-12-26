# TrustLens

[![CI](https://github.com/anbhandari-msft/trustlens-showcase/actions/workflows/ci.yml/badge.svg)](https://github.com/anbhandari-msft/trustlens-showcase/actions/workflows/ci.yml)

_Automating Azure compliance validation, visual evidence collection, and remediation planning with responsible AI._

> Personal project. Not an official Microsoft product, and not a HITRUST certification or assessment tool.

**Project page:** [anbhandari-msft.github.io/trustlens-showcase](https://anbhandari-msft.github.io/trustlens-showcase/) — an interactive walkthrough of the pipeline, architecture decisions, test coverage, lessons learned, and the demo video.

## Overview

Collecting audit-ready compliance evidence for Azure is slow and error-prone: engineers manually screenshot portal blades, transcribe configuration values, and hope nothing drifted between capture and report. TrustLens removes that manual toil.

- **Deterministic validation, not guesswork.** TrustLens reads authoritative configuration from **Azure Resource Graph** and evaluates it against deterministic, rule-based checks. **The rules — never AI — make every compliance pass/fail decision.**
- **Visual proof on top of data.** **Playwright** captures annotated portal screenshots for findings, so each result is backed by both structured data and human-verifiable pixels.
- **Safe by default.** Sensitive identifiers (subscription/tenant IDs, emails) are masked in both reports and evidence images.
- **Portable reports.** Results are emitted as JSON, HTML, and PDF.

> Design principle: **validate on data, prove on pixels.**

AI assistance is **optional and off by default**. When enabled, AI only **explains** deterministic findings and **drafts** remediation guidance for failed checks — it never decides compliance, and every draft is labelled for human verification. Broader HITRUST control coverage remains a **roadmap item**; current and future coverage is described as **HITRUST-aligned** / **mapped to selected HITRUST controls**, not as a complete HITRUST certification platform.

**Scope boundary.** TrustLens automates evidence collection and validation for the **technically testable, config-observable** slice of a framework — it is an evidence accelerator, not an assessment engine, and does not replace an assessor or a GRC platform. Obligations that a config read plus a screenshot cannot prove — organizational/procedural controls, evidence outside the Azure Portal, and anything requiring human judgment — are explicitly out of scope and left to people.

## Implemented Today

- Azure Resource Graph discovery for **Storage Accounts** and **Azure Key Vaults** across subscriptions (network security groups and firewalls are also supported).
- **Deterministic, rule-based** configuration validation.
- **Playwright** visual evidence capture with mismatch annotation.
- **HITRUST control-mapping foundation**: rules may carry approved, selected control metadata that is surfaced in reports (deterministic metadata; never affects the verdict).
- **Optional AI enrichment** (Azure OpenAI): grounded, masked, schema-validated draft explanations and remediation guidance for failed findings, clearly labelled for human verification. Off by default; deterministic reports are produced unchanged when AI is disabled or unavailable.
- **Deterministic remediation export**: failed findings become Azure DevOps–ready remediation candidates written as canonical JSON and an injection-safe CSV (masked, with the optional AI draft attached). On by default; failure-safe.
- **Azure DevOps publishing** (optional, off by default): convert remediation candidates into work-item JSON Patch payloads; **dry-run** writes an inspectable payloads file, and live mode idempotently creates one work item per candidate — tagged by resource, type, and severity, with the finding's evidence screenshot attached to the item. The only write path — uses separate, runtime-only credentials; failure-safe.
- **Sensitive-value masking** in reports and evidence (and independently on all AI inputs).
- **JSON, HTML, and PDF** compliance reports.
- Evidence session validation, retries, and bounded concurrency.
- **Ambient scheduled pipeline** (Azure DevOps, `azure-pipelines.yml`): unattended discover → validate → report → remediation → optional ADO publish on a schedule, with a counts-only `automation-summary.json` review signal. Masked reports (and opt-in masked evidence) are published as separate pipeline artifacts.

## Roadmap

_Planned — not yet implemented:_

- Curated **HITRUST control mappings** applied to the shipped Storage/Key Vault/network rule sets (the mapping foundation exists; approved control IDs are pending).
- **Control-centric coverage view**: aggregate each mapped control's rule results and explicitly flag non-automatable obligations as _manual attestation required_ (reporting only; never changes verdicts).
- Compliance **dashboard**.

## Architecture

```mermaid
flowchart LR
  ARG[Azure Resource Graph<br/>Reader-only] --> V[Declarative JSON rules<br/>decide pass / fail]
  V --> E[Playwright evidence<br/>masked + annotated]
  E --> R[JSON / HTML / PDF reports]
  R -.optional.-> AI[AI draft explanation<br/>cannot change verdicts]
  R -.optional.-> X[Remediation export<br/>JSON / CSV]
  X -.optional.-> ADO[Azure DevOps work items<br/>dry-run first]
```

Solid arrows are the deterministic core; dotted stages are switchable and
failure-safe — a failure there never removes the report.

## Why this architecture

- **Azure Resource Graph** provides authoritative, cross-subscription configuration data in a single paginated query — no dependency on portal DOM structure for correctness.
- **Playwright** provides visual evidence and mismatch highlighting.
- Validation logic and evidence generation are **decoupled**, so portal UI changes can only affect screenshots, never compliance correctness.

See [docs/01-architecture-decision.md](docs/01-architecture-decision.md) for the full comparison of the three candidate approaches.

## Quick start

> Prerequisites: Node.js ≥ 18, Azure CLI, and an Entra (work/school) account with **Reader** on the target subscription. Full setup, prerequisites, and troubleshooting live in [docs/13-runbook.md](docs/13-runbook.md).

```bash
# 1. Install
npm install
npx playwright install chromium

# 2. Sign in to Azure
az login --tenant <TENANT_ID>

# 3. Configure — copy the template, then set AZURE_TENANT_ID + AZURE_SUBSCRIPTION_IDS in .env
cp .env.example .env

# 4. (Optional) Provision a test Storage Account that exercises every rule
./scripts/provision-test-data.ps1      # PowerShell; tear down later with ./scripts/teardown-test-data.ps1

# 5. Capture a reusable portal session (one-time, interactive)
npm run auth:capture

# 6. Run a compliance sweep (discover -> validate -> evidence -> report)
npm run compliance
```

Outputs are written to `output/`:

```
output/
├── evidence/           # annotated PNG screenshots (failures by default)
└── reports/
    ├── compliance.json
    ├── compliance.html
    ├── compliance.pdf
    ├── automation-summary.json   # counts-only run summary (provenance + reviewRequired)
    ├── remediation.json          # ADO-ready remediation candidates
    └── remediation.csv           # injection-safe CSV
```

Against the provisioned test data (a Storage account plus an NSG, both created by default), expect **13 checks, 3 failing** (STG-TLS-001, SUB-ID-002, and NSG-INB-001 fail by design). Sensitive identifiers and emails are **masked by default** — set `MASK_SENSITIVE=false` to see raw values.

### Optional: AI-drafted explanations

AI enrichment is **off by default**. To add grounded, human-verifiable draft explanations and remediation guidance for **failed** findings, deploy a model (e.g. `gpt-5-mini`) on an Azure OpenAI / AI Foundry resource and set in `.env`:

```
AI_ENRICHMENT=true
AZURE_OPENAI_ENDPOINT=https://<your-foundry>.cognitiveservices.azure.com/
AZURE_OPENAI_DEPLOYMENT=<your-deployment-name>
# Authenticate with `az login` (DefaultAzureCredential), or set AZURE_OPENAI_API_KEY.
```

Then run `npm run compliance` as usual. The HTML/PDF/JSON reports gain an **AI Draft** section per failed finding, always carrying the disclaimer _"AI-generated draft. Verify accuracy and applicability before acting."_ AI **never** changes a verdict; if AI is disabled or unreachable, deterministic reports are produced unchanged. All AI inputs are masked/minimized independently of `MASK_SENSITIVE`.

### Remediation export

On by default, every run also writes Azure DevOps–ready remediation candidates for the **failed** findings to `output/reports/remediation.json` (canonical) and `remediation.csv` (flat, spreadsheet/ADO-import friendly). Each candidate is deterministic — a stable `candidateId`, suggested title/description, priority, tags, acceptance criteria, control mappings, evidence path, and the optional AI draft — masked exactly like the reports. The CSV is escaped and guarded against formula/CSV injection; evidence is referenced by path only. Set `REMEDIATION_EXPORT=false` to skip it. See [docs/08-reporting.md](docs/08-reporting.md#remediation-export).

### Publishing to Azure DevOps

Off by default. When `ADO_PUBLISH=true`, TrustLens turns the remediation candidates into Azure DevOps work items. It stays in **dry-run** (writing `output/reports/devops-payloads.json` — the exact JSON Patch payloads, no network calls) until you set `ADO_DRY_RUN=false` and configure the target:

```
ADO_PUBLISH=true
ADO_DRY_RUN=false
AZURE_DEVOPS_ORG_URL=https://dev.azure.com/<your-org>
AZURE_DEVOPS_PROJECT=<your-project>
AZURE_DEVOPS_WORK_ITEM_TYPE=Issue
# Authenticate with `az login` (DefaultAzureCredential), or set AZURE_DEVOPS_PAT.
```

This is the only **write** path and uses **separate, runtime-only** credentials (a PAT with _Work Items: Read & Write_, or `DefaultAzureCredential`) — independent of the Reader access used for discovery/evidence. Each work item stores its `candidateId` as a tag, so re-runs are **idempotent** (existing items are skipped unless `ADO_FORCE=true`). The stage is failure-safe: a publish failure never affects the reports or export. See [docs/08-reporting.md](docs/08-reporting.md#azure-devops-publishing).

## Running the tests

The Playwright suite runs fully offline — no Azure account or portal session
needed:

```bash
npm ci
npx playwright install chromium
npm run typecheck
npm test
```

- **Unit specs** cover rule operators, KQL query building and escaping, masking,
  report rendering, AI output validation, remediation export, and Azure DevOps
  payloads.
- **Browser specs** (`tests/*.browser.spec.ts`) drive real Chromium against
  synthetic pages: in-page masking across frames and inputs, annotated evidence
  screenshots, and HTML report → PDF rendering.
- **Live spec** (`tests/compliance.spec.ts`) queries real Azure Resource Graph
  and is skipped unless `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_IDS` are set.

Open `output/reports/playwright/index.html` after a run to see the annotated
evidence and report screenshots attached to the browser specs.

## Documentation

| Doc | Topic |
|---|---|
| [00-overview.md](docs/00-overview.md) | Problem statement, goals, glossary |
| [01-architecture-decision.md](docs/01-architecture-decision.md) | 3-option comparison + decision |
| [02-architecture.md](docs/02-architecture.md) | System design & data flow |
| [03-authentication.md](docs/03-authentication.md) | Data-plane + portal auth |
| [04-resource-graph-queries.md](docs/04-resource-graph-queries.md) | KQL catalog & property mapping |
| [05-rule-authoring-guide.md](docs/05-rule-authoring-guide.md) | Writing compliance rules |
| [06-page-object-model.md](docs/06-page-object-model.md) | Portal navigation POM |
| [07-evidence-annotation.md](docs/07-evidence-annotation.md) | Screenshot highlighting |
| [08-reporting.md](docs/08-reporting.md) | JSON / HTML / PDF |
| [09-error-handling.md](docs/09-error-handling.md) | Failure taxonomy & retries |
| [10-scalability.md](docs/10-scalability.md) | Scaling to thousands of resources |
| [11-security-compliance.md](docs/11-security-compliance.md) | RBAC, secrets, data handling |
| [13-runbook.md](docs/13-runbook.md) | Operate & troubleshoot |
| [references.md](docs/references.md) | External sources |
| [adr/](docs/adr/) | Architecture Decision Records |

## Tech stack

TypeScript · Node.js ≥ 18 · Playwright · `@azure/identity` · `@azure/arm-resourcegraph`

## License

MIT — see [LICENSE](LICENSE).
