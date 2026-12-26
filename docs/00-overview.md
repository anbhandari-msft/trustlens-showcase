# 00 — Overview

## Problem statement

A customer needs to demonstrate that their Azure estate meets a set of
configuration compliance requirements, and to produce **auditable visual
evidence** for each check. Manual portal inspection does not scale and produces
inconsistent, non-repeatable evidence.

The customer wants to:

1. Authenticate to `portal.azure.com` and the Azure control plane.
2. Discover Azure resources across subscriptions.
3. Validate resource properties, e.g.:
   - Storage accounts (existence, SKU)
   - TLS minimum version
   - Networking configuration (public access, default action)
   - Tags
4. Capture screenshots as evidence.
5. Highlight mismatched values in those screenshots.
6. Generate compliance reports (JSON / HTML / PDF).

## Goals

- Authoritative, repeatable compliance validation across hundreds+ of resources.
- Visual, human-verifiable evidence for every finding.
- Low long-term maintenance cost (minimal coupling to portal DOM).
- Extensible: new checks added as data (rules), not code.

## Non-goals

- Full functional UI test automation of the Azure Portal.
- Auto-fixing or enforcing changes on non-compliant Azure resources. (TrustLens
  reports findings and can export/route remediation to Azure DevOps, but never
  modifies Azure resources.)
- Replacing Azure Policy for enforcement (this is validation + evidence; see
  [references.md](references.md) for how it complements Policy).

## Core principle

> **Validate on data, prove on pixels.**
>
> Correctness comes from Azure Resource Graph (authoritative API data).
> Playwright is used only to generate and annotate visual evidence.

## Glossary

| Term | Meaning |
|---|---|
| **Resource Graph (ARG)** | Azure service exposing resource configuration via KQL. |
| **Rule** | A single declarative compliance check (`rules/*.rule.json`). |
| **Finding** | The result of evaluating one rule against one resource. |
| **Evidence** | An annotated portal screenshot proving a finding. |
| **Blade** | A panel/screen in the Azure Portal (e.g. Networking). |
| **storageState** | A Playwright file holding an authenticated portal session. |
