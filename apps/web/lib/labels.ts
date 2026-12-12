import type { FlagType, Severity } from '@parseflow/shared';

/** Plain-English labels for stored codes. Unknown codes fall back to a readable form of the code itself. */
const ACTIONS: Record<string, string> = {
  'project.created': 'Project created',
  'project.exported': 'Export generated',
  'project.ai_mode_changed': 'AI mode changed for this project',
  'document.uploaded': 'Document uploaded',
  'document.reprocess_requested': 'Reprocessing requested',
  'flag.resolved': 'Finding resolved',
  'flag.note_added': 'Note added',
  'flag.auto_closed': 'Finding closed automatically',
  'field.corrected': 'Value corrected',
};

export function actionLabel(action: string): string {
  return ACTIONS[action] ?? action.replace(/[._]/g, ' ');
}

export const FLAG_TYPE_LABELS: Record<FlagType, string> = {
  missing: 'Missing',
  conflict: 'Conflict',
  invalid: 'Invalid value',
  low_confidence: 'Check against original',
  duplicate_document: 'Possible duplicate',
  unit_mismatch: 'Unit mismatch',
  date_inconsistency: 'Date inconsistency',
  currency_mismatch: 'Currency mismatch',
};

export const SEVERITY_TONE: Record<Severity, 'danger' | 'warning' | 'info' | 'neutral'> = {
  critical: 'danger',
  high: 'danger',
  medium: 'warning',
  low: 'info',
};

export const DOCUMENT_STATUS_LABEL: Record<string, string> = {
  uploaded: 'Uploaded',
  queued: 'Queued',
  processing: 'Processing',
  completed: 'Completed',
  completed_with_warnings: 'Completed with warnings',
  failed: 'Failed',
  needs_review: 'Needs review',
};

export const DOCUMENT_STATUS_TONE: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  uploaded: 'neutral',
  queued: 'info',
  processing: 'info',
  completed: 'success',
  completed_with_warnings: 'warning',
  failed: 'danger',
  needs_review: 'warning',
};

export function formatConfidence(fraction: number): string {
  return `${String(Math.round(fraction * 100))}%`;
}
