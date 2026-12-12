'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Document, Project } from '@parseflow/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime } from '@/lib/format';
import { projectKey, setProjectAiMode, type AiModeChoice } from '@/lib/queries';

interface Props {
  project: Project;
  documents: Document[];
  openFindings: number;
  resolvedFindings: number;
  fieldCount: number;
}

const AI_CHOICES: { value: string; label: string }[] = [
  { value: '', label: 'Use the global setting' },
  { value: 'disabled', label: 'Off for this project' },
  { value: 'fallback', label: 'Fallback: only missing required fields' },
  { value: 'enhanced', label: 'Enhanced: also project-level fields' },
];

export function OverviewPanel({ project, documents, openFindings, resolvedFindings, fieldCount }: Props) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (choice: AiModeChoice) => setProjectAiMode(project.id, choice),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: projectKey(project.id) });
    },
    onError: () => { setError('The AI setting could not be saved. Try again.'); },
  });

  const pending = documents.filter((d) => ['uploaded', 'queued', 'processing'].includes(d.status)).length;
  const needsReview = documents.filter((d) => d.status === 'needs_review').length;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Project summary</CardTitle>
          <CardDescription>Counts update as documents are processed and findings are reviewed.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <Stat label="Documents" value={documents.length} />
            <Stat label="Still processing" value={pending} />
            <Stat label="Documents needing review" value={needsReview} />
            <Stat label="Extracted values" value={fieldCount} />
            <Stat label="Open findings" value={openFindings} emphasis={openFindings > 0} />
            <Stat label="Resolved findings" value={resolvedFindings} />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Project details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            <p className="text-muted-foreground">Project number</p>
            <p>{project.projectNumber ?? 'Not set'}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Location</p>
            <p>{project.location ?? 'Not set'}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Last updated</p>
            <p>{formatDateTime(project.updatedAt)}</p>
          </div>
          <div>
            <label htmlFor="ai-mode" className="text-muted-foreground">
              AI extraction for this project
            </label>
            <select
              id="ai-mode"
              className="mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
              value={project.aiMode ?? ''}
              disabled={mutation.isPending}
              onChange={(e) => { mutation.mutate(e.target.value === '' ? null : (e.target.value as AiModeChoice)); }}
            >
              {AI_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              AI only fills values the rules did not find, and every AI value is marked for review.
            </p>
            {error && (
              <p role="alert" className="mt-1 text-xs text-destructive">
                {error}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, emphasis = false }: { label: string; value: number; emphasis?: boolean }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`text-2xl font-semibold tabular-nums ${emphasis ? 'text-destructive' : ''}`}>{value}</dd>
    </div>
  );
}
