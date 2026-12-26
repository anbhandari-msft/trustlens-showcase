---
applyTo: "rules/**/*.json,src/rules/**/*.ts,src/validation/**/*.ts,src/discovery/queries.ts,docs/schemas/compliance-rule.schema.json,docs/05-rule-authoring-guide.md"
---

# Rule and Validation Instructions

- Add compliance checks as declarative rule data, not conditional code in the
  orchestrator or reporters.
- Keep rule IDs stable and use one observable assertion per rule.
- `appliesToType` must prevent rules from running against unrelated resource
  types.
- Every rule field must be projected by the relevant Azure Resource Graph
  query, with a type matching the rule's expected value and operator.
- Prefer Azure Resource Graph. An SDK fallback requires evidence that the
  property is unavailable or unreliable in ARG and must remain a targeted
  adapter.
- Update `Rule`, the compliance-rule JSON Schema, findings/report schemas,
  examples, docs, and tests together when the rule shape changes.
- Keep optional metadata backward-compatible unless migration is explicitly in
  scope.
- Escape or reject user-supplied KQL selectors using the established query
  builder safeguards. Never concatenate unchecked input.
- Deterministic validation is pure and browser-independent.
- AI-generated text must not become a rule input, expected value, operator,
  control mapping, or verdict.

For a new resource type, use the smallest established path: query projection,
rule file, focused tests, optional resource-specific portal behavior, and
orchestrator wiring. Do not introduce a plugin framework solely for anticipated
future resource types.
