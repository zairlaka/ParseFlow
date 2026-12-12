'use client';

import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getProject } from '@/lib/queries';
import { formatDateTime } from '@/lib/format';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function ProjectDetailPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const project = useQuery({ queryKey: ['project', projectId], queryFn: () => getProject(projectId) });

  if (project.isPending) return <p className="text-sm text-muted-foreground">Loading project…</p>;
  if (project.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        This project could not be loaded.
      </p>
    );
  }
  const p = project.data;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
        <p className="text-sm text-muted-foreground">
          {p.projectNumber ? `${p.projectNumber} · ` : ''}
          {p.location ?? 'Location not set'}
        </p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>Overview</CardTitle>
          <CardDescription>Documents, extracted data and review flags are added in the next phase.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{formatDateTime(p.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Last updated</dt>
              <dd>{formatDateTime(p.updatedAt)}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
