'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { listProjects, projectsQueryKey } from '@/lib/queries';
import { formatDate } from '@/lib/format';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { NewProjectForm } from '@/components/new-project-form';

export default function ProjectsPage() {
  const projects = useQuery({ queryKey: projectsQueryKey, queryFn: listProjects });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <Card>
        <CardHeader>
          <CardTitle>Projects</CardTitle>
          <CardDescription>Each project groups its documents, extracted fields and review flags.</CardDescription>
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
                  <TableHead>Name</TableHead>
                  <TableHead>Number</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {projects.data.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <Link href={`/projects/${p.id}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                    </TableCell>
                    <TableCell>{p.projectNumber ?? '—'}</TableCell>
                    <TableCell>{p.location ?? '—'}</TableCell>
                    <TableCell>{formatDate(p.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <NewProjectForm />
    </div>
  );
}
