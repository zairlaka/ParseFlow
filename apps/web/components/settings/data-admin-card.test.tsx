import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataAdminCard } from './data-admin-card';

const status = (overrides: Partial<Record<string, unknown>> = {}) => ({
  enabled: true,
  projects: 2,
  documents: 5,
  sampleFiles: 13,
  sampleProjectExists: false,
  ...overrides,
});

function renderCard(body: unknown) {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data: body }), { status: 200 }))));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DataAdminCard />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DataAdminCard', () => {
  it('says how to turn the actions on, and offers none, when the server has them off', async () => {
    renderCard(status({ enabled: false }));
    expect(await screen.findByText(/ALLOW_DATA_ADMIN=true/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset the database' })).not.toBeInTheDocument();
  });

  it('keeps the delete button disabled until the exact phrase is typed', async () => {
    const user = userEvent.setup();
    renderCard(status());
    await user.click(await screen.findByRole('button', { name: 'Reset the database' }));

    const confirm = screen.getByRole('button', { name: 'Delete everything' });
    expect(confirm).toBeDisabled();
    const input = screen.getByRole('textbox');
    await user.type(input, 'reset');
    expect(confirm).toBeDisabled();
    await user.clear(input);
    await user.type(input, 'RESET');
    expect(confirm).toBeEnabled();
  });

  it('closes the confirmation without changing anything when cancelled', async () => {
    const user = userEvent.setup();
    renderCard(status());
    await user.click(await screen.findByRole('button', { name: 'Load sample project' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => { expect(screen.queryByRole('textbox')).not.toBeInTheDocument(); });
  });

  it('does not offer to load the sample project again when it is already loaded', async () => {
    renderCard(status({ sampleProjectExists: true }));
    expect(await screen.findByRole('button', { name: 'Load sample project' })).toBeDisabled();
  });
});
