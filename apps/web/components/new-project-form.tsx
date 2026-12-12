'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ProjectCreateSchema, ProjectSchema, type ProjectCreate } from '@parseflow/shared';
import { apiRequest } from '@/lib/api';
import { projectsQueryKey } from '@/lib/queries';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';

const fieldClass =
  'mt-1 block w-full rounded-md border border-input bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

export function NewProjectForm() {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const form = useForm<ProjectCreate>({
    resolver: zodResolver(ProjectCreateSchema),
    defaultValues: { name: '', projectNumber: '', location: '', description: '' },
  });

  const mutation = useMutation({
    mutationFn: (input: ProjectCreate) =>
      apiRequest('/api/projects', ProjectSchema, { method: 'POST', body: input }),
    onSuccess: (project) => {
      setServerError(null);
      setCreated(project.name);
      form.reset();
      void queryClient.invalidateQueries({ queryKey: projectsQueryKey });
    },
    onError: (err: Error) => { setServerError(err.message); },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>New project</CardTitle>
        <CardDescription>Only the name is required. Location and number help the reviewer match documents.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={form.handleSubmit((values) => { mutation.mutate(values); })} noValidate>
          <div>
            <label htmlFor="project-name" className="text-sm font-medium">
              Project name
            </label>
            <input id="project-name" className={fieldClass} aria-invalid={!!form.formState.errors.name} aria-describedby={form.formState.errors.name ? 'project-name-error' : undefined} {...form.register('name')} />
            {form.formState.errors.name && (
              <p id="project-name-error" className="mt-1 text-xs text-destructive">
                {form.formState.errors.name.message}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="project-number" className="text-sm font-medium">
              Project number <span className="text-muted-foreground">(optional)</span>
            </label>
            <input id="project-number" className={fieldClass} {...form.register('projectNumber')} />
          </div>
          <div>
            <label htmlFor="project-location" className="text-sm font-medium">
              Location <span className="text-muted-foreground">(optional)</span>
            </label>
            <input id="project-location" className={fieldClass} {...form.register('location')} />
          </div>
          <Button type="submit" disabled={mutation.isPending} className="w-full">
            {mutation.isPending ? 'Creating…' : 'Create project'}
          </Button>
          {serverError && (
            <p role="alert" className="text-sm text-destructive">
              {serverError}
            </p>
          )}
          {created && !serverError && (
            <p role="status" className="text-sm text-emerald-800">
              Created “{created}”.
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
