'use client';

import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fieldLabel, type Document } from '@parseflow/shared';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { formatConfidence } from '@/lib/labels';
import { correctionNote } from '@/lib/correction-note';
import { documentFileUrl, listPages, pagesKey } from '@/lib/queries';
import type { FieldRow } from '@/lib/schemas';

export type ViewerKind = 'pdf' | 'image' | 'text';

/** PDFs and PNG/JPEG images render in the browser. Word files and TIFFs show their stored text instead. */
export function viewerKind(extension: string): ViewerKind {
  const ext = extension.toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg') return 'image';
  return 'text';
}

export interface SourceRequest {
  documentId: string;
  page?: number;
}

interface Props {
  projectId: string;
  documents: Document[];
  fields: FieldRow[];
  source: SourceRequest;
  onSourceChange: (source: SourceRequest) => void;
  onClose: () => void;
}

export function DocumentPreview({ projectId, documents, fields, source, onSourceChange, onClose }: Props) {
  const index = documents.findIndex((d) => d.id === source.documentId);
  const doc = index >= 0 ? documents[index] : undefined;
  const previous = index > 0 ? documents[index - 1] : undefined;
  const next = index >= 0 && index < documents.length - 1 ? documents[index + 1] : undefined;

  // Switching file starts it on its first page, so the reviewer never sees a stale page number.
  const go = (target: Document | undefined) => {
    if (target) onSourceChange({ documentId: target.id });
  };

  // [ and ] move between files. They are ignored while a field has focus, so typing is never interrupted.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (e.key === '[' && previous) {
        e.preventDefault();
        onSourceChange({ documentId: previous.id });
      } else if (e.key === ']' && next) {
        e.preventDefault();
        onSourceChange({ documentId: next.id });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [previous, next, onSourceChange]);

  const fileNav = documents.length > 1 && doc ? (
    <div className="flex items-center gap-1" role="group" aria-label="Other files">
      <Button variant="outline" size="sm" disabled={!previous} onClick={() => { go(previous); }} aria-keyshortcuts="[">
        Previous file
      </Button>
      <span className="px-1 text-sm tabular-nums text-muted-foreground" aria-live="polite">
        {index + 1} of {documents.length}
      </span>
      <Button variant="outline" size="sm" disabled={!next} onClick={() => { go(next); }} aria-keyshortcuts="]">
        Next file
      </Button>
    </div>
  ) : null;

  return (
    <Sheet
      title={doc?.originalFilename ?? 'Document not found'}
      description={doc ? describeDocument(doc) : 'It may have been removed from this project.'}
      onClose={onClose}
      actions={fileNav}
    >
      {doc && (
        <PreviewBody projectId={projectId} doc={doc} fields={fields} source={source} onSourceChange={onSourceChange} />
      )}
    </Sheet>
  );
}

function describeDocument(doc: Document): string {
  const parts = [doc.documentType ? doc.documentType.replace(/_/g, ' ') : 'Not classified'];
  if (doc.pageCount) parts.push(`${String(doc.pageCount)} ${doc.pageCount === 1 ? 'page' : 'pages'}`);
  parts.push(doc.parserName ?? 'Not yet parsed');
  return parts.join(' · ');
}

interface BodyProps {
  projectId: string;
  doc: Document;
  fields: FieldRow[];
  source: SourceRequest;
  onSourceChange: (source: SourceRequest) => void;
}

