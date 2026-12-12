'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { Document } from '@parseflow/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiRequestError, API_BASE_URL } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';
import { DOCUMENT_STATUS_LABEL, DOCUMENT_STATUS_TONE } from '@/lib/labels';
import { documentsKey, fieldsKey, flagsKey, reprocessDocument, activityKey } from '@/lib/queries';
import { ACCEPTED_EXTENSIONS, splitByExtension, uploadDocuments } from '@/lib/upload';
import type { UploadItem } from '@/lib/schemas';

interface Props {
  projectId: string;
  documents: Document[];
}

type Outcome = { key: string; text: string; tone: 'success' | 'warning' | 'danger' };

function describe(item: UploadItem): Outcome {
  switch (item.status) {
    case 'accepted':
      return { key: item.filename, text: 'Uploaded and queued for processing', tone: 'success' };
    case 'duplicate':
      return { key: item.filename, text: `Already in this project. ${item.message}`, tone: 'warning' };
    case 'rejected':
      return { key: item.filename, text: item.rejection.message, tone: 'danger' };
  }
}

const TONE_CLASS: Record<Outcome['tone'], string> = {
  success: 'text-emerald-800',
  warning: 'text-amber-900',
  danger: 'text-destructive',
};

export function DocumentsPanel({ projectId, documents }: Props) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const reprocess = useMutation({
    mutationFn: (documentId: string) => reprocessDocument(projectId, documentId),
    onSuccess: async () => {
      setNotice('The document has been queued for reprocessing.');
      await refresh();
    },
    onError: (err) => {
      setNotice(err instanceof ApiRequestError ? err.message : 'Reprocessing could not be started.');
    },
  });

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: documentsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: fieldsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: flagsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: activityKey(projectId) }),
    ]);
  }

  async function handleFiles(list: FileList | File[]) {
    const { accepted, unsupported } = splitByExtension(Array.from(list));
    const rejectedLocally: Outcome[] = unsupported.map((f) => ({
      key: `local-${f.name}`,
      text: `${f.name} is not a supported type. Use PDF, Word (.docx), PNG, JPG or TIFF.`,
      tone: 'danger',
    }));
    setNotice(null);
    setOutcomes(rejectedLocally);
    if (accepted.length === 0) return;

    setProgress(0);
    try {
      const items = await uploadDocuments(projectId, accepted, setProgress);
      setOutcomes([...rejectedLocally, ...items.map(describe)]);
      await refresh();
    } catch (err) {
      setNotice(err instanceof ApiRequestError ? err.message : 'The upload failed. Check your connection and try again.');
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Upload documents</CardTitle>
          <CardDescription>
            Drop files here or choose them. Accepted types: {ACCEPTED_EXTENSIONS.join(', ')}. Each file is checked by its content, not its name.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            role="button"
            tabIndex={0}
            aria-label="Choose files to upload, or drop them here"
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => { setDragging(false); }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              dragging ? 'border-primary bg-accent' : 'border-border'
            }`}
          >
            <p className="font-medium">Drop documents here, or click to choose</p>
            <p className="mt-1 text-muted-foreground">Several files can be sent at once.</p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(',')}
              className="sr-only"
              aria-label="Document files"
              onClick={(e) => { e.stopPropagation(); }}
              onChange={(e) => {
                if (e.target.files) void handleFiles(e.target.files);
              }}
            />
          </div>

          {progress !== null && (
            <div aria-live="polite" className="space-y-1">
              <p className="text-sm">Sending files… {Math.round(progress * 100)}%</p>
              <div className="h-2 w-full overflow-hidden rounded bg-muted">
                <div className="h-full bg-primary transition-[width]" style={{ width: `${String(Math.round(progress * 100))}%` }} />
              </div>
            </div>
          )}

          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}

          {outcomes.length > 0 && (
            <ul aria-label="Upload results" className="divide-y divide-border rounded-md border border-border text-sm">
              {outcomes.map((o) => (
                <li key={o.key} className="flex items-start justify-between gap-3 px-3 py-2">
                  <span className="font-medium">{o.key.replace(/^local-/, '')}</span>
                  <span className={TONE_CLASS[o.tone]}>{o.text}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Documents</CardTitle>
          <CardDescription>Status updates as each document is parsed, extracted and checked.</CardDescription>
        </CardHeader>
        <CardContent>
          {documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No documents yet. Upload some above to start.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">Document</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Type</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Pages</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Uploaded</th>
                    <th scope="col" className="py-2 font-medium"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {documents.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2 pr-3">
                        <p className="font-medium">{d.originalFilename}</p>
                        <p className="text-xs text-muted-foreground">{formatBytes(d.sizeBytes)} · {d.parserName ?? 'not parsed yet'}</p>
                        {d.errorMessage && (
                          // Only a failed document is an error. Other messages are notes, such as an OCR engine fallback.
                          <p className={`text-xs ${d.status === 'failed' ? 'text-destructive' : 'text-amber-900'}`}>{d.errorMessage}</p>
                        )}
                      </td>
                      <td className="py-2 pr-3">{d.documentType ? d.documentType.replace(/_/g, ' ') : 'Not classified'}</td>
                      <td className="py-2 pr-3">
                        <Badge tone={DOCUMENT_STATUS_TONE[d.status] ?? 'neutral'}>{DOCUMENT_STATUS_LABEL[d.status] ?? d.status}</Badge>
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{d.pageCount ?? '–'}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{formatDateTime(d.createdAt)}</td>
                      <td className="py-2 text-right">
                        <div className="flex justify-end gap-2">
                          <Button asChild variant="ghost" size="sm">
                            <a href={`${API_BASE_URL}/api/projects/${projectId}/documents/${d.id}/file`}>Original</a>
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={reprocess.isPending || d.status === 'queued' || d.status === 'processing'}
                            onClick={() => { reprocess.mutate(d.id); }}
                          >
                            Reprocess
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
