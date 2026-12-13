'use client';

import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FLAG_TYPES, SEVERITIES, type Document, type FlagStatus, type FlagType, type Severity } from '@parseflow/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiRequestError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { FLAG_TYPE_LABELS, SEVERITY_TONE } from '@/lib/labels';
import { changeFlagStatus, flagKey, flagsKey, getFlag, listFlags } from '@/lib/queries';
import type { FlagDetail } from '@/lib/schemas';
import { ReviewDialog } from './review-dialog';

interface Props {
  projectId: string;
  documents: Document[];
  /** Set when the panel is opened from a file, so the list starts filtered to that file. */
  initialDocumentId?: string | null;
  onOpenSource: (documentId: string, page?: number) => void;
}

const STATUS_LABEL: Record<FlagStatus, string> = {
  open: 'Open',
  deferred: 'Deferred',
  resolved: 'Resolved',
};

const STATUS_FILTERS: ('open' | 'deferred' | 'resolved' | 'all')[] = ['open', 'deferred', 'resolved', 'all'];

const SELECT_CLASS = 'h-9 rounded border border-input bg-card px-2 text-sm';

export function FlagsPanel({ projectId, documents, initialDocumentId = null, onOpenSource }: Props) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<'open' | 'deferred' | 'resolved' | 'all'>('open');
  const [type, setType] = useState<FlagType | ''>('');
  const [severity, setSeverity] = useState<Severity | ''>('');
  const [documentId, setDocumentId] = useState<string>(initialDocumentId ?? '');
  const [openId, setOpenId] = useState<string | null>(null);
  const [transition, setTransition] = useState<{ flagId: string; to: 'open' | 'deferred' } | null>(null);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  // Stable, so the dialog's focus handling does not re-run on every render of this panel.
  const closeDialog = useCallback(() => {
    setOpenId(null);
  }, []);

  const flags = useQuery({
    queryKey: flagsKey(projectId, status === 'all' ? undefined : status, documentId || undefined),
    queryFn: () => listFlags(projectId, status === 'all' ? undefined : status, documentId || undefined),
  });
  const detail = useQuery({
    queryKey: openId ? flagKey(projectId, openId) : ['flag-none'],
    queryFn: (): Promise<FlagDetail> => getFlag(projectId, openId ?? ''),
    enabled: openId !== null,
  });

  const change = useMutation({
    mutationFn: (v: { flagId: string; to: 'open' | 'deferred'; note: string }) =>
      changeFlagStatus(projectId, v.flagId, { status: v.to, note: v.note }),
    onSuccess: async (_flag, v) => {
      setMessage({ tone: 'ok', text: v.to === 'deferred' ? 'Finding deferred. It stays on the list until resolved.' : 'Finding reopened.' });
      setTransition(null);
      setNote('');
      await queryClient.invalidateQueries({ queryKey: ['flags', projectId] });
    },
    onError: (err) => {
      setMessage({ tone: 'error', text: err instanceof ApiRequestError ? err.message : 'The change could not be saved. Try again.' });
    },
  });

  const names = new Map(documents.map((d) => [d.id, d.originalFilename]));
  const visible = (flags.data ?? []).filter((f) => (!type || f.type === type) && (!severity || f.severity === severity));
  const activeFile = documentId ? names.get(documentId) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Review findings</CardTitle>
        <CardDescription>
          Findings are raised when documents disagree, when something is missing, or when a value needs checking. The system does not choose
          between values; a reviewer does. A finding can be deferred while information is awaited, and reopened if it needs another look.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Filter findings by status" className="flex gap-2">
            {STATUS_FILTERS.map((s) => (
              <Button key={s} variant={status === s ? 'default' : 'outline'} size="sm" aria-pressed={status === s} onClick={() => { setStatus(s); }}>
                {s === 'all' ? 'All' : STATUS_LABEL[s]}
              </Button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Type</span>
            <select className={SELECT_CLASS} value={type} onChange={(e) => { setType(e.target.value as FlagType | ''); }}>
              <option value="">Any</option>
              {FLAG_TYPES.map((t) => (
                <option key={t} value={t}>
                  {FLAG_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Severity</span>
            <select className={SELECT_CLASS} value={severity} onChange={(e) => { setSeverity(e.target.value as Severity | ''); }}>
              <option value="">Any</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">File</span>
            <select className={SELECT_CLASS} value={documentId} onChange={(e) => { setDocumentId(e.target.value); }}>
              <option value="">All files</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.originalFilename}
                </option>
              ))}
            </select>
          </label>
        </div>

        {status === 'deferred' && (
          <p className="rounded border border-border bg-muted p-3 text-sm">
            <span className="font-medium">Deferred</span> means the reviewer is waiting for information before deciding, for example a revised
            schedule. It still needs a decision, so its file stays in review, and it is not counted as reviewed. Reopen returns it to the open list.
          </p>
        )}
        {activeFile && (
          <p className="text-sm text-muted-foreground">
            Showing findings for <span className="font-medium text-foreground">{activeFile}</span>.{' '}
            <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => { setDocumentId(''); }}>
              Show all files
            </button>
          </p>
        )}
        {message && (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${message.tone === 'error' ? 'text-destructive' : ''}`}>
            {message.text}
          </p>
        )}

        {flags.isPending && <p className="text-sm text-muted-foreground">Loading findings…</p>}
        {flags.isError && (
          <p role="alert" className="text-sm text-destructive">
            Findings could not be loaded.
          </p>
        )}
        {flags.data && visible.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No {status === 'all' ? '' : `${STATUS_LABEL[status].toLowerCase()} `}findings
            {type || severity || documentId ? ' match these filters' : ''}.
          </p>
        )}

        <ul className="space-y-3">
          {visible.map((f) => (
            <li key={f.id} className="rounded-md border border-border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={SEVERITY_TONE[f.severity]}>{f.severity}</Badge>
                <span className="text-sm font-medium">{FLAG_TYPE_LABELS[f.type]}</span>
                <span className="text-xs text-muted-foreground">{f.fieldKey.replace(/_/g, ' ')}</span>
                {f.status === 'deferred' && <Badge tone="warning" title="Waiting for information. Still needs a decision.">Deferred</Badge>}
                {f.status === 'resolved' && <Badge tone="success">Resolved</Badge>}
              </div>
              <p className="mt-2 text-sm">{f.reason}</p>
              {f.candidates.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  {f.candidates.map((c, i) => (
                    <li key={`${c.documentId}-${String(i)}`} className="rounded bg-muted px-2 py-1">
                      <span className="font-medium text-foreground tabular-nums">{c.value}</span> · {c.document}
                      {c.page ? `, p${String(c.page)}` : ''}
                    </li>
                  ))}
                </ul>
              )}
              {f.documentIds.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {f.documentIds.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="rounded border border-border px-2 py-1 text-xs text-primary hover:bg-accent"
                      onClick={() => { onOpenSource(id); }}
                    >
                      Open {names.get(id) ?? 'file'}
                    </button>
                  ))}
                </div>
              )}

              {transition?.flagId === f.id && (
                <form
                  className="mt-3 space-y-2 rounded border border-border bg-muted p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    change.mutate({ flagId: f.id, to: transition.to, note });
                  }}
                >
                  <label className="block text-sm">
                    <span className="font-medium">
                      {transition.to === 'deferred' ? 'Why is this waiting?' : 'Why is this being reopened?'}
                    </span>
                    <textarea
                      className="mt-1 w-full rounded border border-input bg-card p-2 text-sm"
                      rows={2}
                      value={note}
                      onChange={(e) => { setNote(e.target.value); }}
                      placeholder={transition.to === 'deferred' ? 'For example: waiting for the revised schedule from the supplier' : 'For example: the revised schedule has arrived'}
                    />
                  </label>
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" disabled={change.isPending || note.trim().length < 3}>
                      {transition.to === 'deferred' ? 'Defer finding' : 'Reopen finding'}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => { setTransition(null); setNote(''); }}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Raised {formatDateTime(f.createdAt)}
                  {f.resolvedAt ? ` · ${STATUS_LABEL[f.status]} ${formatDateTime(f.resolvedAt)}` : ''}
                </span>
                <div className="flex gap-2">
                  {f.status === 'open' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setMessage(null);
                        setNote('');
                        setTransition({ flagId: f.id, to: 'deferred' });
                      }}
                    >
                      Defer
                    </Button>
                  )}
                  {(f.status === 'deferred' || f.status === 'resolved') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setMessage(null);
                        setNote('');
                        setTransition({ flagId: f.id, to: 'open' });
                      }}
                    >
                      Reopen
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => { setOpenId(f.id); }}>
                    {f.status === 'resolved' ? 'View decision' : 'Review'}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>

      {openId && detail.data && (
        <ReviewDialog projectId={projectId} flag={detail.data} onClose={closeDialog} onOpenSource={onOpenSource} />
      )}
      {openId && detail.isPending && (
        <p role="status" className="sr-only">
          Loading the finding…
        </p>
      )}
    </Card>
  );
}
