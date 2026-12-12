import { afterEach, describe, expect, it } from 'vitest';
import { clearAdminToken, getAdminToken, setAdminToken } from './session';

describe('admin token session', () => {
  afterEach(() => {
    clearAdminToken();
  });

  it('stores the token for this tab only and clears it on request', () => {
    expect(getAdminToken()).toBeUndefined();
    setAdminToken('abc-test-token');
    expect(getAdminToken()).toBe('abc-test-token');
    clearAdminToken();
    expect(getAdminToken()).toBeUndefined();
  });
});
