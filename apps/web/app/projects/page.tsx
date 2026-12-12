'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { listProjects, projectsQueryKey } from '@/lib/queries';
import { formatDate } from '@/lib/format';
import { reviewedShare } from '@/lib/project-stats';
import { useProjectStats } from '@/lib/use-project-stats';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { NewProjectForm } from '@/components/new-project-form';

export default function ProjectsPage() {
  const projects = useQuery({ queryKey: projectsQueryKey, queryFn: listProjects });
  const list = projects.data ?? [];
  const stats = useProjectStats(list);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
      <Card>
        <CardHeader>
          <CardTitle>Projects</CardTitle>
          <CardDescription>Each project groups its documents, extracted values and review findings.</CardDescription>
        </CardHeader>
        <CardContent>
          {projects.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
          {projects.isError && (
            <p role="alert" className="text-sm text-destructive">
              Could not load projects.
            </p>
          )}
          {projects.data && (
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
                  const r = stats.rows[i];
                  const share = r ? reviewedShare(r) : 1;
                  const open = r?.open ?? 0;
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        <Link href={`/projects/${p.id}`} className="font-medium hover:underline">
                          {p.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{p.projectNumber ?? 'No number yet'}</span>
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
                      <TableCell>{formatDate(p.createdAt)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <NewProjectForm />
    </div>
  );
}