function PreviewBody({ projectId, doc, fields, source, onSourceChange }: BodyProps) {
  const kind = viewerKind(doc.extension);
  const pages = useQuery({
    queryKey: pagesKey(projectId, doc.id),
    queryFn: () => listPages(projectId, doc.id),
    enabled: kind === 'text',
  });
  const pageCount = kind === 'text' ? (pages.data?.length ?? 0) : (doc.pageCount ?? 0);
  const page = Math.min(Math.max(source.page ?? 1, 1), Math.max(pageCount, 1));
  const docFields = useMemo(
    () =>
      fields
        .filter((f) => f.documentId === doc.id)
        .sort((a, b) => (a.pageNumber ?? 0) - (b.pageNumber ?? 0) || fieldLabel(a.fieldKey).localeCompare(fieldLabel(b.fieldKey))),
    [fields, doc.id],
  );
  const goTo = (n: number) => {
    onSourceChange({ documentId: doc.id, page: n });
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section aria-label="Document" className="flex min-h-[60vh] flex-col lg:min-h-0 lg:border-r lg:border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-sm">
          {pageCount > 0 ? (
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => { goTo(page - 1); }}>
                Previous
              </Button>
              <span className="px-2 tabular-nums" aria-live="polite">
                Page {page} of {pageCount}
              </span>
              <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => { goTo(page + 1); }}>
                Next
              </Button>
            </div>
          ) : (
            <span className="text-muted-foreground">No pages to show</span>
          )}
          <Button asChild variant="ghost" size="sm">
            <a href={documentFileUrl(projectId, doc.id, false)}>Download original</a>
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-muted">
          {kind === 'pdf' && (
            <iframe
              key={`${doc.id}-${String(page)}`}
              title={`${doc.originalFilename}, page ${String(page)}`}
              src={`${documentFileUrl(projectId, doc.id, true)}#page=${String(page)}`}
              className="h-full min-h-[70vh] w-full bg-card"
            />
          )}
          {kind === 'image' && (
            <img
              src={documentFileUrl(projectId, doc.id, true)}
              alt={doc.originalFilename}
              className="mx-auto block max-w-full p-4"
            />
          )}
          {kind === 'text' && <TextPages pages={pages} page={page} />}
        </div>
      </section>

      <aside aria-label="Values from this document" className="min-h-0 overflow-auto px-4 py-3">
        <h3 className="text-sm font-semibold">Values from this document</h3>
        <p className="mb-3 text-sm text-muted-foreground">
          {docFields.length === 0
            ? 'Nothing was extracted from this document.'
            : `${String(docFields.length)} ${docFields.length === 1 ? 'value' : 'values'}. Select a page to check it against the source.`}
        </p>
        <ul className="divide-y divide-border">
          {docFields.map((f) => (
            <li key={f.id} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground">{fieldLabel(f.fieldKey)}</span>
                {f.pageNumber ? (
                  <button
                    type="button"
                    className="shrink-0 text-sm text-primary underline-offset-2 hover:underline"
                    aria-label={`Show page ${String(f.pageNumber)} for ${fieldLabel(f.fieldKey)}`}
                    aria-current={f.pageNumber === page ? 'true' : undefined}
                    onClick={() => { goTo(f.pageNumber ?? 1); }}
                  >
                    Page {f.pageNumber}
                  </button>
                ) : (
                  <span className="shrink-0 text-sm text-muted-foreground">Page not known</span>
                )}
              </div>
              <p className="font-medium tabular-nums">{f.effectiveValue}</p>
              <p className="text-xs text-muted-foreground">
                {formatConfidence(f.confidence)} confidence · {f.method === 'ai' ? 'AI-assisted' : 'Rule-based'}
                {(() => {
                  const note = correctionNote(f.rawValue, f.correction);
                  return note.kind === 'none' ? '' : ` · ${note.kind === 'confirmed' ? 'confirmed by a reviewer' : 'corrected by a reviewer'}`;
                })()}
              </p>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

interface TextPage {
  pageNumber: number;
  text: string;
  ocrApplied: boolean;
}

function TextPages({ pages, page }: { pages: { isPending: boolean; isError: boolean; data?: TextPage[] }; page: number }) {
  useEffect(() => {
    document.getElementById(`text-page-${String(page)}`)?.scrollIntoView({ block: 'start' });
  }, [page, pages.data]);

  if (pages.isPending) return <p className="p-4 text-sm text-muted-foreground">Loading the text…</p>;
  if (pages.isError) return <p role="alert" className="p-4 text-sm text-destructive">The text could not be loaded.</p>;
  if (!pages.data || pages.data.length === 0) {
    return <p className="p-4 text-sm text-muted-foreground">No text was read from this document.</p>;
  }
  return (
    <div className="space-y-4 bg-card p-6">
      {pages.data.map((p) => (
        <section key={p.pageNumber} id={`text-page-${String(p.pageNumber)}`} aria-label={`Page ${String(p.pageNumber)}`}>
          <h4 className="mb-2 flex items-center gap-2 text-sm font-medium text-muted-foreground">
            Page {p.pageNumber}
            {p.ocrApplied && <span className="text-xs font-normal">Read by OCR</span>}
          </h4>
          <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">{p.text || 'No text on this page.'}</pre>
        </section>
      ))}
    </div>
  );
}
