'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AiSettingsPatch, SettingsView } from '@parseflow/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiRequestError } from '@/lib/api';
import { settingsQueryKey, updateAiSettings } from '@/lib/queries';

interface Props {
  settings: SettingsView;
}

export const READ_ONLY_MESSAGE =
  'These settings are read-only on this server. Set ADMIN_API_TOKEN in the server environment and restart the API to allow changes.';

export function AiSettingsForm({ settings }: Props) {
  const queryClient = useQueryClient();
  // Without a key the switch is off, whatever was stored, and it cannot be turned on.
  const keyAvailable = settings.aiConfigured;
  const [enabled, setEnabled] = useState(keyAvailable && settings.ai.enabled);
  const [mode, setMode] = useState(settings.ai.mode);
  const [fallbackOnTimeout, setFallbackOnTimeout] = useState(settings.ai.fallbackOnTimeout);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const editable = settings.aiEditable;

  const save = useMutation({
    mutationFn: (patch: AiSettingsPatch) => updateAiSettings(patch),
    onSuccess: async (updated) => {
      setMessage({ tone: 'ok', text: 'AI settings saved.' });
      queryClient.setQueryData(settingsQueryKey, updated);
      await queryClient.invalidateQueries({ queryKey: settingsQueryKey });
    },
    onError: (err) => {
      setMessage({
        tone: 'error',
        text: err instanceof ApiRequestError ? err.message : 'The settings could not be saved. Try again.',
      });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI extraction</CardTitle>
        <CardDescription>
          AI only fills values the rules did not find, and every AI value is marked for review. The API key stays on the server.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {!keyAvailable && (
          <p role="status" className="rounded border border-border bg-muted px-3 py-2 text-sm">
            {settings.aiUnavailableReason ?? 'No Gemini API key is set on the server, so AI extraction cannot run.'}
          </p>
        )}
        {!editable && (
          <p role="status" className="rounded border border-border bg-muted px-3 py-2 text-sm">
            {READ_ONLY_MESSAGE}
          </p>
        )}

        <form
          className="space-y-6"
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
              checked={keyAvailable && enabled}
              disabled={!editable || !keyAvailable || save.isPending}
              onChange={(e) => {
                setEnabled(e.target.checked);
              }}
            />
            <span>
              <span className="font-medium">Use AI extraction</span>
              <span className="block text-muted-foreground">Needs a Gemini key on the server. Off means rules only.</span>
            </span>
          </label>

          <fieldset className="space-y-2" disabled={!editable || save.isPending}>
            <legend className="text-sm font-medium">Mode</legend>
            {(
              [
                ['disabled', 'Off', 'Rules only, even if the key is present.'],
                ['fallback', 'Fallback', 'Ask the model only for required fields the rules did not find.'],
                ['enhanced', 'Enhanced', 'Also ask for project-level fields missing from a document.'],
              ] as const
            ).map(([value, label, help]) => (
              <label key={value} className="flex items-start gap-3 text-sm">
                <input
                  type="radio"
                  name="ai-mode"
                  value={value}
                  checked={mode === value}
                  className="mt-1"
                  onChange={() => {
                    setMode(value);
                  }}
                />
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
              disabled={!editable || save.isPending}
              onChange={(e) => {
                setFallbackOnTimeout(e.target.checked);
              }}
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

          <Button type="submit" disabled={!editable || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save AI settings'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
