'use client';

import { use, useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { ActivityPanel } from '@/components/project/activity-panel';
import { DocumentsPanel } from '@/components/project/documents-panel';
import { FieldsPanel } from '@/components/project/fields-panel';
import { FlagsPanel } from '@/components/project/flags-panel';
import { OverviewPanel } from '@/components/project/overview-panel';
import { DocumentPreview, type SourceRequest } from '@/components/preview/document-preview';
import {
  documentsKey,
  exportUrl,
  fieldsKey,
  flagsKey,
  getProject,
  listDocuments,
  listFields,
  listFlags,
  projectKey,
} from '@/lib/queries';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'documents', label: 'Documents' },
  { id: 'fields', label: 'Extracted values' },
  { id: 'flags', label: 'Findings' },
  { id: 'activity', label: 'Activity' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export default function ProjectDetailPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const [tab, setTab] = useState<TabId>('overview');
  const [source, setSource] = useState<SourceRequest | null>(null);
  // Set when a file's Findings link is used, so the findings list opens filtered to that file.
  const [findingsFile, setFindingsFile] = useState<string | null>(null);
  const showFindingsFor = useCallback((documentId: string) => {
    setFindingsFile(documentId);
    setTab('flags');
  }, []);

  const project = useQuery({ queryKey: projectKey(projectId), queryFn: () => getProject(projectId) });
  const documents = useQuery({ queryKey: documentsKey(projectId), queryFn: () => listDocuments(projectId), refetchInterval: 4000 });
  const fields = useQuery({ queryKey: fieldsKey(projectId), queryFn: () => listFields(projectId) });
  const openFlags = useQuery({ queryKey: flagsKey(projectId, 'open'), queryFn: () => listFlags(projectId, 'open') });
  const resolvedFlags = useQuery({ queryKey: flagsKey(projectId, 'resolved'), queryFn: () => listFlags(projectId, 'resolved') });

  const openSource = useCallback((documentId: string, page?: number) => {
    setSource(page === undefined ? { documentId } : { documentId, page });
  }, []);
  const closeSource = useCallback(() => {
    setSource(null);
  }, []);

  if (project.isPending) return <p className="text-sm text-muted-foreground">Loading project…</p>;
  if (project.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        This project could not be loaded. It may not exist.
      </p>
    );
  }
  const p = project.data;
  const documentList = documents.data ?? [];
  const ruleValueCounts: Record<string, number> = {};
  for (const f of fields.data ?? []) {
    if (f.method !== 'ai') ruleValueCounts[f.documentId] = (ruleValueCounts[f.documentId] ?? 0) + 1;
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
          <p className="text-sm text-muted-foreground">
            {[p.projectNumber, p.location].filter(Boolean).join(' · ') || 'No project number or location yet'}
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

      <div role="tablist" aria-label="Project sections" className="flex gap-6 overflow-x-auto border-b border-border">
        {TABS.map((t) => {
          const count = t.id === 'flags' ? openFlags.data?.length ?? 0 : 0;
          return (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => {
                setTab(t.id);
              }}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 pb-2.5 text-sm ${
                tab === t.id ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
              {count > 0 && <span className="rounded-sm bg-danger-subtle px-1.5 text-xs font-medium text-destructive tabular-nums">{count}</span>}
            </button>
          );
        })}
      </div>

      <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && (
          <OverviewPanel
            project={p}
            documents={documentList}
            openFindings={openFlags.data?.length ?? 0}
            resolvedFindings={resolvedFlags.data?.length ?? 0}
            fieldCount={fields.data?.length ?? 0}
          />
        )}
        {tab === 'documents' && (
          <DocumentsPanel
            projectId={projectId}
            documents={documentList}
            ruleValues={ruleValueCounts}
            onPreview={(id) => { openSource(id); }}
            onShowFindings={showFindingsFor}
          />
        )}
        {tab === 'fields' && <FieldsPanel fields={fields.data ?? []} documents={documentList} onOpenSource={openSource} />}
        {tab === 'flags' && (
          <FlagsPanel key={findingsFile ?? 'all'} projectId={projectId} documents={documentList} initialDocumentId={findingsFile} onOpenSource={openSource} />
        )}
        {tab === 'activity' && <ActivityPanel projectId={projectId} />}
      </section>

      {source && (
        <DocumentPreview
          projectId={projectId}
          documents={documentList}
          fields={fields.data ?? []}
          source={source}
          onSourceChange={setSource}
          onClose={closeSource}
        />
      )}
    </div>
  );
}
