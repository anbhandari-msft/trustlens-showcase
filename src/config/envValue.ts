/**
 * An Azure DevOps pipeline macro `$(VAR)` that references an **undefined**
 * variable is passed to the process verbatim — ADO does not blank it. Treat a
 * value that is entirely such an unexpanded macro as absent, so an undefined
 * optional variable never becomes a real (garbage) value. Without this, e.g. an
 * unset `AZURE_DEVOPS_PAT` would arrive as the literal string
 * `"$(AZURE_DEVOPS_PAT)"` and force a Basic-auth 401 instead of the keyless AAD
 * fallback; an unset org/project would make a half-configured live publish POST
 * to a bogus URL. Only a whole-value macro reference is blanked; a partially
 * expanded value is left untouched.
 *
 * Pure and dependency-free (no dotenv, no eager config build) so it is unit
 * testable without Azure credentials or portal state.
 */
const UNEXPANDED_MACRO = /^\$\([A-Za-z0-9_.]+\)$/;

export function sanitizeEnvValue(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '' || UNEXPANDED_MACRO.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * What kicked off this run. Provenance only — it never changes verdicts or which
 * stages run. `manual` is a human invocation; `schedule`/`workflow_dispatch`
 * mark the ambient (unattended) trigger paths. See
 * docs/13-runbook.md (Ambient scheduled runs).
 */
export type TrustLensTrigger = 'manual' | 'schedule' | 'workflow_dispatch';

export function parseTrigger(value: string): TrustLensTrigger {
  if (value === 'manual' || value === 'schedule' || value === 'workflow_dispatch') return value;
  throw new Error(
    `Invalid TRUSTLENS_TRIGGER: ${value}. Use manual | schedule | workflow_dispatch.`,
  );
}
