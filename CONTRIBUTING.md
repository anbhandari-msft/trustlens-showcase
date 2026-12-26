# Contributing

## Copilot and agent guidance

Repository-grounded guidance lives in:

- [`AGENTS.md`](AGENTS.md) for all coding agents.
- [`.github/copilot-instructions.md`](.github/copilot-instructions.md) for
  repository-wide GitHub Copilot behavior.
- [`.github/instructions/`](.github/instructions/) for path-specific rules.

These files encode existing architecture and quality expectations; they do not
replace the source, tests, schemas, or product documentation.

## Development setup

```bash
npm install
npx playwright install chromium
cp .env.example .env
```

## Project conventions

- **Keep the Page Object Model thin.** Navigation and screenshots only — never validation logic.
- **Add compliance checks as data, not code.** New rules go in `rules/*.rule.json` and are validated against [docs/schemas/compliance-rule.schema.json](docs/schemas/compliance-rule.schema.json).
- **Resource Graph is the source of truth.** Only reach for an SDK fallback adapter (`src/validation/fallbacks/`) when a property is genuinely not projectable via KQL.
- **Fail soft per resource.** A single bad resource must never abort a run.

## Quality gates

```bash
npm run typecheck
npm test
```

## Adding a new resource type

1. Add a KQL projection in `src/discovery/queries.ts`.
2. Add rule file(s) in `rules/`.
3. (Optional) Add a resource-specific Page Object under `src/portal/resources/`.
4. Wire the query into `src/orchestrator/runCompliance.ts`.

See [docs/05-rule-authoring-guide.md](docs/05-rule-authoring-guide.md).

## Architecture decisions

Significant changes should be captured as an ADR in [docs/adr/](docs/adr/) using
[docs/adr/ADR-template.md](docs/adr/ADR-template.md).
