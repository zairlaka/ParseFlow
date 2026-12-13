import { SEVERITIES, type Document, type ReviewFlag, type Severity } from '@parseflow/shared';

/** The document statuses a reviewer cares about, grouped so the chart stays readable. */
export type StatusGroup = 'completed' | 'review' | 'processing' | 'failed';

export const STATUS_GROUP_LABELS: Record<StatusGroup, string> = {
  completed: 'Completed',
  review: 'Needs review',
  processing: 'Processing',
  failed: 'Failed',
};

export function statusGroup(status: Document['status']): StatusGroup {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'needs_review':
    case 'completed_with_warnings':
      return 'review';
    case 'failed':
      return 'failed';
    default:
      return 'processing';
  }
}

export interface ProjectStats {
  id: string;
  name: string;
  documents: number;
  statusCounts: Record<StatusGroup, number>;
  /** Findings still needing a decision: open, plus deferred (waiting, so not yet decided). */
  open: number;
  /** The part of `open` that a reviewer has deferred while information is awaited. */
  deferred: number;
  resolved: number;
  openBySeverity: Record<Severity, number>;
  values: number;
}

export interface ProjectRef {
  id: string;
  name: string;
}

/** Turns one project's documents, findings and extracted values into the numbers the pages show. */
export function buildProjectStats(
  project: ProjectRef,
  documents: Document[],
  flags: ReviewFlag[],
  valueCount: number,
): ProjectStats {
  const statusCounts: Record<StatusGroup, number> = { completed: 0, review: 0, processing: 0, failed: 0 };
  for (const d of documents) statusCounts[statusGroup(d.status)] += 1;

  const openBySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  let open = 0;
  let deferred = 0;
  let resolved = 0;
  for (const f of flags) {
    if (f.status === 'resolved') {
      resolved += 1;
      continue;
    }
    // Deferred still needs a decision, so it counts with the open findings, as the server does for document status.
    open += 1;
    if (f.status === 'deferred') deferred += 1;
    openBySeverity[f.severity] += 1;
  }

  return {
    id: project.id,
    name: project.name,
    documents: documents.length,
    statusCounts,
    open,
    deferred,
    resolved,
    openBySeverity,
    values: valueCount,
  };
}

/** Share of findings that have a reviewer decision, from 0 to 1. A project with none counts as complete. */
export function reviewedShare(stats: Pick<ProjectStats, 'open' | 'resolved'>): number {
  const total = stats.open + stats.resolved;
  return total === 0 ? 1 : stats.resolved / total;
}

export function sumStats(rows: ProjectStats[]) {
  const statusCounts: Record<StatusGroup, number> = { completed: 0, review: 0, processing: 0, failed: 0 };
  const openBySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  let documents = 0;
  let open = 0;
  let deferred = 0;
  let resolved = 0;
  let values = 0;
  for (const r of rows) {
    documents += r.documents;
    open += r.open;
    deferred += r.deferred;
    resolved += r.resolved;
    values += r.values;
    for (const g of Object.keys(statusCounts) as StatusGroup[]) statusCounts[g] += r.statusCounts[g];
    for (const s of SEVERITIES) openBySeverity[s] += r.openBySeverity[s];
  }
  return { documents, open, deferred, resolved, values, statusCounts, openBySeverity };
}
