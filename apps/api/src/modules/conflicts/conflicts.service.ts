import type { Db } from '../../db/client.js';
import type { Logger } from '../../common/logger.js';
import type { FieldValueType, DocumentType, ConflictCandidate } from '@parseflow/shared';
import { detectFindings, type EngineDocument, type EngineField, type FlagDraft } from './conflict-engine.js';
import type { AuditService } from '../audit/audit.service.js';
import { SYSTEM_PRINCIPAL } from '../access/principal.js';

export interface ConflictsService {
  /** Recomputes all findings for a project. Idempotent: the same evidence gives the same flags. */
  recomputeProject(projectId: string): Promise<{ open: number; created: number; updated: number; closed: number }>;
}

/**
 * Fingerprint of the evidence behind a flag: which document and page each value came from, and the value.
 * Row ids are deliberately excluded, because re-extraction recreates rows with new ids and that is not a change in evidence.
 */
function fingerprint(draft: FlagDraft): string {
  return fingerprintRows(draft.candidates);
}

function fingerprintRows(candidates: readonly Pick<ConflictCandidate, 'documentId' | 'page' | 'normalizedValue'>[]): string {
  return JSON.stringify(
    candidates
      .map((c) => [c.documentId, c.page, c.normalizedValue])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  );
}

export function createConflictsService(deps: { db: Db; audit: AuditService; logger: Logger }): ConflictsService {
  const { db, audit, logger } = deps;

  return {
    async recomputeProject(projectId) {
      const docs = await db.document.findMany({
        where: { projectId },
        include: { pages: { select: { text: true } } },
      });
      const engineDocs: EngineDocument[] = docs.map((d) => ({
        id: d.id,
        name: d.originalFilename,
        type: (d.documentType ?? 'unknown') as DocumentType,
        hasText: d.pages.some((p) => p.text.trim().length > 0),
      }));
      const fields = await db.extractedField.findMany({ where: { projectId } });
      const engineFields: EngineField[] = fields.map((f) => ({
        id: f.id,
        documentId: f.documentId,
        fieldKey: f.fieldKey,
        subject: f.subject,
        valueType: valueTypeOf(f.fieldKey),
        rawValue: f.rawValue,
        normalizedValue: typeof f.normalizedValue === 'number' || typeof f.normalizedValue === 'string' ? f.normalizedValue : null,
        currency: f.currency,
        unit: f.unit,
        pageNumber: f.pageNumber,
        confidence: f.confidence,
        ocrConfidence: f.ocrConfidence,
        validationStatus: f.validationStatus,
        validationIssues: Array.isArray(f.validationIssues) ? (f.validationIssues as string[]) : [],
      }));

      const drafts = detectFindings({ documents: engineDocs, fields: engineFields });
      const existing = await db.reviewFlag.findMany({ where: { projectId } });
      const byKey = new Map(existing.map((f) => [f.dedupeKey, f]));
      const draftKeys = new Set(drafts.map((d) => d.dedupeKey));
      let created = 0;
      let updated = 0;
      let closed = 0;

      for (const draft of drafts) {
        const data = {
          fieldKey: draft.fieldKey,
          type: draft.type,
          severity: draft.severity,
          reason: draft.reason,
          candidates: draft.candidates as unknown as object,
        };
        const prior = byKey.get(draft.dedupeKey);
        if (!prior) {
          await db.reviewFlag.create({
            data: {
              projectId,
              dedupeKey: draft.dedupeKey,
              ...data,
              status: 'open',
              documents: { connect: draft.documentIds.map((id) => ({ id })) },
              fields: { connect: draft.fieldIds.map((id) => ({ id })) },
            },
          });
          created++;
          continue;
        }
        // A resolved or deferred flag keeps its state unless the evidence behind it has changed. Its links are
        // still refreshed, because re-extraction gives its values new row ids.
        const evidenceChanged = fingerprint(draft) !== fingerprintOfStored(prior.candidates);
        if (prior.status !== 'open' && !evidenceChanged) {
          await db.reviewFlag.update({
            where: { id: prior.id },
            data: {
              candidates: data.candidates,
              documents: { set: draft.documentIds.map((id) => ({ id })) },
              fields: { set: draft.fieldIds.map((id) => ({ id })) },
            },
          });
          continue;
        }
        await db.reviewFlag.update({
          where: { id: prior.id },
          data: {
            ...data,
            status: 'open',
            ...(prior.status === 'resolved'
              ? { resolutionNote: `Reopened: the evidence changed after it was resolved. Previous note: ${prior.resolutionNote ?? ''}`.trim(), resolvedAt: null, resolvedById: null }
              : prior.status === 'deferred'
                ? { resolutionNote: 'Reopened: the evidence changed while it was deferred.' }
                : {}),
            documents: { set: draft.documentIds.map((id) => ({ id })) },
            fields: { set: draft.fieldIds.map((id) => ({ id })) },
          },
        });
        updated++;
      }

      // Findings that no longer apply are closed, with an audit entry, rather than deleted.
      for (const prior of existing) {
        if (draftKeys.has(prior.dedupeKey) || prior.status === 'resolved') continue;
        await db.reviewFlag.update({
          where: { id: prior.id },
          data: {
            status: 'resolved',
            resolvedAt: new Date(),
            resolutionNote: 'Closed automatically: the extracted values no longer produce this finding.',
          },
        });
        await audit.record({ projectId, principal: SYSTEM_PRINCIPAL, action: 'flag.auto_closed', entityType: 'review_flag', entityId: prior.id, metadata: { type: prior.type } });
        closed++;
      }

      await updateDocumentStatuses(projectId);
      const open = await db.reviewFlag.count({ where: { projectId, status: 'open' } });
      logger.info('findings_recomputed', { projectId, created, updated, closed, open });
      return { open, created, updated, closed };
    },
  };

  /**
   * A document with an open finding is marked needs_review. When its findings close, it returns to
   * completed. Parser-reported warnings are not stored on the document, so a document that was
   * completed_with_warnings is returned to completed rather than its warnings being reconstructed.
   */
  async function updateDocumentStatuses(projectId: string): Promise<void> {
    // Deferred findings still need attention, so their documents stay marked for review.
    const openFlags = await db.reviewFlag.findMany({
      where: { projectId, status: { in: ['open', 'deferred'] } },
      select: { documents: { select: { id: true } } },
    });
    const flagged = new Set(openFlags.flatMap((f) => f.documents.map((d) => d.id)));
    const docs = await db.document.findMany({
      where: { projectId, status: { in: ['completed', 'completed_with_warnings', 'needs_review'] } },
      include: { pages: { select: { text: true } } },
    });
    for (const d of docs) {
      // A document the parser left with no text is needs_review for that reason. Findings never clear it.
      const hasText = d.pages.some((p) => p.text.trim().length > 0);
      if (!hasText) continue;
      if (flagged.has(d.id) && d.status !== 'needs_review') {
        await db.document.update({ where: { id: d.id }, data: { status: 'needs_review' } });
      } else if (!flagged.has(d.id) && d.status === 'needs_review') {
        await db.document.update({ where: { id: d.id }, data: { status: 'completed' } });
      }
    }
  }
}

function fingerprintOfStored(candidates: unknown): string {
  if (!Array.isArray(candidates)) return '';
  return fingerprintRows(candidates as ConflictCandidate[]);
}

const MONEY = new Set(['contract_value', 'original_budget', 'revised_budget', 'tax_amount', 'unit_price', 'total_price', 'invoice_total']);
const DATES = new Set(['contract_date', 'effective_date', 'start_date', 'completion_date', 'invoice_date', 'due_date']);
const NUMBERS = new Set(['material_quantity']);
const PERCENT = new Set(['retention_percentage']);

/** Value type is a property of the field key, so it is looked up here rather than stored per row. */
export function valueTypeOf(fieldKey: string): FieldValueType {
  if (MONEY.has(fieldKey)) return 'money';
  if (DATES.has(fieldKey)) return 'date';
  if (NUMBERS.has(fieldKey)) return 'number';
  if (PERCENT.has(fieldKey)) return 'percent';
  if (fieldKey === 'duration') return 'duration';
  return 'text';
}
