---
applyTo: "**"
---

# Security and Compliance Instructions

- Never commit or disclose `.env`, `.auth/`, tokens, secrets, PATs, connection
  strings, storage state, generated evidence, generated reports, or real Azure
  identifiers.
- Keep `.env.example` placeholder-only and keep sensitive/generated paths in
  `.gitignore`.
- Prefer `DefaultAzureCredential`, managed identity, or workload identity.
  Introduce secrets only through runtime configuration.
- Preserve Reader-only Azure access for validation/evidence. Any write path,
  including Azure DevOps publishing, requires separate least-privilege
  credentials and an explicit feature boundary.
- HTML-escape untrusted values and protect KQL construction from injection.
- Treat evidence packs as confidential even when identifiers are masked.
- Mask/minimize data before sending it to AI regardless of local report masking.
- Never send portal state, credentials, raw evidence pixels, arbitrary portal
  text, or unapproved control text to AI.
- Validate AI responses against a strict schema and label them:
  **AI-generated draft. Verify accuracy and applicability before acting.**
- Deterministic reports must survive evidence, AI, and export failures.
- When dependency manifests change, update the lockfile and review known
  vulnerabilities using existing ecosystem tooling.
