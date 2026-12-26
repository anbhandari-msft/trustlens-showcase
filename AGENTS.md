# AGENTS.md

## Mission

Treat this repository as the source of truth for TrustLens. Ground changes in
the checked-in code, rules, schemas, tests, and documentation rather than in
generic Azure or compliance assumptions.

## Read before editing

For non-trivial work, inspect the affected implementation plus:

- `docs/02-architecture.md` for layer boundaries.
- `CONTRIBUTING.md` for supported change and validation paths.
- `docs/11-security-compliance.md` for data-handling requirements.
- `README.md` for implemented capabilities versus roadmap items.

## Non-negotiable invariants

- Azure Resource Graph data plus deterministic rules decide `pass` or `fail`.
- Playwright supplies visual evidence only; portal UI state never decides
  compliance.
- AI may explain deterministic findings and draft remediation. It must never
  assign, override, suppress, or reinterpret a compliance verdict.
- Rules remain declarative data in `rules/*.rule.json`.
- Sensitive identifiers, credentials, portal state, evidence, and generated
  reports must not be committed.
- A failure in evidence, AI enrichment, or downstream export must not erase an
  authoritative deterministic result.

## Change discipline

- Prefer the smallest complete change that follows an existing pattern.
- Search for existing helpers and models before introducing abstractions.
- Do not add plugin systems, factories, registries, generic frameworks, caches,
  queues, or new configuration unless the current requirement needs them.
- Keep discovery, validation, evidence, reporting, and orchestration concerns in
  their existing layers.
- Do not fix unrelated issues in the same change. Document blockers separately.
- Preserve backward compatibility unless the task explicitly changes behavior.

## Companion updates

Update the closest schema, test, sample configuration, and documentation when a
change alters:

- rule or report shape;
- supported environment variables;
- supported resource types or fields;
- generated reports, evidence, or operator-visible behavior;
- authentication, masking, AI, or export boundaries.

Significant architectural changes require an ADR under `docs/adr/`.

## Validation

Use only checked-in commands and the smallest test set that proves the change.
Run broader checks for cross-cutting changes. Never claim a live Azure, portal,
Azure OpenAI, or Azure DevOps path passed unless it was actually exercised with
the required runtime configuration.
