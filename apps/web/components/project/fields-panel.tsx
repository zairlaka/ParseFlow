'use client';

import { useMemo, useState } from 'react';
import { fieldLabel, type Document } from '@parseflow/shared';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatConfidence } from '@/lib/labels';
import { correctionNote } from '@/lib/correction-note';
import type { FieldRow } from '@/lib/schemas';

interface Props {
  fields: FieldRow[];
  documents: Document[];
  onOpenSource: (documentId: string, page?: number) => void;
}

const VALIDATION_TONE: Record<FieldRow['validationStatus'], 'success' | 'warning' | 'danger'> = {
  valid: 'success',
  unverified: 'warning',
  invalid: 'danger',
};

const VALIDATION_LABEL: Record<FieldRow['validationStatus'], string> = {
  valid: 'Valid',
  unverified: 'Check currency or unit',
  invalid: 'Invalid',
};

export function FieldsPanel({ fields, documents, onOpenSource }: Props) {
  const [documentId, setDocumentId] = useState('');
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fields.filter((f) => {
      if (documentId && f.documentId !== documentId) return false;
      if (!q) return true;
      return fieldLabel(f.fieldKey).toLowerCase().includes(q) || f.effectiveValue.toLowerCase().includes(q) || f.document.toLowerCase().includes(q);
    });
  }, [fields, documentId, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <label className="text-sm">
          <span className="sr-only">Filter by document</span>
          <select
            aria-label="Filter by document"
            className="h-9 rounded border border-input bg-card px-2.5 text-sm"
            value={documentId}
            onChange={(e) => {
              setDocumentId(e.target.value);
            }}
          >
            <option value="">All documents</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.originalFilename}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-64 flex-1 text-sm">
          <span className="sr-only">Search values</span>
          <input
            type="search"
            aria-label="Search values"
            placeholder="Search by field, value or document"
            className="h-9 w-full rounded border border-input bg-card px-2.5 text-sm"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
        </label>
      </div>

      {fields.length === 0 ? (
        <p className="rounded border border-border bg-card px-5 py-8 text-sm text-muted-foreground">
          No values have been extracted yet. They appear here once a document has been read.
        </p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No values match these filters.</p>
      ) : (
        <div className="rounded border border-border bg-card">
          <Table>
            <caption className="sr-only">Extracted values with source, page, confidence and validation</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Field</TableHead>
                <TableHead>Value</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Confidence</TableHead>
                <TableHead>Check</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((f) => (
                <TableRow key={f.id}>
                  <TableCell>
                    <p>{fieldLabel(f.fieldKey)}</p>
                    {f.subject && <p className="text-xs text-muted-foreground">{f.subject.replace(/-/g, ' ')}</p>}
                  </TableCell>
                  <TableCell>
                    <p className="font-medium tabular-nums">{f.effectiveValue}</p>
                    {(() => {
                      const note = correctionNote(f.rawValue, f.correction);
                      if (note.kind === 'none') return null;
                      if (note.kind === 'confirmed') return <p className="text-xs text-muted-foreground">{note.text}</p>;
                      return (
                        <p className="text-xs text-muted-foreground">
                          Read as <span className="line-through">{note.original}</span>, {note.text}
                        </p>
                      );
                    })()}
                  </TableCell>
                  <TableCell>
                    <p>{f.document}</p>
                    {f.pageNumber ? (
                      <button
                        type="button"
                        className="text-xs text-primary underline-offset-2 hover:underline"
                        onClick={() => {
                          onOpenSource(f.documentId, f.pageNumber ?? undefined);
                        }}
                      >
                        View page {f.pageNumber}
                      </button>
                    ) : (
                      <p className="text-xs text-muted-foreground">Page not known</p>
                    )}
                    <p className="text-xs text-muted-foreground">{f.method === 'ai' ? 'AI-assisted' : 'Rule-based'}</p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatConfidence(f.confidence)}
                    {f.ocrConfidence !== null && <p className="text-xs text-muted-foreground">OCR {formatConfidence(f.ocrConfidence)}</p>}
                  </TableCell>
                  <TableCell>
                    <Badge tone={VALIDATION_TONE[f.validationStatus]}>{VALIDATION_LABEL[f.validationStatus]}</Badge>
                    {f.validationIssues.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{f.validationIssues.join(' ')}</p>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
