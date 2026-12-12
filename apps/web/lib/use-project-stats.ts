'use client';

import { useQueries } from '@tanstack/react-query';
import type { Document, Project, ReviewFlag } from '@parseflow/shared';
import type { FieldRow } from '@/lib/schemas';
import { documentsKey, fieldsKey, flagsKey, listDocuments, listFields, listFlags } from '@/lib/queries';
import { buildProjectStats, type ProjectStats } from '@/lib/project-stats';

/**
 * Loads documents, findings and values for every project and turns them into one row per project.
 * Each project keeps its own cache entries, so a change on the project page shows up here after a refetch.
 */
export function useProjectStats(projects: Project[]): { rows: ProjectStats[]; isPending: boolean; isError: boolean } {
  const results = useQueries({
    queries: projects.flatMap((p) => [
      { queryKey: documentsKey(p.id), queryFn: () => listDocuments(p.id) },
      { queryKey: flagsKey(p.id), queryFn: () => listFlags(p.id) },
      { queryKey: fieldsKey(p.id), queryFn: () => listFields(p.id) },
    ]),
  });

  const rows = projects.map((p, i) => {
    // The three queries are interleaved per project, so each result is read back at its own index.
    const docs = (results[i * 3]?.data ?? []) as Document[];
    const flags = (results[i * 3 + 1]?.data ?? []) as ReviewFlag[];
    const fields = (results[i * 3 + 2]?.data ?? []) as FieldRow[];
    return buildProjectStats({ id: p.id, name: p.name }, docs, flags, fields.length);
  });

  return {
    rows,
    isPending: results.some((r) => r.isPending),
    isError: results.some((r) => r.isError),
  };
}
