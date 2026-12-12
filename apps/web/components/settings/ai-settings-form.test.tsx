import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SettingsView } from '@parseflow/shared';
import { AiSettingsForm, NO_TOKEN_MESSAGE } from './ai-settings-form';
import { setAdminToken, clearAdminToken } from '@/lib/session';

function bodyText(init: RequestInit): string {
  return typeof init.body === 'string' ? init.body : '';
}

const TOKEN = 'token-for-test-only-0001';

const settingsWithKey: SettingsView = {
  storageProvider: 'local',
  ai: { enabled: false, mode: 'disabled', model: 'gemini-2.5-flash', fallbackOnTimeout: true },
  aiConfigured: true,
  aiUnavailableReason: null,
  ocr: { provider: 'liteparse', model: 'tesseract', backend: 'tesseract', ocrEnabled: true },
  processing: { mode: 'sequential', maxFileSizeMb: 25, maxFilesPerUpload: 10 },
};

const settingsWithoutKey: SettingsView = {
  ...settingsWithKey,
  aiConfigured: false,
  aiUnavailableReason: 'No Gemini key is configured on the server, so AI extraction is unavailable.',
};

function renderForm(settings: SettingsView) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AiSettingsForm settings={settings} />
    </QueryClientProvider>,
  );
}

describe('AiSettingsForm', () => {
  beforeEach(() => {
    clearAdminToken();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    clearAdminToken();
  });

  it('disables AI and explains why when no key is configured on the server', () => {
    renderForm(settingsWithoutKey);
    expect(screen.getByRole('checkbox', { name: /use ai extraction/i })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('No Gemini key is configured on the server');
  });

  it('asks for the administrator token and sends nothing when none is set for this tab', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderForm(settingsWithKey);
    await user.click(screen.getByRole('checkbox', { name: /use ai extraction/i }));
    await user.click(screen.getByRole('button', { name: /save ai settings/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(NO_TOKEN_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the token only as a bearer header and never renders it', async () => {
    setAdminToken(TOKEN);
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ data: { ...settingsWithKey, ai: { ...settingsWithKey.ai, enabled: true, mode: 'fallback' } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    const { container } = renderForm(settingsWithKey);
    await user.click(screen.getByRole('checkbox', { name: /use ai extraction/i }));
    await user.click(screen.getByRole('radio', { name: /fallback/i }));
    await user.click(screen.getByRole('button', { name: /save ai settings/i }));
    await waitFor(() => { expect(fetchMock).toHaveBeenCalled(); });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/settings\/ai$/);
    expect(init.method).toBe('PATCH');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(bodyText(init))).toEqual({ enabled: true, mode: 'fallback', fallbackOnTimeout: true });
    expect(await screen.findByText('AI settings saved.')).toBeInTheDocument();
    expect(container.textContent).not.toContain(TOKEN);
  });

  it('explains a 403 as a missing administrator role rather than a generic failure', async () => {
    setAdminToken(TOKEN);
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { code: 'forbidden', message: 'Administrator access is required to change settings' } }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      ),
    );
    const user = userEvent.setup();
    renderForm(settingsWithKey);
    await user.click(screen.getByRole('button', { name: /save ai settings/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This token does not have administrator access.');
  });
});
