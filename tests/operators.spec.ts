import { test, expect } from '@playwright/test';
import { evaluate, resolveField } from '../src/rules/operators.js';

/**
 * Pure unit tests for rule evaluation. No Azure or browser dependency, so these
 * are fast and CI-safe. They lock in the Azure Resource Graph boolean encoding
 * (1/0) and case-insensitive tag-key handling.
 */
test.describe('evaluate — boolean tolerance (ARG encodes bools as 1/0)', () => {
  test('eq treats numeric 1 as true', () => {
    expect(evaluate('eq', 1, true)).toBe(true);
    expect(evaluate('eq', 0, true)).toBe(false);
  });

  test('eq treats numeric 0 as false', () => {
    expect(evaluate('eq', 0, false)).toBe(true);
    expect(evaluate('eq', 1, false)).toBe(false);
  });

  test('eq accepts "true"/"false" strings', () => {
    expect(evaluate('eq', 'true', true)).toBe(true);
    expect(evaluate('eq', 'false', false)).toBe(true);
  });

  test('eq still honors real booleans', () => {
    expect(evaluate('eq', true, true)).toBe(true);
    expect(evaluate('eq', false, true)).toBe(false);
  });

  test('neq is the negation for boolean-like values', () => {
    expect(evaluate('neq', 1, true)).toBe(false);
    expect(evaluate('neq', 0, true)).toBe(true);
  });

  test('non-boolean expected keeps strict equality', () => {
    expect(evaluate('eq', 'TLS1_2', 'TLS1_2')).toBe(true);
    expect(evaluate('eq', 1, 1)).toBe(true);
    expect(evaluate('eq', 1, '1')).toBe(false);
  });
});

test.describe('evaluate — other operators', () => {
  test('exists', () => {
    expect(evaluate('exists', 'prod', undefined)).toBe(true);
    expect(evaluate('exists', null, undefined)).toBe(false);
    expect(evaluate('exists', '', undefined)).toBe(false);
  });

  test('numeric comparisons', () => {
    expect(evaluate('gte', 3, 2)).toBe(true);
    expect(evaluate('lte', 2, 3)).toBe(true);
  });

  test('in and regex', () => {
    expect(evaluate('in', 'b', ['a', 'b'])).toBe(true);
    expect(evaluate('regex', 'abc123', '^[a-z]+\\d+$')).toBe(true);
  });
});

test.describe('resolveField — case-insensitive tag keys', () => {
  const record = {
    minTlsVersion: 'TLS1_2',
    tags: { environment: 'prod', Owner: 'me@corp.com' },
  } as Record<string, unknown>;

  test('resolves a differently-cased tag key', () => {
    expect(resolveField(record, 'tags.owner')).toBe('me@corp.com');
  });

  test('resolves an exact-case key', () => {
    expect(resolveField(record, 'tags.environment')).toBe('prod');
  });

  test('resolves a top-level field', () => {
    expect(resolveField(record, 'minTlsVersion')).toBe('TLS1_2');
  });

  test('returns undefined for a missing key', () => {
    expect(resolveField(record, 'tags.missing')).toBeUndefined();
  });
});
