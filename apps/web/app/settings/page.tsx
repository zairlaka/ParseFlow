'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminAccess } from '@/components/settings/admin-access';
import { AiSettingsForm } from '@/components/settings/ai-settings-form';
import { getSettings, settingsQueryKey } from '@/lib/queries';

export default function SettingsPage() {
  const settings = useQuery({ queryKey: settingsQueryKey, queryFn: getSettings });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">How documents are read, and whether AI is used. Secrets are never displayed.</p>
      </header>

      {settings.isPending && <p className="text-sm text-muted-foreground">Loading settings…</p>}
      {settings.isError && (
        <p role="alert" className="text-sm text-destructive">
          Settings could not be loaded. Check that the API is running.
        </p>
      )}

      {settings.data && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <AdminAccess />
            <AiSettingsForm key={JSON.stringify(settings.data.ai)} settings={settings.data} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Reading and processing</CardTitle>
              <CardDescription>Set on the server. Shown here for information.</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3 text-sm">
                <Row label="Text recognition (OCR)" value={settings.data.ocr.ocrEnabled ? `On, using ${settings.data.ocr.backend}` : 'Off'} />
                <Row label="Scanned pages" value="Read by OCR only where the text layer is missing or unreadable" />
                <Row label="Job processing" value={settings.data.processing.mode === 'bullmq' ? 'Redis queue with a separate worker' : 'In the API process, one job at a time'} />
                <Row label="File storage" value={settings.data.storageProvider === 'local' ? 'Local disk (development)' : 'S3 bucket'} />
                <Row label="Largest file" value={`${String(settings.data.processing.maxFileSizeMb)} MB`} />
                <Row label="Files per upload" value={String(settings.data.processing.maxFilesPerUpload)} />
              </dl>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
