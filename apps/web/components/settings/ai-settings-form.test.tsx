import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsView } from '@parseflow/shared';
import { AiSettingsForm, READ_ONLY_MESSAGE } from './ai-settings-form';

const settingsWithKey: SettingsView = {
  storageProvider: 'local',
  ai: { enabled: false, mode: 'disabled', model: 'gemini-2.5-flash', fallbackOnTimeout: true },
  aiConfigured: true,
  aiUnavailableReason: null,
  aiEditable: true,
  ocr: { provider: 'liteparse', model: 'tesseract', backend: 'tesseract', ocrEnabled: true },
  processing: { mode: 'sequential', maxFileSizeMb: 25, maxFilesPerUpload: 10 },
};

const settingsWithoutKey: SettingsView = {
  ...settingsWithKey,
  aiConfigured: false,
  aiUnavailableReason: 'No Gemini API key is configured on the server. Set GEMINI_API_KEY to enable AI extraction.',
};

const readOnly: SettingsView = { ...settingsWithKey, aiEditable: false };

function renderForm(settings: SettingsView) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AiSettingsForm settings={settings} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AiSettingsForm', () => {
  it('enables the controls, so the mode can be chosen and saved, when the server allows editing', async () => {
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
    renderForm(settingsWithKey);

    expect(screen.getByRole('checkbox', { name: /use ai extraction/i })).toBeEnabled();
    expect(screen.getByRole('radio', { name: /fallback/i })).toBeEnabled();
    expect(screen.queryByText(READ_ONLY_MESSAGE)).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: /use ai extraction/i }));
    await user.click(screen.getByRole('radio', { name: /fallback/i }));
    await user.click(screen.getByRole('button', { name: /save ai settings/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/settings\/ai$/);
    expect(init.method).toBe('PATCH');
    expect(new Headers(init.headers).has('Authorization')).toBe(false);
    expect(typeof init.body).toBe('string');
    expect(JSON.parse(init.body as string)).toEqual({ enabled: true, mode: 'fallback', fallbackOnTimeout: true });
    expect(await screen.findByText('AI settings saved.')).toBeInTheDocument();
  });

  it('shows the settings as read-only, with the reason, when the server has no admin token', () => {
    renderForm(readOnly);
    expect(screen.getByRole('status')).toHaveTextContent(READ_ONLY_MESSAGE);
    expect(screen.getByRole('radio', { name: /fallback/i })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /use ai extraction/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /save ai settings/i })).toBeDisabled();
  });

  it('keeps AI off, and explains why, when no Gemini key is configured', () => {
    renderForm(settingsWithoutKey);
    expect(screen.getByRole('checkbox', { name: /use ai extraction/i })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /fallback/i })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Set GEMINI_API_KEY');
  });

  it('shows the server refusal when a change is not allowed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { code: 'forbidden', message: 'AI settings are read-only on this server.' } }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      ),
    );
    const user = userEvent.setup();
    renderForm(settingsWithKey);
    await user.click(screen.getByRole('button', { name: /save ai settings/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('AI settings are read-only on this server.');
  });
});
