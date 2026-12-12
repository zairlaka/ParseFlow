/**
 * Administrator token for this browser tab. Stored in sessionStorage (cleared when the tab closes) and never
 * rendered back to the page. This is demo-grade access control, not a substitute for real authentication.
 */
const KEY = 'parseflow.adminToken';

export function getAdminToken(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const value = window.sessionStorage.getItem(KEY);
  return value && value.length > 0 ? value : undefined;
}

export function setAdminToken(token: string): void {
  window.sessionStorage.setItem(KEY, token);
}

export function clearAdminToken(): void {
  window.sessionStorage.removeItem(KEY);
}
