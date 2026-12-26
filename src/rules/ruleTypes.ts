export type Operator = 'eq' | 'neq' | 'gte' | 'lte' | 'in' | 'exists' | 'regex';

/**
 * A deterministic, authored link from a rule to a selected compliance control.
 * This is metadata only: it never affects a finding's pass/fail verdict. Use
 * approved control IDs and short titles plus a project-authored rationale; do
 * not copy licensed or confidential control text. See docs/05-rule-authoring-guide.md.
 */
export interface ControlMapping {
  /** Framework the control belongs to, e.g. "HITRUST". */
  framework: string;
  /** Approved control identifier from an authorized source. */
  controlId: string;
  /** Approved short control title. */
  title: string;
  /** Project-authored explanation of why this rule maps to the control. */
  rationale: string;
}

/**
 * A single compliance rule. Rules are authored as JSON (see rules/*.rule.json)
 * so new checks can be added without code changes. See docs/05-rule-authoring-guide.md.
 */
export interface Rule {
  /** Stable identifier, e.g. STG-TLS-001. */
  id: string;
  /** Human-readable description used in reports and annotations. */
  description: string;
  /** ARM resource type this rule applies to, or '*' for all. */
  appliesToType: string;
  /** Field name on the projected ResourceRecord (supports dotted tag paths, e.g. tags.owner). */
  field: string;
  /** Comparison operator. */
  operator: Operator;
  /** Expected value (omit for `exists`). */
  expected?: unknown;
  /** Resolve `expected` from this env var at load time (keeps secrets out of git). */
  expectedFromEnv?: string;
  /** Mark this rule's expected/actual values as sensitive so they are masked in output. */
  sensitive?: boolean;
  /** Portal blade to deep-link into for evidence (e.g. configuration, networking, tags). */
  bladePath?: string;
  /** Text label to locate and highlight in the portal screenshot. */
  uiLabel?: string;
  /** Selected compliance controls this rule maps to (deterministic metadata; never affects the verdict). */
  controlMappings?: ControlMapping[];
}
