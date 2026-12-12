import { describe, expect, it } from 'vitest';
import { validateValue } from './validators.js';

describe('validateValue', () => {
  it('accepts a money value with a currency', () => {
    expect(validateValue('money', 250000, 'USD')).toEqual({ status: 'valid', issues: [] });
  });

  it('marks money without a stated currency as unverified, not invalid', () => {
    const r = validateValue('money', 18.4, null);
    expect(r.status).toBe('unverified');
    expect(r.issues[0]).toMatch(/Currency is not stated/);
  });

  it('rejects negative money', () => {
    expect(validateValue('money', -5, 'GBP').status).toBe('invalid');
  });

  it('rejects an unparseable value', () => {
    expect(validateValue('money', null, null)).toEqual({ status: 'invalid', issues: ['Could not read this money value.'] });
  });

  it('rejects a date that is not a real calendar date', () => {
    expect(validateValue('date', '2026-02-30', null).status).toBe('invalid');
  });

  it('accepts a real ISO date', () => {
    expect(validateValue('date', '2026-11-12', null).status).toBe('valid');
  });

  it('rejects percentages above 100', () => {
    const r = validateValue('percent', 150, null);
    expect(r.status).toBe('invalid');
    expect(r.issues[0]).toMatch(/between 0 and 100/);
  });

  it('rejects a non-positive quantity', () => {
    expect(validateValue('number', 0, null).status).toBe('invalid');
  });
});
