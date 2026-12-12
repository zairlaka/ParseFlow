import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsView } from '@parseflow/shared';
import { AiSettingsForm, READ_ONLY_MESSAGE } from './ai-settings-form';

const settings: SettingsView = {
  storageProvider: 'local',
  ai: { enabled: false, mode: 'disabled', model: 'gemini-2.5-flash', fallbackOnTimeout: true },
  aiConfigured: true,
  aiUnavailableReason: null,
  aiEditable: true,
  ocr: { provider: 'liteparse', model: 'tesseract', backend: 'tesseract', ocrEnabled: true },
  processing: { mode: 'sequential', maxFileSizeMb: 25, maxFilesPerUpload: 10 },
};

const noKey: SettingsView = {
  ...settings,
  aiConfigured: false,
  aiUnavailableReason: 'No Gemini API key is set on the server (GEMINI_API_KEY), so AI extraction cannot run.',
  ai: { ...settings.ai, enabled: true, mode: 'fallback' },
};

const readOnly: SettingsView = { ...settings, aiEditable: false };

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
        new Response(JSON.stringify({ data: { ...settings, ai: { ...settings.ai, enabled: true, mode: 'fallback' } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderForm(settings);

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

  it('unchecks and disables the switch, and says why, when no key is set', () => {
    renderForm(noKey);
    const box = screen.getByRole('checkbox', { name: /use ai extraction/i });
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('No Gemini API key');
  });

  it('shows the settings as read-only, with the reason, when the server has no admin token', () => {
    renderForm(readOnly);
    expect(screen.getByRole('status')).toHaveTextContent(READ_ONLY_MESSAGE);
    expect(screen.getByRole('radio', { name: /fallback/i })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /use ai extraction/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /save ai settings/i })).toBeDisabled();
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
    renderForm(settings);
    await user.click(screen.getByRole('button', { name: /save ai settings/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('AI settings are read-only on this server.');
  });
});
