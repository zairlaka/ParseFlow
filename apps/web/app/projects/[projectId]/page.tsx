'use client';

import { use, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ActivityPanel } from '@/components/project/activity-panel';
import { DocumentsPanel } from '@/components/project/documents-panel';
import { FieldsPanel } from '@/components/project/fields-panel';
import { FlagsPanel } from '@/components/project/flags-panel';
import { OverviewPanel } from '@/components/project/overview-panel';
import { exportUrl, getProject, listDocuments, listFields, listFlags, projectKey, documentsKey, fieldsKey, flagsKey } from '@/lib/queries';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'documents', label: 'Documents' },
  { id: 'fields', label: 'Extracted data' },
  { id: 'flags', label: 'Review findings' },
  { id: 'activity', label: 'Activity' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export default function ProjectDetailPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const [tab, setTab] = useState<TabId>('overview');

  const project = useQuery({ queryKey: projectKey(projectId), queryFn: () => getProject(projectId) });
  const documents = useQuery({ queryKey: documentsKey(projectId), queryFn: () => listDocuments(projectId), refetchInterval: 4000 });
  const fields = useQuery({ queryKey: fieldsKey(projectId), queryFn: () => listFields(projectId) });
  const openFlags = useQuery({ queryKey: flagsKey(projectId, 'open'), queryFn: () => listFlags(projectId, 'open') });
  const resolvedFlags = useQuery({ queryKey: flagsKey(projectId, 'resolved'), queryFn: () => listFlags(projectId, 'resolved') });

  if (project.isPending) return <p className="text-sm text-muted-foreground">Loading project…</p>;
  if (project.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        This project could not be loaded. It may not exist.
      </p>
    );
  }
  const p = project.data;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
          <p className="text-sm text-muted-foreground">
            {p.projectNumber ? `${p.projectNumber} · ` : ''}
            {p.location ?? 'Location not set'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={exportUrl(projectId, 'csv')} download>
              Export CSV
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={exportUrl(projectId, 'json')} download>
              Export JSON
            </a>
          </Button>
        </div>
      </header>

      <nav aria-label="Project sections">
        <div role="tablist" aria-label="Project sections" className="flex flex-wrap gap-1 border-b border-border">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => { setTab(t.id); }}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
                tab === t.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
              {t.id === 'flags' && openFlags.data && openFlags.data.length > 0 && (
                <span className="ml-2 rounded-full bg-destructive px-2 py-0.5 text-xs text-destructive-foreground tabular-nums">
                  {openFlags.data.length}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>

      <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && (
          <OverviewPanel
            project={p}
            documents={documents.data ?? []}
            openFindings={openFlags.data?.length ?? 0}
            resolvedFindings={resolvedFlags.data?.length ?? 0}
            fieldCount={fields.data?.length ?? 0}
          />
        )}
        {tab === 'documents' && <DocumentsPanel projectId={projectId} documents={documents.data ?? []} />}
        {tab === 'fields' && <FieldsPanel fields={fields.data ?? []} documents={documents.data ?? []} />}
        {tab === 'flags' && <FlagsPanel projectId={projectId} />}
        {tab === 'activity' && <ActivityPanel projectId={projectId} />}
      </section>

      {tab === 'overview' && fields.data && fields.data.length > 0 && (
        <Card>
          <CardContent className="pt-5 text-xs text-muted-foreground">
            Export files keep the original extracted value, any reviewer correction, and the effective value side by side. Values are not verified facts
            until their findings have been reviewed.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
