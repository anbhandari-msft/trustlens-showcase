## Summary

<!-- What changes, why it is needed, and what remains unchanged? -->

## Scope

- **Implemented:**
- **Out of scope:**

## Architecture and behavior

- [ ] Deterministic rules remain the only source of compliance verdicts.
- [ ] Discovery, validation, evidence, reporting, and orchestration boundaries
      remain intact.
- [ ] The change uses the smallest existing pattern without speculative
      abstractions.
- [ ] Downstream evidence/AI/export failure cannot erase deterministic results.

## Security and compliance

- [ ] No credentials, storage state, real identifiers, generated evidence, or
      reports are included.
- [ ] Tests and examples use synthetic values.
- [ ] Untrusted values are escaped/validated at KQL, HTML, and AI boundaries.
- [ ] AI inputs are masked/minimized and AI output is clearly labeled as a
      human-verified draft, if applicable.
- [ ] HITRUST wording and control content are authorized and do not imply
      certification, if applicable.

## Contract updates

- [ ] TypeScript models, JSON Schemas, rules, reporters, examples, and docs were
      updated together where applicable.
- [ ] `.env.example` and `.gitignore` remain safe and accurate.
- [ ] Backward compatibility and output-shape changes are documented.

## Validation

<!-- Check only commands or live paths actually exercised. -->

- [ ] Focused tests:
- [ ] `npm run typecheck`
- [ ] `npm test` (required environment available)
- [ ] Live Azure data path, if applicable
- [ ] Portal evidence capture, if applicable
- [ ] Azure OpenAI integration, if applicable
- [ ] Azure DevOps dry-run/live publishing, if applicable
- [ ] Diff reviewed for accidental changes and sensitive information

## Known limitations or follow-ups

<!-- Do not hide pre-existing failures or unvalidated live paths. -->
