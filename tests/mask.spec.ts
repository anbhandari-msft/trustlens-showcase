import { test, expect } from '@playwright/test';
import { maskString, maskEmail, scrub } from '../src/util/mask.js';

/**
 * Pure unit tests for sensitive-value masking. No env/browser/Azure dependency,
 * so they are fast and CI-safe. They lock in the style-A convention (reveal
 * first/last N, preserve structural chars) used across reports and evidence.
 */
test.describe('maskString — style A', () => {
  test('masks a GUID, preserving dashes and revealing first block + last 4', () => {
    expect(maskString('11111111-2222-3333-4444-555555555555', { start: 8, end: 4 })).toBe(
      '11111111-****-****-****-********5555',
    );
  });

  test('reveal counts are configurable', () => {
    expect(maskString('11111111-2222-3333-4444-555555555555', { start: 0, end: 4 })).toBe(
      '********-****-****-****-********5555',
    );
  });

  test('never reveals a value shorter than start+end', () => {
    expect(maskString('abcd', { start: 8, end: 4 })).toBe('****');
  });

  test('preserves structural characters', () => {
    expect(maskString('a@b.co', { start: 1, end: 0 })).toBe('a@*.**');
  });
});

test.describe('scrub — embedded identifiers', () => {
  test('masks a GUID embedded in a resource id, keeping the path', () => {
    const id =
      '/subscriptions/11111111-2222-3333-4444-555555555555/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/sa';
    expect(scrub(id, { start: 8, end: 4 })).toBe(
      '/subscriptions/11111111-****-****-****-********5555/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/sa',
    );
  });

  test('masks an email, revealing local-part start + domain shape, keeping @ and TLD', () => {
    expect(scrub('owner: synthuser1985@example.com')).toBe(
      'owner: synth********@e******.com',
    );
  });

  test('handles null/undefined safely', () => {
    expect(scrub(null)).toBe('');
    expect(scrub(undefined)).toBe('');
  });
});

test.describe('maskEmail — local start + domain shape', () => {
  test('reveals first 5 of local, first of host, keeps TLD', () => {
    expect(maskEmail('synthuser1985@example.com')).toBe('synth********@e******.com');
  });

  test('never reveals a whole short local part', () => {
    expect(maskEmail('joe@x.io')).toBe('***@*.io');
  });

  test('keeps a multi-label TLD final segment', () => {
    expect(maskEmail('a.user@mail.contoso.co.uk')).toBe('a.use*@m***.*******.**.uk');
  });
});
