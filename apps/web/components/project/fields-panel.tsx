'use client';

import { useMemo, useState } from 'react';
import { fieldLabel } from '@parseflow/shared';
import type { Document } from '@parseflow/shared';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatConfidence } from '@/lib/labels';
import type { FieldRow } from '@/lib/schemas';

interface Props {
  fields: FieldRow[];
  documents: Document[];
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

export function FieldsPanel({ fields, documents }: Props) {
  const [documentId, setDocumentId] = useState('');
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fields.filter((f) => {
      if (documentId && f.documentId !== documentId) return false;
      if (!q) return true;
      return (
        fieldLabel(f.fieldKey).toLowerCase().includes(q) ||
        f.effectiveValue.toLowerCase().includes(q) ||
        f.document.toLowerCase().includes(q)
      );
    });
  }, [fields, documentId, query]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Extracted data</CardTitle>
        <CardDescription>
          Each value shows where it came from. A reviewer's correction appears beside the original, which is never replaced.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">
            <span className="sr-only">Filter by document</span>
            <select
              aria-label="Filter by document"
              className="rounded-md border border-input bg-card px-3 py-2 text-sm"
              value={documentId}
              onChange={(e) => { setDocumentId(e.target.value); }}
            >
              <option value="">All documents</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.originalFilename}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1 text-sm">
            <span className="sr-only">Search values</span>
            <input
              type="search"
              aria-label="Search values"
              placeholder="Search by field, value or document"
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
              value={query}
              onChange={(e) => { setQuery(e.target.value); }}
            />
          </label>
        </div>

        {fields.length === 0 ? (
          <p className="text-sm text-muted-foreground">No values have been extracted yet.</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-muted-foreground">No values match these filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Extracted values with source, page, confidence and validation</caption>
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">Field</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Value</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Source</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Confidence</th>
                  <th scope="col" className="py-2 font-medium">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((f) => (
                  <tr key={f.id} className="align-top">
                    <td className="py-2 pr-3">
                      <p className="font-medium">{fieldLabel(f.fieldKey)}</p>
                      {f.subject && <p className="text-xs text-muted-foreground">{f.subject.replace(/-/g, ' ')}</p>}
                    </td>
                    <td className="py-2 pr-3">
                      <p className="font-medium tabular-nums">{f.effectiveValue}</p>
                      {f.correction && (
                        <p className="text-xs text-muted-foreground">
                          Original: <span className="line-through">{f.rawValue}</span> · corrected by reviewer
                          {f.correction.reason ? ` (${f.correction.reason})` : ''}
                        </p>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <p>{f.document}</p>
                      <p className="text-xs text-muted-foreground">
                        {f.pageNumber ? `Page ${String(f.pageNumber)}` : 'Page not known'} · {f.method === 'ai' ? 'AI-assisted' : 'Rule-based'}
                      </p>
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
                      {formatConfidence(f.confidence)}
                      {f.ocrConfidence !== null && (
                        <p className="text-xs text-muted-foreground">OCR {formatConfidence(f.ocrConfidence)}</p>
                      )}
                    </td>
                    <td className="py-2">
                      <Badge tone={VALIDATION_TONE[f.validationStatus]}>{VALIDATION_LABEL[f.validationStatus]}</Badge>
                      {f.validationIssues.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{f.validationIssues.join(' ')}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
