'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { Document } from '@parseflow/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiRequestError } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';
import { activityKey, aiRunsKey, documentFileUrl, documentsKey, fieldsKey, flagsKey, listAiRuns, reprocessDocument } from '@/lib/queries';
import { describeAiRun } from '@/lib/ai-run';
import { DOCUMENT_STATUS_LABEL, DOCUMENT_STATUS_TONE } from '@/lib/labels';
import { ACCEPTED_EXTENSIONS, splitByExtension, uploadDocuments } from '@/lib/upload';
import { fieldLabel } from '@parseflow/shared';
import { ReprocessDialog } from './reprocess-dialog';
import type { UploadItem } from '@/lib/schemas';

interface Props {
  projectId: string;
  documents: Document[];
  /** Number of rule-based values per document, so the reviewer can compare them with what AI added. */
  ruleValues: Record<string, number>;
  onPreview: (documentId: string) => void;
  onShowFindings: (documentId: string) => void;
}

type Outcome = { key: string; text: string; tone: 'success' | 'warning' | 'danger' };

function describe(item: UploadItem): Outcome {
  switch (item.status) {
    case 'accepted':
      return { key: item.filename, text: 'Added. Processing starts now.', tone: 'success' };
    case 'duplicate':
      return { key: item.filename, text: `Already in this project. ${item.message}`, tone: 'warning' };
    case 'rejected':
      return { key: item.filename, text: item.rejection.message, tone: 'danger' };
  }
}

const OUTCOME_TEXT: Record<Outcome['tone'], string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
};

export function DocumentsPanel({ projectId, documents, ruleValues, onPreview, onShowFindings }: Props) {
  const queryClient = useQueryClient();
  const aiRuns = useQuery({ queryKey: aiRunsKey(projectId), queryFn: () => listAiRuns(projectId) });
  const latestRun = new Map((aiRuns.data ?? []).map((r) => [r.documentId, r]));
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [lockedFile, setLockedFile] = useState<Document | null>(null);

  const reprocess = useMutation({
    mutationFn: (documentId: string) => reprocessDocument(projectId, documentId),
    onSuccess: async () => {
      setNotice('Queued for reprocessing.');
      await refresh();
    },
    onError: (err) => {
      setNotice(err instanceof ApiRequestError ? err.message : 'Reprocessing could not be started.');
    },
  });

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: documentsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: aiRunsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: fieldsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: flagsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: activityKey(projectId) }),
    ]);
  }

  async function handleFiles(list: FileList | File[]) {
    const { accepted, unsupported } = splitByExtension(Array.from(list));
    const rejectedLocally: Outcome[] = unsupported.map((f) => ({
      key: `local-${f.name}`,
      text: 'Not a supported type. Use PDF, Word, PNG, JPG or TIFF.',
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
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Add documents</CardTitle>
          <CardDescription>
            PDF, Word, PNG, JPG or TIFF. Each file is checked by its content, not its name. Up to 10 files at a time.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            role="button"
            tabIndex={0}
            aria-label="Choose files to add, or drop them here"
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
            onDragLeave={() => {
              setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded border border-dashed px-6 py-8 text-center text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
              dragging ? 'border-primary bg-accent' : 'border-input bg-card'
            }`}
          >
            <p className="font-medium">Drop files here, or choose files</p>
            <p className="mt-1 text-muted-foreground">Accepted: {ACCEPTED_EXTENSIONS.join(', ')}</p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(',')}
              className="sr-only"
              aria-label="Document files"
              onClick={(e) => {
                e.stopPropagation();
              }}
              onChange={(e) => {
                if (e.target.files) void handleFiles(e.target.files);
              }}
            />
          </div>

          {progress !== null && (
            <div aria-live="polite" className="space-y-1">
              <p className="text-sm">Sending files, {Math.round(progress * 100)}%</p>
              <div className="h-1.5 w-full overflow-hidden rounded bg-muted">
                <div className="h-full bg-primary" style={{ width: `${String(Math.round(progress * 100))}%` }} />
              </div>
            </div>
          )}

          {notice && <p role="status" className="text-sm">{notice}</p>}

          {outcomes.length > 0 && (
            <ul aria-label="Upload results" className="divide-y divide-border rounded border border-border text-sm">
              {outcomes.map((o) => (
                <li key={o.key} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:justify-between sm:gap-4">
                  <span className="font-medium">{o.key.replace(/^local-/, '')}</span>
                  <span className={OUTCOME_TEXT[o.tone]}>{o.text}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="documents-heading">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="documents-heading" className="text-base font-semibold">
            Documents
          </h2>
          <span className="text-sm text-muted-foreground tabular-nums">{String(documents.length)} in this project</span>
        </div>
        {documents.length === 0 ? (
          <p className="rounded border border-border bg-card px-5 py-8 text-sm text-muted-foreground">
            No documents yet. Add some above, and they will appear here as they are read.
          </p>
        ) : (
          <div className="rounded border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Document</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Pages</TableHead>
                  <TableHead>Extraction</TableHead>
                  <TableHead>Added</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {documents.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <p className="font-medium">{d.originalFilename}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatBytes(d.sizeBytes)} · {d.parserName ?? 'Not yet read'}
                      </p>
                      {d.errorMessage && (
                        <p className={`mt-1 text-xs ${d.status === 'failed' ? 'text-destructive' : 'text-warning'}`}>{d.errorMessage}</p>
                      )}
                    </TableCell>
                    <TableCell>{d.documentType ? d.documentType.replace(/_/g, ' ') : 'Not classified'}</TableCell>
                    <TableCell>
                      <Badge tone={DOCUMENT_STATUS_TONE[d.status] ?? 'neutral'}>{DOCUMENT_STATUS_LABEL[d.status] ?? d.status}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{d.pageCount ?? '–'}</TableCell>
                    <TableCell className="max-w-xs text-sm">
                      {(() => {
                        const info = describeAiRun(latestRun.get(d.id), ruleValues[d.id] ?? 0);
                        const run = latestRun.get(d.id);
                        const asked = run?.requestedFields ?? [];
                        return (
                          <div className="space-y-1">
                            <span className={info.tone === 'warning' ? 'text-warning' : 'text-muted-foreground'}>{info.text}</span>
                            {run?.status === 'succeeded' && asked.length > 0 && (
                              <p className="text-xs text-muted-foreground">Asked for: {asked.map((k) => fieldLabel(k)).join(', ')}</p>
                            )}
                          </div>
                        );
                      })()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatDateTime(d.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" onClick={() => { onPreview(d.id); }}>
                          View
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => { onShowFindings(d.id); }}>
                          Findings
                        </Button>
                        <Button asChild variant="ghost" size="sm">
                          <a href={documentFileUrl(projectId, d.id, false)}>Download</a>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={reprocess.isPending || d.status === 'queued' || d.status === 'processing'}
                          onClick={() => {
                            if (d.reviewerCorrections > 0) {
                              setLockedFile(d);
                              return;
                            }
                            reprocess.mutate(d.id);
                          }}
                        >
                          Reprocess
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
      {lockedFile && (
        <ReprocessDialog
          fileName={lockedFile.originalFilename}
          corrections={lockedFile.reviewerCorrections}
          onClose={() => { setLockedFile(null); }}
          onShowFindings={() => { onShowFindings(lockedFile.id); }}
        />
      )}
    </div>
  );
}
