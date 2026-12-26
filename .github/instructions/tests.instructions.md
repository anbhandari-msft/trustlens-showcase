---
applyTo: "tests/**/*.ts,playwright.config.ts"
---

# Test Instructions

- Write or update the smallest test that proves the changed behavior before or
  alongside implementation.
- Test observable findings, report fields, masking, output files, errors, or
  query text—not only mock interactions.
- Use synthetic tenants, subscriptions, resources, emails, URLs, and findings.
  Never copy local `.env`, `.auth/`, evidence, report, or live Azure data into a
  fixture or snapshot.
- Keep pure unit specs independent of Azure credentials and portal state.
- Clearly identify live tests. Do not make an offline unit test depend on
  `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_IDS`, or `.auth/state.json`.
- Use existing Playwright configuration and patterns. Do not add a second test
  runner for convenience.
- For rule/query changes, cover applicability, expected/actual typing, selector
  escaping, and the no-selection/default path.
- For reporting changes, assert serialized structure and user-visible labels;
  verify PDF behavior through its HTML source unless PDF-specific behavior
  changed.
- For masking or AI-boundary changes, assert that raw identifiers are absent
  from emitted output and model inputs.
- For error handling, assert the explicit degraded state; do not accept silent
  success.

Run focused specs first. Run the broader suite only when required by the change
and with the environment needed by live specs.
