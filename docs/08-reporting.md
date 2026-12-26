# 08 — Reporting

Three artifacts are produced from the same `Finding[]`.

Report model: [../src/reporting/ReportModel.ts](../src/reporting/ReportModel.ts)

| Format | Audience | Use case | Implementation |
|---|---|---|---|
| **JSON** | Machines | CI gates, audit archive, downstream ingestion | [jsonReporter.ts](../src/reporting/jsonReporter.ts) |
| **HTML** | Humans | Review, shareable, inline evidence thumbnails | [htmlReporter.ts](../src/reporting/htmlReporter.ts) |
| **PDF** | Auditors | Formal, immutable evidence pack | [pdfReporter.ts](../src/reporting/pdfReporter.ts) |

## JSON

Schema: [schemas/compliance-report.schema.json](schemas/compliance-report.schema.json).

```jsonc
{
  "generatedAt": "2026-07-18T10:00:00.000Z",
  "subscriptionIds": ["..."],
  "summary": { "total": 42, "passed": 37, "failed": 5, "compliancePercent": 88 },
  "findings": [
    {
      "resourceName": "stgprod001",
      "ruleId": "STG-TLS-001",
      "field": "minTlsVersion",
      "expected": "TLS1_2",
      "actual": "TLS1_0",
      "status": "fail",
      "evidencePath": "output/evidence/stgprod001-STG-TLS-001.png"
    }
  ]
}
```

## HTML

Self-contained document with summary cards and a findings table. Evidence
screenshots are embedded as clickable thumbnails via **relative paths**, so the
`output/` folder is portable.

## PDF

Rendered from the HTML using Playwright's `page.pdf()` — the same Chromium engine,
no extra heavyweight dependency. This is the customer/auditor deliverable.

```mermaid
flowchart LR
    F[Finding array] --> RM[buildReport]
    RM --> J[compliance.json]
    RM --> H[compliance.html]
    H --> P[compliance.pdf]
```

## Optional AI enrichment

When `AI_ENRICHMENT=true`, each **failed** finding may carry an optional
`aiEnrichment` object drafted by Azure OpenAI (see the AI section of the README).
It is deterministic-safe metadata: it never contains or alters `status`,
`expected`, or `actual`, and carries `status` (`generated` | `disabled` |
`unavailable`), a `draft` (explanation, impact, remediation/validation steps,
assumptions), `provenance` (deployment + timestamp), and a mandatory
`disclaimer`. The HTML/PDF render this as an **AI Draft** column with the
verification disclaimer; the JSON serializes the same object. `redactReport`
scrubs any GUID/email a model may have echoed into the draft text.

## Remediation export

When `REMEDIATION_EXPORT=true` (default), a final stage after the reports turns
**failed** findings into Azure DevOps–ready remediation candidates, written to
`output/reports/remediation.json` (canonical) and `remediation.csv` (flat,
spreadsheet/ADO-import friendly).

Each candidate is **deterministic**: it is derived entirely from the failed
finding (plus its optional `aiEnrichment` draft) and introduces no new verdict
authority. Fields include a stable, non-reversible `candidateId`
(sha256 of the raw `resourceId` + `ruleId`), a suggested work-item `title`,
`description`, `priority` (a constant `Medium` today — rules carry no severity),
`tags` (`trustlens`, ruleId, resourceType, `framework:controlId`),
`acceptanceCriteria`, the `controlMappings`, the evidence path, and an optional
`ai` section present only when the finding had a **generated** draft (carrying
the mandatory disclaimer). Identifier and sensitive fields are masked exactly as
the reports are, so a candidate is safe to attach to a work item. The CSV escapes
every cell and neutralizes formula/CSV-injection leads (`= + - @`) so untrusted
resource names/tags cannot execute in a spreadsheet; evidence is referenced by
path only, never embedded. The stage is **failure-safe**: any error is logged and
never alters the authoritative reports above. Canonical schema:
[schemas/remediation-export.schema.json](schemas/remediation-export.schema.json).

## Azure DevOps publishing

When `ADO_PUBLISH=true` (default off), a final stage consumes the **same**
remediation candidates and turns each into an Azure DevOps work-item **JSON
Patch** document (`src/devops/workItemPayload.ts`). It stays in **dry-run** —
writing `output/reports/devops-payloads.json` and making no network calls — until
`ADO_DRY_RUN=false` and `AZURE_DEVOPS_ORG_URL`/`AZURE_DEVOPS_PROJECT` are set.

Live mode (`src/devops/publishRemediation.ts` over
`src/devops/azureDevOpsClient.ts`) creates one work item per candidate and stores
the `candidateId` as a `trustlens-candidate:<id>` tag; a WIQL lookup on that tag
makes re-runs **idempotent** (existing items are skipped unless `ADO_FORCE=true`).
The work-item body (HTML, all untrusted text escaped) carries the finding, mapped
controls, run timestamp, acceptance criteria, evidence path, and — when present —
the AI draft with its mandatory disclaimer. Each item is tagged for filtering
(`trustlens`, the rule id, the resource name, a short `type:<Kind>` label, the
full ARM type, and `severity:<Priority>`). When `ADO_ATTACH_EVIDENCE=true`
(default) and the finding has a captured screenshot (`EVIDENCE_MODE=failures|all`),
the PNG is uploaded and linked to the work item as an `AttachedFile` relation; an
upload failure is recorded but never blocks ticket creation. This is the only
**write** path and uses **separate, runtime-only** credentials (a PAT or
`DefaultAzureCredential`), never the Reader access used elsewhere. Secrets and
request/response bodies are never logged. The stage is **failure-safe**: any error
is logged and never alters the reports/export above.

## Masking

When `MASK_SENSITIVE` is on (default), the report is rendered from a masked deep
clone produced by `src/reporting/redact.ts` `redactReport(report)`: it masks
`subscriptionIds`, sensitive `expected`/`actual` values, and scrubs GUIDs/emails
out of `resourceId`, `resourceName`, and `evidenceError`. All three writers
(JSON/HTML/PDF) render the same masked clone, so the PDF inherits masking for
free. In-memory `Finding`s keep their real values (evidence capture has already
run). The HTML adds a footer note when `report.masked` is set.

## Secondary artifact

The Playwright test runner also emits its own HTML report under
`output/reports/playwright/` for engineering diagnostics (traces on failure).

## Retention

For audit purposes, archive the JSON + PDF + evidence PNGs together, keyed by
`generatedAt`. The JSON is the durable machine record; the PDF is the human/legal
record.
