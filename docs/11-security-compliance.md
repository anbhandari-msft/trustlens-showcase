# 11 — Security & Compliance

## Least-privilege access

- The automation identity needs only **Reader** on target subscriptions.
  Resource Graph honors Azure RBAC, so no write/contributor role is required.
- Portal session uses the same principal; prefer a dedicated automation account
  for unattended runs.

## Secret handling

- Secrets (`AZURE_CLIENT_SECRET`, etc.) come only from environment / `.env`.
- `.env` and `.auth/` are **git-ignored**. Never commit them.
- In CI, inject secrets via the platform secret store (not in source).
- Prefer **Managed Identity** or **workload identity federation** over client
  secrets where possible.

## Unattended (scheduled / ambient) runs

TrustLens supports a scheduled, unattended trigger (`azure-pipelines.yml`, see
[13-runbook.md](13-runbook.md#ambient-scheduled-runs)). The security
boundary is unchanged from an interactive run, with these additional guarantees:

- **Reader only, no resource mutation.** The scheduled identity uses an Azure
  Resource Manager service connection scoped to **Reader**. Deterministic rules
  decide pass/fail; the schedule only decides *when*. TrustLens never modifies
  Azure resources.
- **No portal state in CI.** Hosted runs use `EVIDENCE_MODE=none`; portal
  `storageState` is never uploaded to or generated in the pipeline. Visual
  evidence remains a local/operator step.
- **Write path stays separate and gated.** ADO publishing uses its own
  credential (a work-item-write PAT secret, or the service principal granted
  work-item write) — never the Reader Azure path. Scheduled publishing starts in
  `ADO_DRY_RUN=true` (no tickets) and is idempotent when enabled.
- **Human oversight is explicit.** Every created work item is tagged
  `AutomatedFinding` + `ReviewRequired` and opens with a human-review banner. The
  run emits `automation-summary.json` (aggregate counts + `reviewRequired`) as
  the review surface — it contains no identifiers, paths, payloads, or AI text.
- **Masked report artifact (permitted).** Repository policy explicitly permits
  publishing the **masked** report pack (`output/reports`, incl. the HTML/PDF/JSON
  reports and `automation-summary.json`) as the pipeline artifact. Masking is on
  by default (`MASK_SENSITIVE=true`): identifiers are masked and AI free-text is
  scrubbed. Portal storage state is never present (`EVIDENCE_MODE=none`). Treat
  the artifact as confidential and scope pipeline-artifact access accordingly.
- **Opt-in evidence (default off).** When `EVIDENCE_MODE=failures` is enabled, the
  portal session is supplied only via an access-controlled secure file
  (`trustlens-portal-state`), referenced by path, never printed or published.
  Captured `output/evidence/*.png` are portal screenshots — the most sensitive
  output — so they are published only as a **separate, confidential
  `trustlens-evidence` artifact**, kept apart from the report pack, and only when
  the pipeline is run with `captureEvidence=true`. A **fail-closed gate** inspects
  `automation-summary.json` before publishing: the evidence artifact is uploaded
  only when `evidence.masked === true` (masking was actually applied to the
  frames) and at least one screenshot exists. Any unmasked run, missing field, or
  parse error skips the publish with a warning, so an unmasked run can never
  publish screenshots. Treat `trustlens-evidence` as confidential and scope
  build-artifact access accordingly; the durable evidence surface remains the ADO
  work-item attachment. Refresh an expired session by re-running `auth:capture`
  and re-uploading the secure file; `evidence.degraded = true` in
  `automation-summary.json` signals the need.
- **No sensitive output in logs.** The pipeline must not print `.env`, tokens,
  auth headers, ADO payloads, finding details, or report contents.

## Data handling in evidence

Screenshots and reports may contain sensitive identifiers. Mitigations:

- **Masking is on by default** (`MASK_SENSITIVE=true`). Subscription ids, tenant
  ids, and emails are masked in both the reports (`src/reporting/redact.ts`) and
  the portal screenshots (`src/evidence/redactDom.ts`), using the style-A reveal
  in `src/util/mask.ts` (first 8 / last 4 kept, structure preserved). Rules
  evaluate on **real** values; masking is presentation-only. Set
  `MASK_SENSITIVE=false` for internal debugging.
  See [07-evidence-annotation.md](07-evidence-annotation.md).
- Store `output/` as a controlled artifact; treat evidence packs as confidential.
- Reports embed evidence via **relative paths** so archives stay self-contained
  and don't leak absolute host paths.

## OWASP considerations

Although this is not a public-facing web app, relevant OWASP Top 10 items:

| Risk | Mitigation |
|---|---|
| Broken access control | Reader-only RBAC; no write paths. |
| Cryptographic failures | No secrets in code/artifacts; HTTPS-only APIs. |
| Injection | KQL queries are static strings, not built from untrusted input; HTML report output is HTML-escaped (`escapeHtml`). |
| Security misconfiguration | `.env`/`.auth` git-ignored; least privilege. |
| Vulnerable components | Pin + audit dependencies (`npm audit`). |

## Prompt-injection / untrusted content

Resource names and tag values are treated as untrusted and **HTML-escaped**
before rendering into the HTML report to prevent script injection into the
evidence artifact.

## Auditability

- Every finding is traceable: rule id → resource id → evidence file.
- Reports are immutable once generated (archive JSON + PDF + PNGs together).
- Architecture decisions are recorded as ADRs in [adr/](adr/).

## Relationship to Azure Policy

This platform **validates and evidences**; it does not enforce. Azure Policy is
the enforcement mechanism. Use this tool to produce point-in-time, visual audit
evidence that complements Policy compliance state. See [references.md](references.md).
