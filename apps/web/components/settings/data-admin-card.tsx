'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DATA_RESET_PHRASE, DATA_SEED_PHRASE } from '@parseflow/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiRequestError } from '@/lib/api';
import { dataAdminKey, getDataAdminStatus, loadSampleProject, resetDatabase } from '@/lib/queries';

type Action = 'reset' | 'seed';

const COPY: Record<Action, { title: string; phrase: string; body: string; button: string }> = {
  reset: {
    title: 'Reset the database',
    phrase: DATA_RESET_PHRASE,
    body: 'This deletes every project, document, finding, correction and audit record, and the stored files. It cannot be undone.',
    button: 'Delete everything',
  },
  seed: {
    title: 'Load the sample project',
    phrase: DATA_SEED_PHRASE,
    body: 'This creates the Harbourview Commercial Tower sample project and uploads its sample files, which are then processed. It can be loaded once; reset first to load it again.',
    button: 'Load sample project',
  },
};

/** Reset and sample loading. Each action asks for its exact phrase, so a stray click changes nothing. */
export function DataAdminCard() {
  const queryClient = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const status = useQuery({ queryKey: dataAdminKey, queryFn: getDataAdminStatus });

  const finish = async (text: string, tone: 'ok' | 'error') => {
    setAction(null);
    setTyped('');
    setMessage({ tone, text });
    await queryClient.invalidateQueries();
  };
  const failed = (err: unknown) => {
    setMessage({ tone: 'error', text: err instanceof ApiRequestError ? err.message : 'The action could not be completed. Try again.' });
  };

  const reset = useMutation({
    mutationFn: resetDatabase,
    onSuccess: async (r) => {
      const plural = r.projectsDeleted === 1 ? 'project' : 'projects';
      const warn = r.filesFailed > 0 ? ` ${String(r.filesFailed)} stored files could not be removed; check the server log.` : '';
      await finish(`Deleted ${String(r.projectsDeleted)} ${plural}.${warn}`, r.filesFailed > 0 ? 'error' : 'ok');
    },
    onError: failed,
  });

  const seed = useMutation({
    mutationFn: loadSampleProject,
    onSuccess: async (r) => {
      const rejected = r.rejected > 0 ? `, ${String(r.rejected)} rejected` : '';
      await finish(`Sample project loaded: ${String(r.uploaded)} files uploaded${rejected}. Processing has started.`, 'ok');
    },
    onError: failed,
  });

  const busy = reset.isPending || seed.isPending;

  const s = status.data;
  const open = action ? COPY[action] : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Data</CardTitle>
        <CardDescription>Clear the database, or load the sample project to try the review flow.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {status.isPending && <p className="text-sm text-muted-foreground">Checking the data…</p>}
        {status.isError && (
          <p role="alert" className="text-sm text-destructive">
            The data status could not be loaded.
          </p>
        )}

        {s && (
          <>
            <p className="text-sm">
              {s.projects} {s.projects === 1 ? 'project' : 'projects'} and {s.documents} {s.documents === 1 ? 'document' : 'documents'} stored.
              {s.sampleProjectExists ? ' The sample project is loaded.' : ''}
            </p>

            {!s.enabled && (
              <p className="rounded border border-border bg-muted p-3 text-sm">
                Reset and sample loading are off on this server, so they cannot be used here. To turn them on, set{' '}
                <code className="font-mono text-xs">ALLOW_DATA_ADMIN=true</code> in the server's environment and restart it.
              </p>
            )}

            {s.enabled && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={s.sampleProjectExists || s.sampleFiles === 0 || busy}
                  title={s.sampleProjectExists ? 'The sample project is already loaded. Reset first to load it again.' : undefined}
                  onClick={() => {
                    setMessage(null);
                    setTyped('');
                    setAction('seed');
                  }}
                >
                  Load sample project
                </Button>
                <Button
                  variant="destructive"
                  disabled={busy || (s.projects === 0 && s.documents === 0)}
                  onClick={() => {
                    setMessage(null);
                    setTyped('');
                    setAction('reset');
                  }}
                >
                  Reset the database
                </Button>
              </div>
            )}
          </>
        )}

        {open && action && (
          <form
            className="space-y-3 rounded border border-border p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed !== open.phrase) return;
              if (action === 'reset') reset.mutate(typed);
              else seed.mutate(typed);
            }}
          >
            <h3 className="text-sm font-medium">{open.title}</h3>
            <p className="text-sm text-muted-foreground">{open.body}</p>
            <label className="block text-sm">
              <span>
                Type <code className="font-mono text-xs">{open.phrase}</code> to continue
              </span>
              <input
                autoFocus
                className="mt-1 h-9 w-full rounded border border-input bg-card px-2 font-mono text-sm"
                value={typed}
                onChange={(e) => { setTyped(e.target.value); }}
                autoComplete="off"
              />
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant={action === 'reset' ? 'destructive' : 'default'} disabled={typed !== open.phrase || busy}>
                {busy ? 'Working…' : open.button}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setAction(null);
                  setTyped('');
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}

        {message && (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${message.tone === 'error' ? 'text-destructive' : ''}`}>
            {message.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
