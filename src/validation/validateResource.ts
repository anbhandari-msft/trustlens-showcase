import { ResourceRecord } from '../model/ResourceRecord.js';
import { Finding } from '../model/Finding.js';
import { Rule } from '../rules/ruleTypes.js';
import { evaluate, resolveField } from '../rules/operators.js';

/**
 * Evaluates every applicable rule against a single resource and returns one
 * Finding per rule. Missing fields are recorded as failures (not thrown), so a
 * single incomplete resource never aborts the run. See docs/09-error-handling.md.
 */
export function validateResource(res: ResourceRecord, rules: Rule[]): Finding[] {
  const applicable = rules.filter(
    (r) =>
      r.appliesToType === '*' ||
      (res.type ?? '').toLowerCase() === r.appliesToType.toLowerCase(),
  );

  return applicable.map<Finding>((rule) => {
    const actual = resolveField(res as Record<string, unknown>, rule.field);
    const ok = evaluate(rule.operator, actual, rule.expected);
    return {
      resourceId: res.id,
      resourceName: res.name,
      resourceType: res.type,
      subscriptionId: res.subscriptionId,
      ruleId: rule.id,
      ruleDescription: rule.description,
      field: rule.field,
      expected: rule.expected ?? null,
      actual: actual ?? null,
      status: ok ? 'pass' : 'fail',
      sensitive: rule.sensitive,
      controlMappings: rule.controlMappings,
    };
  });
}
