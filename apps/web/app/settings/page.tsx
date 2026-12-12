'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { getSettings, settingsQueryKey } from '@/lib/queries';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

function StatusRow({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'warning' | 'neutral' }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-3 last:border-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>
        <Badge tone={tone ?? 'neutral'}>{value}</Badge>
      </dd>
    </div>
  );
}

export default function SettingsPage() {
  const settings = useQuery({ queryKey: settingsQueryKey, queryFn: getSettings });

  if (settings.isPending) return <p className="text-sm text-muted-foreground">Loading settings…</p>;
  if (settings.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        Settings could not be loaded.
      </p>
    );
  }
  const s = settings.data;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Read-only status of server configuration. Secrets such as API keys are never shown or sent to the browser.
        </p>
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Storage and processing</CardTitle>
            <CardDescription>Where originals are kept and how jobs run.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl>
              <StatusRow label="Storage provider" value={s.storageProvider === 'local' ? 'Local filesystem' : 'AWS S3'} />
              <StatusRow label="Processing mode" value={s.processing.mode === 'bullmq' ? 'BullMQ + Redis' : 'Sequential (no Redis)'} />
              <StatusRow label="Max file size" value={`${String(s.processing.maxFileSizeMb)} MB`} />
              <StatusRow label="Max files per upload" value={String(s.processing.maxFilesPerUpload)} />
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>OCR</CardTitle>
            <CardDescription>Used only for pages with little or no selectable text.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl>
              <StatusRow label="Parser" value={s.ocr.provider} />
              <StatusRow label="OCR engine" value={s.ocr.backend} />
              <StatusRow label="OCR enabled" value={s.ocr.ocrEnabled ? 'Yes' : 'No'} tone={s.ocr.ocrEnabled ? 'success' : 'warning'} />
            </dl>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>AI extraction</CardTitle>
            <CardDescription>Gemini is used only for fallback on ambiguous fields, never for every document.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl>
              <StatusRow
                label="Gemini API key"
                value={s.aiConfigured ? 'Configured on server' : 'Not configured'}
                tone={s.aiConfigured ? 'success' : 'warning'}
              />
              <StatusRow label="AI enabled" value={s.ai.enabled ? 'Enabled' : 'Disabled'} />
              <StatusRow label="AI mode" value={s.ai.mode} />
              <StatusRow label="Model" value={s.ai.model} />
            </dl>
            {s.aiUnavailableReason && (
              <p className="mt-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {s.aiUnavailableReason}
              </p>
            )}
            {s.aiConfigured && (
              <p className="mt-4 flex items-start gap-2 text-sm text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                The server holds a key. Changing AI settings requires an administrator (phase 5).
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
