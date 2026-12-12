'use client';

import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime } from '@/lib/format';
import { FLAG_TYPE_LABELS, SEVERITY_TONE } from '@/lib/labels';
import { flagKey, getFlag, listFlags, flagsKey } from '@/lib/queries';
import type { FlagDetail } from '@/lib/schemas';
import { ReviewDialog } from './review-dialog';

interface Props {
  projectId: string;
  onOpenSource: (documentId: string, page?: number) => void;
}

export function FlagsPanel({ projectId, onOpenSource }: Props) {
  const [status, setStatus] = useState<'open' | 'resolved' | 'all'>('open');
  const [openId, setOpenId] = useState<string | null>(null);
  // Stable, so the dialog's focus handling does not re-run on every render of this panel.
  const closeDialog = useCallback(() => { setOpenId(null); }, []);
  const flags = useQuery({
    queryKey: flagsKey(projectId, status === 'all' ? undefined : status),
    queryFn: () => listFlags(projectId, status === 'all' ? undefined : status),
  });
  const detail = useQuery({
    queryKey: openId ? flagKey(projectId, openId) : ['flag-none'],
    queryFn: (): Promise<FlagDetail> => getFlag(projectId, openId ?? ''),
    enabled: openId !== null,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Review findings</CardTitle>
        <CardDescription>
          Findings are raised when documents disagree, when something is missing, or when a value needs checking. The system does not choose
          between values; a reviewer does.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="group" aria-label="Filter findings by status" className="flex gap-2">
          {(['open', 'resolved', 'all'] as const).map((s) => (
            <Button key={s} variant={status === s ? 'default' : 'outline'} size="sm" aria-pressed={status === s} onClick={() => { setStatus(s); }}>
              {s === 'open' ? 'Open' : s === 'resolved' ? 'Resolved' : 'All'}
            </Button>
          ))}
        </div>

        {flags.isPending && <p className="text-sm text-muted-foreground">Loading findings…</p>}
        {flags.isError && (
          <p role="alert" className="text-sm text-destructive">
            Findings could not be loaded.
          </p>
        )}
        {flags.data?.length === 0 && <p className="text-sm text-muted-foreground">No {status === 'all' ? '' : status} findings.</p>}

        <ul className="space-y-3">
          {flags.data?.map((f) => (
            <li key={f.id} className="rounded-md border border-border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={SEVERITY_TONE[f.severity]}>{f.severity}</Badge>
                <span className="text-sm font-medium">{FLAG_TYPE_LABELS[f.type]}</span>
                <span className="text-xs text-muted-foreground">{f.fieldKey.replace(/_/g, ' ')}</span>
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
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Raised {formatDateTime(f.createdAt)}</span>
                <Button size="sm" variant="outline" onClick={() => { setOpenId(f.id); }}>
                  {f.status === 'open' ? 'Review' : 'View decision'}
                </Button>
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
