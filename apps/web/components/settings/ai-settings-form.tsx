'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AiSettingsPatch, SettingsView } from '@parseflow/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiRequestError } from '@/lib/api';
import { getAdminToken } from '@/lib/session';
import { settingsQueryKey, updateAiSettings } from '@/lib/queries';

interface Props {
  settings: SettingsView;
}

export const NO_TOKEN_MESSAGE = 'Add the administrator token above for this session before changing AI settings.';

export function AiSettingsForm({ settings }: Props) {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(settings.ai.enabled);
  const [mode, setMode] = useState(settings.ai.mode);
  const [fallbackOnTimeout, setFallbackOnTimeout] = useState(settings.ai.fallbackOnTimeout);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const canEnable = settings.aiConfigured;

  const save = useMutation({
    mutationFn: (patch: AiSettingsPatch) => {
      const token = getAdminToken();
      if (!token) throw new ApiRequestError(401, 'no_token', NO_TOKEN_MESSAGE);
      return updateAiSettings(patch, token);
    },
    onSuccess: async (updated) => {
      setMessage({ tone: 'ok', text: 'AI settings saved.' });
      queryClient.setQueryData(settingsQueryKey, updated);
      await queryClient.invalidateQueries({ queryKey: settingsQueryKey });
    },
    onError: (err) => {
      if (err instanceof ApiRequestError && err.status === 403) {
        setMessage({ tone: 'error', text: 'This token does not have administrator access.' });
      } else if (err instanceof ApiRequestError) {
        setMessage({ tone: 'error', text: err.message });
      } else {
        setMessage({ tone: 'error', text: 'The settings could not be saved. Try again.' });
      }
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI extraction</CardTitle>
        <CardDescription>
          AI is optional. It can only fill values that the rules did not find, and every AI value is marked for review. The API key is set on the server and is never shown here.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!canEnable && (
          <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {settings.aiUnavailableReason ?? 'AI is not configured on this server.'}
          </p>
        )}

        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            setMessage(null);
            save.mutate({ enabled, mode, fallbackOnTimeout });
          }}
        >
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={enabled}
              disabled={!canEnable || save.isPending}
              onChange={(e) => { setEnabled(e.target.checked); }}
            />
            <span>
              <span className="font-medium">Use AI extraction</span>
              <span className="block text-muted-foreground">Requires a key on the server. Off means rules only.</span>
            </span>
          </label>

          <fieldset className="space-y-2" disabled={!enabled || save.isPending}>
            <legend className="text-sm font-medium">Mode</legend>
            {(
              [
                ['disabled', 'Off', 'Rules only, even if the key is present.'],
                ['fallback', 'Fallback', 'Ask the model only for required fields the rules did not find.'],
                ['enhanced', 'Enhanced', 'Also ask for project-level fields missing from a document.'],
              ] as const
            ).map(([value, label, help]) => (
              <label key={value} className="flex items-start gap-3 text-sm">
                <input type="radio" name="ai-mode" value={value} checked={mode === value} className="mt-1" onChange={() => { setMode(value); }} />
                <span>
                  <span className="font-medium">{label}</span>
                  <span className="block text-muted-foreground">{help}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={fallbackOnTimeout}
              disabled={save.isPending}
              onChange={(e) => { setFallbackOnTimeout(e.target.checked); }}
            />
            <span>
              <span className="font-medium">Keep rule-based results when the model times out</span>
              <span className="block text-muted-foreground">A timeout never removes or changes a rule-based value.</span>
            </span>
          </label>

          <p className="text-sm text-muted-foreground">
            Model: <span className="font-mono">{settings.ai.model}</span>
          </p>

          {message && (
            <p role={message.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${message.tone === 'error' ? 'text-destructive' : ''}`}>
              {message.text}
            </p>
          )}

          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save AI settings'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
