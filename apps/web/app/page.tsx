'use client';

import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DocumentStatusChart, ReviewProgressChart, SeverityChart } from '@/components/stats/overview-charts';
import { StatTile } from '@/components/stats/stat-tile';
import { formatDate } from '@/lib/format';
import { reviewedShare, sumStats, type ProjectStats } from '@/lib/project-stats';
import { useProjectStats } from '@/lib/use-project-stats';
import { projectsQueryKey, listProjects } from '@/lib/queries';
import { useQuery } from '@tanstack/react-query';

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

function summarySentence(projectCount: number, open: number, projectsNeedingReview: number): string {
  const projects = `${String(projectCount)} ${projectCount === 1 ? 'project' : 'projects'}`;
  if (projectCount === 0) return 'No projects yet. Create one to start adding documents.';
  if (open === 0) return `No open findings across ${projects}.`;
  const findings = `${String(open)} open ${open === 1 ? 'finding' : 'findings'}`;
  return `${findings} across ${String(projectsNeedingReview)} of ${projects}.`;
}

export default function OverviewPage() {
  const projects = useQuery({ queryKey: projectsQueryKey, queryFn: listProjects });
  const list = projects.data ?? [];
  const stats = useProjectStats(list);
  const rows: ProjectStats[] = stats.rows;
  const totals = sumStats(rows);
  const reviewed = totals.open + totals.resolved === 0 ? 100 : Math.round((totals.resolved / (totals.open + totals.resolved)) * 100);
  const needing = rows.filter((r) => r.open > 0).length;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {projects.isPending ? 'Loading projects…' : summarySentence(list.length, totals.open, needing)}
        </p>
      </header>

      {projects.isError && (
        <p role="alert" className="text-sm text-destructive">
          Projects could not be loaded. Check that the API is running on the configured address.
        </p>
      )}

      {list.length > 0 && (
        <section aria-label="Totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Projects" value={String(list.length)} />
          <StatTile label="Documents" value={String(totals.documents)} detail={`${String(totals.statusCounts.review)} need review`} />
          <StatTile label="Open findings" value={String(totals.open)} alert={totals.open > 0} detail={`${String(needing)} ${needing === 1 ? 'project' : 'projects'}`} />
          <StatTile label="Reviewed" value={`${String(reviewed)}%`} detail={`${String(totals.resolved)} of ${String(totals.open + totals.resolved)} findings`} />
        </section>
      )}

      {list.length > 0 && !stats.isPending && (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Review progress by project</CardTitle>
              <CardDescription>A finding is open until a reviewer records a decision on it.</CardDescription>
            </CardHeader>
            <CardContent>
              <ReviewProgressChart rows={rows} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Documents by status</CardTitle>
              <CardDescription>Across every project. Needs review includes files with warnings.</CardDescription>
            </CardHeader>
            <CardContent>
              <DocumentStatusChart counts={totals.statusCounts} />
            </CardContent>
          </Card>
        </div>
      )}

      {totals.open > 0 && !stats.isPending && (
        <Card>
          <CardHeader>
            <CardTitle>Open findings by severity</CardTitle>
            <CardDescription>Critical and high findings should be settled before the application is submitted.</CardDescription>
          </CardHeader>
          <CardContent>
            <SeverityChart rows={rows} />
          </CardContent>
        </Card>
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
                  <TableHead className="text-right">Documents</TableHead>
                  <TableHead className="text-right">Values</TableHead>
                  <TableHead className="text-right">Open findings</TableHead>
                  <TableHead>Reviewed</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((p, i) => {
                  const r = rows[i];
                  const open = r?.open ?? 0;
                  const share = r ? reviewedShare(r) : 1;
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        <Link href={`/projects/${p.id}`} className="font-medium text-primary hover:underline">
                          {p.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{[p.projectNumber, p.location].filter(Boolean).join(' · ')}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r?.documents ?? '–'}</TableCell>
                      <TableCell className="text-right tabular-nums">{r?.values ?? '–'}</TableCell>
                      <TableCell className={`text-right font-medium tabular-nums ${open > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>{open}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-28 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
                            <div className="h-full bg-success" style={{ width: `${String(Math.round(share * 100))}%` }} />
                          </div>
                          <span className="text-xs tabular-nums text-muted-foreground">{Math.round(share * 100)}%</span>
                        </div>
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
    </div>
  );
}
