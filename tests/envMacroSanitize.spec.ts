import { test, expect } from '@playwright/test';
import { sanitizeEnvValue } from '../src/config/envValue.js';

// Guards the Azure DevOps `$(VAR)` literal-macro foot-gun: an undefined pipeline
// variable is passed through verbatim, and must be treated as absent so it never
// becomes a real (garbage) value (e.g. an unset AZURE_DEVOPS_PAT forcing a 401).

test('treats an unexpanded whole-value ADO macro as absent', () => {
  expect(sanitizeEnvValue('$(AZURE_DEVOPS_PAT)')).toBeUndefined();
  expect(sanitizeEnvValue('$(AZURE_DEVOPS_ORG_URL)')).toBeUndefined();
  // Macro names may contain dots (e.g. $(portalState.secureFilePath)).
  expect(sanitizeEnvValue('$(portalState.secureFilePath)')).toBeUndefined();
});

test('treats undefined and blank values as absent', () => {
  expect(sanitizeEnvValue(undefined)).toBeUndefined();
  expect(sanitizeEnvValue('')).toBeUndefined();
  expect(sanitizeEnvValue('   ')).toBeUndefined();
});

test('keeps real values and trims surrounding whitespace', () => {
  expect(sanitizeEnvValue('https://dev.azure.com/acme')).toBe('https://dev.azure.com/acme');
  expect(sanitizeEnvValue('  Issue  ')).toBe('Issue');
  expect(sanitizeEnvValue('true')).toBe('true');
});

test('leaves a partially expanded value untouched (only whole-macro is blanked)', () => {
  expect(sanitizeEnvValue('prefix-$(X)')).toBe('prefix-$(X)');
  expect(sanitizeEnvValue('$(X)-suffix')).toBe('$(X)-suffix');
});
