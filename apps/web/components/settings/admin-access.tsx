'use client';

import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { clearAdminToken, getAdminToken, setAdminToken } from '@/lib/session';

/** Reads sessionStorage without a hydration mismatch: the server renders "not set", the browser then reads the real value. */
function useHasToken(): boolean {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('storage', notify);
      return () => { window.removeEventListener('storage', notify); };
    },
    () => getAdminToken() !== undefined,
    () => false,
  );
}

export function AdminAccess() {
  const hasToken = useHasToken();
  const [draft, setDraft] = useState('');
  // Changing the token re-renders this component, and useSyncExternalStore re-reads sessionStorage on that render.
  const [, setTick] = useState(0);
  const refresh = () => { setTick((t) => t + 1); };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Administrator access</CardTitle>
        <CardDescription>
          Changing AI settings needs the administrator token. It is kept for this browser tab only and is never shown again.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm">
          {hasToken ? 'Administrator access is active for this tab.' : 'Administrator access is not set for this tab.'}
        </p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const token = draft.trim();
            if (token.length === 0) return;
            setAdminToken(token);
            setDraft('');
            refresh();
          }}
        >
          <label className="text-sm">
            <span className="block text-muted-foreground">Administrator token</span>
            <input
              type="password"
              autoComplete="off"
              value={draft}
              onChange={(e) => { setDraft(e.target.value); }}
              className="mt-1 w-72 rounded-md border border-input bg-card px-3 py-2 text-sm"
            />
          </label>
          <Button type="submit" variant="outline" disabled={draft.trim().length === 0}>
            Use for this tab
          </Button>
          {hasToken && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                clearAdminToken();
                refresh();
              }}
            >
              Clear
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
