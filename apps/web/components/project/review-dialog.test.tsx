import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { ReviewDialog } from './review-dialog';
import type { FlagDetail } from '@/lib/schemas';

function bodyText(init: RequestInit): string {
  return typeof init.body === 'string' ? init.body : '';
}

const PROJECT = '11111111-1111-4111-8111-111111111111';
const FLAG_ID = '22222222-2222-4222-8222-222222222222';
const FIELD_A = '33333333-3333-4333-8333-333333333333';
const FIELD_B = '44444444-4444-4444-8444-444444444444';
const DOC_A = '55555555-5555-4555-8555-555555555555';
const DOC_B = '66666666-6666-4666-8666-666666666666';

const flag: FlagDetail = {
  id: FLAG_ID,
  projectId: PROJECT,
  fieldKey: 'contract_value',
  type: 'conflict',
  severity: 'critical',
  status: 'open',
  reason: 'Different values for contract value were extracted from 2 documents. No value has been selected; a reviewer must decide.',
  candidates: [
    { value: 'USD 250,000.00', normalizedValue: 250000, documentId: DOC_A, document: 'construction_contract.pdf', page: 2, extractedFieldId: FIELD_A },
    { value: 'USD 262,500.00', normalizedValue: 262500, documentId: DOC_B, document: 'change_order.pdf', page: 1, extractedFieldId: FIELD_B },
  ],
  documentIds: [DOC_A, DOC_B],
  resolutionNote: null,
  resolvedBy: null,
  resolvedAt: null,
  createdAt: '2026-12-12T09:00:00.000Z',
  updatedAt: '2026-12-12T09:00:00.000Z',
  notes: [],
};

const resolvedBody = {
  ...flag,
  status: 'resolved',
  resolutionNote: 'Checked against the signed variation.',
  resolvedAt: '2026-12-12T10:00:00.000Z',
};

function renderDialog(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ReviewDialog projectId={PROJECT} flag={flag} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose };
}

describe('ReviewDialog', () => {
  let fetchMock: Mock<(url: string, init?: RequestInit) => Promise<Response>>;

  beforeEach(() => {
    fetchMock = vi.fn((url: string) => {
      if (url.includes('/resolve')) {
        return Promise.resolve(new Response(JSON.stringify({ data: resolvedBody }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      return Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows each value with its document and page, and says that no value is chosen automatically', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: /contract value/i })).toBeInTheDocument();
    expect(screen.getByText('USD 250,000.00')).toBeInTheDocument();
    expect(screen.getByText('USD 262,500.00')).toBeInTheDocument();
    expect(screen.getByText(/No value is chosen automatically/i)).toBeInTheDocument();
  });

  it('refuses a note shorter than three characters and does not send anything to the server', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByRole('textbox', { name: /decision note/i }), 'ok');
    await user.click(screen.getByRole('button', { name: /record decision/i }));
    expect(await screen.findByText('Add a short note explaining the decision')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('records a decision with only a note when no field is chosen', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByRole('textbox', { name: /decision note/i }), 'Checked against the signed variation.');
    await user.click(screen.getByRole('button', { name: /record decision/i }));
    await waitFor(() => { expect(fetchMock).toHaveBeenCalled(); });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(`/api/projects/${PROJECT}/flags/${FLAG_ID}/resolve`);
    expect(JSON.parse(bodyText(init))).toEqual({ note: 'Checked against the signed variation.' });
  });

  it('sends a correction for the chosen field, and requires a corrected value when a field is chosen', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByRole('textbox', { name: /decision note/i }), 'Signed variation applies.');
    // The first candidate is the construction contract, so its button is the first one listed.
    const [contractChoice] = screen.getAllByRole('button', { name: /use this value/i });
    await user.click(contractChoice as HTMLElement);
    // Choosing a value fills the corrected value; clearing it must block submission.
    const corrected = screen.getByRole('textbox', { name: /corrected value/i });
    await user.clear(corrected);
    await user.click(screen.getByRole('button', { name: /record decision/i }));
    expect(await screen.findByText(/Enter the corrected value/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.type(corrected, 'USD 262,500.00');
    await user.click(screen.getByRole('button', { name: /record decision/i }));
    await waitFor(() => { expect(fetchMock).toHaveBeenCalled(); });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(bodyText(init))).toEqual({
      note: 'Signed variation applies.',
      correction: { extractedFieldId: FIELD_A, correctedValue: 'USD 262,500.00' },
    });
  });

  it('shows the server message when the decision is refused', async () => {
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { code: 'validation_failed', message: 'The corrected value is not valid for this field.' } }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByRole('textbox', { name: /decision note/i }), 'Trying it.');
    await user.click(screen.getByRole('button', { name: /record decision/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The corrected value is not valid for this field.');
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const { onClose } = renderDialog();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
