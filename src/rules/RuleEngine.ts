import fs from 'node:fs';
import path from 'node:path';
import { Rule } from './ruleTypes.js';

/**
 * Loads and merges rule files from the rules/ directory.
 * See docs/05-rule-authoring-guide.md for the schema.
 */
export class RuleEngine {
  private rules: Rule[] = [];

  loadFromDirectory(dir: string): this {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.rule.json'));
    for (const file of files) {
      const raw = fs.readFileSync(path.join(dir, file), 'utf8');
      const parsed = JSON.parse(raw) as Rule[];
      this.rules.push(...parsed.map((r) => this.resolveEnvExpected(r)));
    }
    return this;
  }

  loadRules(rules: Rule[]): this {
    this.rules.push(...rules.map((r) => this.resolveEnvExpected(r)));
    return this;
  }

  /**
   * Resolves `expectedFromEnv` to a concrete `expected` at load time so real
   * subscription/tenant IDs are supplied by the environment, never committed to
   * rule files. For a comma-separated var (e.g. AZURE_SUBSCRIPTION_IDS) the
   * first entry is used. Fails fast when the referenced var is unset.
   */
  private resolveEnvExpected(rule: Rule): Rule {
    if (!rule.expectedFromEnv) return rule;
    const raw = process.env[rule.expectedFromEnv];
    if (!raw || raw.trim() === '') {
      throw new Error(
        `Rule ${rule.id} references unset env var ${rule.expectedFromEnv}. See .env.example.`,
      );
    }
    return { ...rule, expected: raw.split(',')[0].trim() };
  }

  all(): Rule[] {
    return this.rules;
  }

  forType(resourceType: string | undefined): Rule[] {
    return this.rules.filter(
      (r) =>
        r.appliesToType === '*' ||
        (resourceType ?? '').toLowerCase() === r.appliesToType.toLowerCase(),
    );
  }

  byId(id: string): Rule | undefined {
    return this.rules.find((r) => r.id === id);
  }
}
