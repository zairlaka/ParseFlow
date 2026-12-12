'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { listProjects, projectsQueryKey } from '@/lib/queries';
import { formatDate } from '@/lib/format';

export default function DashboardPage() {
  const projects = useQuery({ queryKey: projectsQueryKey, queryFn: listProjects });

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Projects and document processing across your portfolio.</p>
        </div>
        <Button asChild>
          <Link href="/projects">
            Manage projects <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </header>

      <section aria-labelledby="stats-heading">
        <h2 id="stats-heading" className="sr-only">
          Summary
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader>
              <CardDescription>Total projects</CardDescription>
              <CardTitle className="text-3xl tabular-nums">{projects.data?.length ?? '–'}</CardTitle>
            </CardHeader>
          </Card>
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Recent projects</CardTitle>
          <CardDescription>Most recently created first.</CardDescription>
        </CardHeader>
        <CardContent>
          {projects.isPending && <p className="text-sm text-muted-foreground">Loading projects…</p>}
          {projects.isError && (
            <p role="alert" className="text-sm text-destructive">
              Could not load projects. Check that the API is running on the configured address.
            </p>
          )}
          {projects.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">No projects yet. Create one to start uploading documents.</p>
          )}
          <ul className="divide-y divide-border">
            {projects.data?.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center justify-between py-3">
                <Link href={`/projects/${p.id}`} className="font-medium hover:underline">
                  {p.name}
                </Link>
                <span className="text-sm text-muted-foreground">Created {formatDate(p.createdAt)}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
