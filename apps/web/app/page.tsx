'use client';

import Link from 'next/link';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDate } from '@/lib/format';
import { flagsKey, listFlags, listProjects, projectsQueryKey } from '@/lib/queries';

/** Pure summary used by the dashboard. Kept separate from rendering so it can be tested directly. */
export function summariseOpenFindings(counts: { name: string; open: number }[]): { total: number; projectsNeedingReview: number; rows: { name: string; open: number }[] } {
  return {
    total: counts.reduce((sum, c) => sum + c.open, 0),
    projectsNeedingReview: counts.filter((c) => c.open > 0).length,
    rows: counts.filter((c) => c.open > 0),
  };
}

export default function DashboardPage() {
  const projects = useQuery({ queryKey: projectsQueryKey, queryFn: listProjects });
  const openByProject = useQueries({
    queries: (projects.data ?? []).map((p) => ({
      queryKey: flagsKey(p.id, 'open'),
      queryFn: () => listFlags(p.id, 'open'),
    })),
  });

  const counts = (projects.data ?? []).map((p, i) => ({ name: p.name, open: openByProject[i]?.data?.length ?? 0 }));
  const summary = summariseOpenFindings(counts);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Projects, and the findings that still need a reviewer.</p>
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
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardDescription>Projects</CardDescription>
              <CardTitle className="text-3xl tabular-nums">{projects.data?.length ?? '–'}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Open findings</CardDescription>
              <CardTitle className="text-3xl tabular-nums">{projects.data ? summary.total : '–'}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Projects needing review</CardDescription>
              <CardTitle className="text-3xl tabular-nums">{projects.data ? summary.projectsNeedingReview : '–'}</CardTitle>
            </CardHeader>
          </Card>
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Open findings by project</CardTitle>
          <CardDescription>Findings are counted until a reviewer records a decision on them.</CardDescription>
        </CardHeader>
        <CardContent>
          {projects.isError && (
            <p role="alert" className="text-sm text-destructive">
              Could not load projects. Check that the API is running on the configured address.
            </p>
          )}
          {projects.data && summary.rows.length === 0 && <p className="text-sm text-muted-foreground">No open findings.</p>}
          {summary.rows.length > 0 && (
            <div className="h-64 w-full" role="img" aria-label="Bar chart of open findings per project">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.rows} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={32} />
                  <Tooltip />
                  <Bar dataKey="open" name="Open findings" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent projects</CardTitle>
          <CardDescription>Most recently created first.</CardDescription>
        </CardHeader>
        <CardContent>
          {projects.isPending && <p className="text-sm text-muted-foreground">Loading projects…</p>}
          {projects.data?.length === 0 && <p className="text-sm text-muted-foreground">No projects yet. Create one to start uploading documents.</p>}
          <ul className="divide-y divide-border">
            {projects.data?.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center justify-between py-3">
                <Link href={`/projects/${p.id}`} className="font-medium hover:underline">
                  {p.name}
                </Link>
                <span className="text-sm text-muted-foreground">{formatDate(p.createdAt)}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
