'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime } from '@/lib/format';
import { actionLabel } from '@/lib/labels';
import { activityKey, listActivity } from '@/lib/queries';

export function ActivityPanel({ projectId }: { projectId: string }) {
  const activity = useQuery({ queryKey: activityKey(projectId), queryFn: () => listActivity(projectId) });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Activity</CardTitle>
        <CardDescription>Uploads, decisions and exports, most recent first. Document text is never copied into this log.</CardDescription>
      </CardHeader>
      <CardContent>
        {activity.isPending && <p className="text-sm text-muted-foreground">Loading activity…</p>}
        {activity.data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing has happened in this project yet.</p>}
        <ol className="divide-y divide-border text-sm">
          {activity.data?.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span>
                <span className="font-medium">{actionLabel(e.action)}</span>
                <span className="text-muted-foreground"> by {e.actor}</span>
              </span>
              <time dateTime={e.createdAt} className="text-xs text-muted-foreground">
                {formatDateTime(e.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
