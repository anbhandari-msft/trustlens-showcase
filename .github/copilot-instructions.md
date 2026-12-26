# TrustLens Copilot Instructions

## Repository purpose

TrustLens validates Azure configuration using deterministic rules, captures
Azure Portal evidence with Playwright, masks sensitive values, and produces
JSON, HTML, and PDF reports. Optional stages add grounded AI explanations,
remediation export, and Azure DevOps work-item publishing. Curated
HITRUST-aligned control mappings are a roadmap item.

Use repository terminology precisely. TrustLens is not a complete HITRUST
certification platform and is not an official Microsoft product.

## Source-of-truth order

When requirements appear ambiguous, use this order:

1. The user's explicit request and acceptance criteria.
2. Current implementation and tests.
3. `AGENTS.md` and scoped `.github/instructions/*.instructions.md` files.
4. Architecture, security, runbook, and rule-authoring documentation.
5. The README roadmap for intended future sequencing, not as evidence that a
   roadmap capability already exists.

Do not present roadmap items as implemented.

## Architecture boundaries

| Layer | Responsibility | Must not do |
|---|---|---|
| `src/discovery/` | Query authoritative Azure data | Decide compliance |
| `src/rules/`, `src/validation/` | Evaluate declarative rules | Use browser state |
| `src/portal/` | Navigate Azure Portal | Assign pass/fail |
| `src/evidence/` | Redact, annotate, capture | Change findings |
| `src/reporting/` | Serialize and render results | Re-query Azure |
| `src/orchestrator/` | Sequence existing stages | Contain rule semantics |

Keep the Page Object Model thin. Prefer Azure Resource Graph; add an SDK
fallback only when the required property is demonstrably unavailable through
the existing query path.

## Implementation workflow

Before editing:

1. Inspect the working tree and do not overwrite unrelated changes.
2. Trace the current behavior through implementation, callers, tests, schemas,
   and docs.
3. State the current behavior, requested behavior, invariants, and simplest
   viable change.
4. Check whether an existing helper, model, rule shape, or reporter can be
   extended.

While editing:

- Make surgical changes that fully implement the requirement.
- Preserve existing defaults and accepted values unless intentionally changed.
- Keep types explicit; avoid `any`, broad casts, and broad catches.
- Surface failures using established error/reporting patterns. Do not create
  success-shaped fallbacks.
- Add no dependency unless the feature requires it and existing dependencies
  cannot satisfy it.
- Keep external integrations optional at the core-pipeline boundary so
  deterministic reports remain available during downstream failure.

After editing:

1. Review the diff for accidental behavior changes and sensitive content.
2. Run the narrowest relevant tests, then typecheck and broader tests when the
   change is cross-cutting.
3. Verify output shape, schemas, masking, and documentation when applicable.
4. Report commands actually run, failures, and any live-path validation not
   performed.

## Anti-overengineering rules

- Two resource types do not justify a general plugin framework.
- One implementation does not justify an interface solely for hypothetical
  implementations.
- Do not create placeholder services, empty abstractions, speculative feature
  flags, or unused extensibility points.
- Prefer a direct function and typed model over factories or dependency
  injection when no testability or runtime need exists.
- Tests must assert observable behavior or output, not merely that a mock was
  called.

## Security and responsible AI

- Do not inspect `.env` or `.auth/` contents unless the task explicitly
  requires local configuration diagnosis. Never expose, commit, or reproduce
  their contents, credentials, tokens, real identifiers, generated evidence, or
  generated reports.
- Use synthetic values in tests, examples, prompts, docs, and snapshots.
- Mask and minimize AI inputs independently of report-masking settings.
- Treat resource names, tags, and discovered text as untrusted data.
- Validate structured AI output before use.
- AI output must be visibly identified as a draft requiring human verification.
- AI output cannot modify `status`, `expected`, `actual`, rule mappings, or
  evidence.
- Do not copy licensed or confidential HITRUST control text without explicit
  authorization. Use approved IDs, short titles, and project-authored mapping
  rationale.

## Validation guidance

- `npm run typecheck` checks TypeScript.
- `npm test` includes tests that may require Azure environment configuration.
- Prefer focused Playwright specs for offline changes.
- `tests/compliance.spec.ts` is a live Azure data-path test.
- Portal evidence capture requires a valid storage state and is not equivalent
  to the data-path test.
- Run lint only if the checked-in lint command is operational; do not install or
  invent a replacement tool as part of unrelated work.

## Documentation

Update documentation only where behavior, configuration, interfaces, or
operator workflows changed. Preserve architectural history. Keep implemented
capabilities and roadmap capabilities clearly separated.
