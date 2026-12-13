import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Document } from '@parseflow/shared';
import { DocumentPreview, viewerKind, type SourceRequest } from './document-preview';
import type { FieldRow } from '@/lib/schemas';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const PDF_DOC = '22222222-2222-4222-8222-222222222222';
const DOCX_DOC = '33333333-3333-4333-8333-333333333333';

function documentOf(overrides: Partial<Document>): Document {
  return {
    id: PDF_DOC,
    projectId: PROJECT,
    originalFilename: 'construction_contract.pdf',
    mimeType: 'application/pdf',
    extension: 'pdf',
    sizeBytes: 2476,
    sha256: 'a'.repeat(64),
    documentType: 'construction_contract',
    status: 'needs_review',
    pageCount: 2,
    parserName: 'pdfjs',
    ocrEngine: null,
    errorMessage: null,
    reviewerCorrections: 0,
    createdAt: '2026-12-12T09:00:00.000Z',
    updatedAt: '2026-12-12T09:00:00.000Z',
    ...overrides,
  };
}

function fieldOf(overrides: Partial<FieldRow>): FieldRow {
  return {
    id: crypto.randomUUID(),
    documentId: PDF_DOC,
    document: 'construction_contract.pdf',
    fieldKey: 'contract_value',
    subject: null,
    rawValue: 'USD 250,000.00',
    normalizedValue: 250000,
    currency: 'USD',
    unit: null,
    pageNumber: 1,
    confidence: 0.92,
    ocrConfidence: null,
    method: 'deterministic',
    validationStatus: 'valid',
    validationIssues: [],
    correction: null,
    effectiveValue: 'USD 250,000.00',
    ...overrides,
  };
}

function renderPreview(opts: {
  documents: Document[];
  fields?: FieldRow[];
  source: SourceRequest;
  onSourceChange?: (s: SourceRequest) => void;
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onSourceChange = opts.onSourceChange ?? vi.fn();
  render(
    <QueryClientProvider client={client}>
      <DocumentPreview
        projectId={PROJECT}
        documents={opts.documents}
        fields={opts.fields ?? []}
        source={opts.source}
        onSourceChange={onSourceChange}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return { onSourceChange };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('viewerKind', () => {
  it('shows PDFs and PNG or JPEG images in the browser, and everything else as text', () => {
    expect(viewerKind('pdf')).toBe('pdf');
    expect(viewerKind('PNG')).toBe('image');
    expect(viewerKind('jpeg')).toBe('image');
    expect(viewerKind('docx')).toBe('text');
    expect(viewerKind('tiff')).toBe('text');
  });
});

describe('DocumentPreview', () => {
  it('shows a PDF inline on the requested page, and keeps a separate download link', () => {
    renderPreview({ documents: [documentOf({})], source: { documentId: PDF_DOC, page: 2 } });
    const frame = screen.getByTitle('construction_contract.pdf, page 2');
    expect(frame).toHaveAttribute('src', expect.stringContaining('disposition=inline'));
    expect(frame).toHaveAttribute('src', expect.stringMatching(/#page=2$/));
    expect(screen.getByRole('link', { name: 'Download original' })).not.toHaveAttribute('href', expect.stringContaining('inline'));
  });

  it('moves between pages with the page controls', async () => {
    const user = userEvent.setup();
    const { onSourceChange } = renderPreview({ documents: [documentOf({})], source: { documentId: PDF_DOC, page: 1 } });
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(onSourceChange).toHaveBeenCalledWith({ documentId: PDF_DOC, page: 2 });
  });

  it('lists only this document\'s values, and opens a value\'s page', async () => {
    const user = userEvent.setup();
    const otherDoc = '44444444-4444-4444-8444-444444444444';
    const { onSourceChange } = renderPreview({
      documents: [documentOf({})],
      fields: [
        fieldOf({ fieldKey: 'contract_value', pageNumber: 2 }),
        fieldOf({ fieldKey: 'start_date', effectiveValue: '2026-03-03', pageNumber: 1 }),
        fieldOf({ documentId: otherDoc, document: 'other.pdf', effectiveValue: 'Should not appear' }),
      ],
      source: { documentId: PDF_DOC, page: 1 },
    });
    const panel = screen.getByRole('complementary', { name: 'Values from this document' });
    expect(panel).toHaveTextContent('USD 250,000.00');
    expect(panel).not.toHaveTextContent('Should not appear');
    await user.click(screen.getByRole('button', { name: 'Show page 2 for Contract value' }));
    expect(onSourceChange).toHaveBeenCalledWith({ documentId: PDF_DOC, page: 2 });
  });

  it('shows a Word file as its stored text, page by page, and never embeds it', async () => {
    const fetchMock = vi.fn((_input: string) =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            data: [
              { pageNumber: 1, text: 'Section 1. Scope of works.', width: null, height: null, parserName: 'mammoth', ocrEngine: null, ocrApplied: false, ocrConfidence: null },
              { pageNumber: 2, text: 'Section 2. Materials.', width: null, height: null, parserName: 'mammoth', ocrEngine: null, ocrApplied: false, ocrConfidence: null },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPreview({
      documents: [documentOf({ id: DOCX_DOC, originalFilename: 'project_specifications.docx', extension: 'docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pageCount: null })],
      source: { documentId: DOCX_DOC },
    });
    expect(await screen.findByText('Section 1. Scope of works.')).toBeInTheDocument();
    expect(screen.getByText('Section 2. Materials.')).toBeInTheDocument();
    expect(screen.queryByTitle(/project_specifications/)).not.toBeInTheDocument();
    await waitFor(() => { expect(fetchMock).toHaveBeenCalled(); });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(`/documents/${DOCX_DOC}/pages`);
  });

  it('says so when the document has been removed', () => {
    renderPreview({ documents: [], source: { documentId: PDF_DOC } });
    expect(screen.getByRole('dialog', { name: 'Document not found' })).toBeInTheDocument();
  });

  it('moves to the next and previous file, starting each on its first page', async () => {
    const user = userEvent.setup();
    const docs = [
      documentOf({ id: PDF_DOC, originalFilename: 'construction_contract.pdf' }),
      documentOf({ id: DOCX_DOC, originalFilename: 'project_specifications.docx', extension: 'docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
    ];
    const { onSourceChange } = renderPreview({ documents: docs, source: { documentId: PDF_DOC, page: 2 } });

    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous file' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next file' }));
    expect(onSourceChange).toHaveBeenLastCalledWith({ documentId: DOCX_DOC });
  });

  it('moves between files with the [ and ] keys, but not while a field has focus', async () => {
    const user = userEvent.setup();
    const docs = [
      documentOf({ id: PDF_DOC }),
      documentOf({ id: DOCX_DOC, originalFilename: 'project_specifications.docx', extension: 'docx' }),
    ];
    const { onSourceChange } = renderPreview({ documents: docs, source: { documentId: PDF_DOC } });

    await user.keyboard(']');
    expect(onSourceChange).toHaveBeenLastCalledWith({ documentId: DOCX_DOC });

    // Typing a bracket into a field must not switch the file away from under the reviewer.
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    await user.keyboard(']');
    expect(onSourceChange).toHaveBeenCalledTimes(1);
    input.remove();
  });
});
