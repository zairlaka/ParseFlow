'use client';

import Link from 'next/link';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDate } from '@/lib/format';
import { flagsKey, listFlags, listProjects, projectsQueryKey } from '@/lib/queries';

/** Pure summary used by the overview page. Kept separate from rendering so it can be tested directly. */
export function summariseOpenFindings(counts: { name: string; open: number }[]): {
  total: number;
  projectsNeedingReview: number;
  rows: { name: string; open: number }[];
} {
  return {
    total: counts.reduce((sum, c) => sum + c.open, 0),
    projectsNeedingReview: counts.filter((c) => c.open > 0).length,
    rows: counts.filter((c) => c.open > 0),
  };
}

function summarySentence(projectCount: number, total: number, projectsNeedingReview: number): string {
  const projects = `${String(projectCount)} ${projectCount === 1 ? 'project' : 'projects'}`;
  if (projectCount === 0) return 'No projects yet. Create one to start adding documents.';
  if (total === 0) return `No open findings across ${projects}.`;
  const findings = `${String(total)} open ${total === 1 ? 'finding' : 'findings'}`;
  return `${findings} across ${String(projectsNeedingReview)} of ${projects}.`;
}

export default function OverviewPage() {
  const projects = useQuery({ queryKey: projectsQueryKey, queryFn: listProjects });
  const openByProject = useQueries({
    queries: (projects.data ?? []).map((p) => ({
      queryKey: flagsKey(p.id, 'open'),
      queryFn: () => listFlags(p.id, 'open'),
    })),
  });

  const list = projects.data ?? [];
  const counts = list.map((p, i) => ({ name: p.name, open: openByProject[i]?.data?.length ?? 0 }));
  const summary = summariseOpenFindings(counts);
  const openOf = (index: number) => openByProject[index]?.data?.length ?? 0;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {projects.isPending ? 'Loading projects…' : summarySentence(list.length, summary.total, summary.projectsNeedingReview)}
        </p>
      </header>

      {projects.isError && (
        <p role="alert" className="text-sm text-destructive">
          Projects could not be loaded. Check that the API is running on the configured address.
        </p>
      )}

      <section aria-labelledby="projects-heading" className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 id="projects-heading" className="text-base font-semibold">
            Projects
          </h2>
          <Link href="/projects" className="text-sm text-primary hover:underline">
            All projects
          </Link>
        </div>
        {list.length === 0 && !projects.isPending ? (
          <p className="rounded border border-border bg-card px-5 py-8 text-sm text-muted-foreground">
            No projects yet.{' '}
            <Link href="/projects" className="text-primary hover:underline">
              Create a project
            </Link>{' '}
            to start.
          </p>
        ) : (
          <div className="rounded border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead>
                  <TableHead>Number</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Open findings</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((p, i) => {
                  const open = openOf(i);
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        <Link href={`/projects/${p.id}`} className="font-medium text-primary hover:underline">
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell className="tabular-nums">{p.projectNumber ?? '–'}</TableCell>
                      <TableCell>{p.location ?? '–'}</TableCell>
                      <TableCell className={`text-right font-medium tabular-nums ${open > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                        {open}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(p.createdAt)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {summary.rows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Open findings by project</CardTitle>
            <CardDescription>A finding stays open until a reviewer records a decision on it.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-56 w-full" role="img" aria-label="Bar chart of open findings per project">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.rows} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dadde2" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#5c6470' }} interval={0} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#5c6470' }} width={32} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: '#eeefea' }} />
                  <Bar dataKey="open" name="Open findings" fill="#a33a32" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
