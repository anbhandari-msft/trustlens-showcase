import { Operator } from './ruleTypes.js';

/**
 * Coerces a value to boolean, tolerating the shapes Azure Resource Graph emits
 * for boolean properties: real booleans, numeric 1/0, and "true"/"false"
 * strings. Returns undefined for anything not boolean-like so callers can fall
 * back to strict comparison.
 */
function toBooleanLike(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === 0) return value === 1;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true') return true;
    if (v === 'false') return false;
  }
  return undefined;
}

/**
 * Pure comparison logic for rule evaluation. Kept side-effect free so it is
 * trivially unit-testable and parallelizable.
 */
export function evaluate(op: Operator, actual: unknown, expected: unknown): boolean {
  switch (op) {
    case 'eq':
      return equals(actual, expected);
    case 'neq':
      return !equals(actual, expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    case 'in':
      return Array.isArray(expected) && expected.includes(actual);
    case 'exists':
      return actual !== undefined && actual !== null && actual !== '';
    case 'regex':
      return new RegExp(String(expected)).test(String(actual));
    default:
      return false;
  }
}

/**
 * Equality that is tolerant of Azure Resource Graph's boolean encoding. When a
 * rule expects a boolean, both sides are normalized (1/0 and "true"/"false" are
 * treated as booleans) so a projected `1` still satisfies `expected: true`.
 * Falls back to strict equality for all other value types.
 */
function equals(actual: unknown, expected: unknown): boolean {
  if (typeof expected === 'boolean') {
    const a = toBooleanLike(actual);
    if (a !== undefined) return a === expected;
  }
  return actual === expected;
}

/**
 * Resolves a possibly-dotted field path against a record, e.g. "tags.owner".
 * Key matching is case-insensitive, mirroring Azure tag-key semantics (tag keys
 * are unique case-insensitively and preserved as authored), so a rule field
 * `tags.owner` still resolves a tag authored as `Owner`.
 */
export function resolveField(record: Record<string, unknown>, field: string): unknown {
  return field.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object') {
      return getCaseInsensitive(acc as Record<string, unknown>, part);
    }
    return undefined;
  }, record);
}

/** Looks up a key on an object, matching case-insensitively when no exact match exists. */
function getCaseInsensitive(obj: Record<string, unknown>, key: string): unknown {
  if (key in obj) return obj[key];
  const lower = key.toLowerCase();
  const match = Object.keys(obj).find((k) => k.toLowerCase() === lower);
  return match === undefined ? undefined : obj[match];
}
