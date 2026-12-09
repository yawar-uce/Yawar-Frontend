import { describe, expect, it } from 'vitest';
import { emailMatches, normalizeEmail } from './deleteConfirm';

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Ana@Example.TEST \n')).toBe('ana@example.test');
  });
});

describe('emailMatches', () => {
  it('ignores case and surrounding spaces', () => {
    expect(emailMatches(' ANA@example.test ', 'ana@Example.test')).toBe(true);
  });

  it('rejects another address or a partial one', () => {
    expect(emailMatches('ana@example.test', 'beto@example.test')).toBe(false);
    expect(emailMatches('ana@example', 'ana@example.test')).toBe(false);
    expect(emailMatches('a na@example.test', 'ana@example.test')).toBe(false);
  });

  it('never matches an empty value, even against a missing email', () => {
    expect(emailMatches('', 'ana@example.test')).toBe(false);
    expect(emailMatches('   ', '')).toBe(false);
    expect(emailMatches('', undefined)).toBe(false);
  });
});
