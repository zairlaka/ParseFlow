import type { Db } from '../../db/client.js';
import { errors } from '../../common/errors.js';
import { AccessPolicy } from '../access/policy.js';
import type { Principal } from '../access/principal.js';
import type { AuditService } from '../audit/audit.service.js';
import { validateValue } from '../validation/validators.js';
import { parseDate, parseMoney, parseNumber, parsePercent, parseQuantityWithUnit } from '../extraction/normalizers.js';
import { valueTypeOf } from '../conflicts/conflicts.service.js';
import type { ChangeFlagStatus, FieldValueType, ResolveFlag } from '@parseflow/shared';

/** Flag as the API returns it. Matches ReviewFlagSchema in @parseflow/shared. */
export interface FlagDto {
  id: string;
  projectId: string;
  fieldKey: string;
  type: string;
  severity: string;
  status: string;
  reason: string;
  candidates: unknown[];
  documentIds: string[];
  resolutionNote: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A field with its original value and, when a reviewer corrected it, the correction. Originals are never overwritten. */
export interface FieldDto {
  id: string;
  documentId: string;
  document: string;
  fieldKey: string;
  subject: string | null;
  rawValue: string;
  normalizedValue: unknown;
  currency: string | null;
  unit: string | null;
  pageNumber: number | null;
  confidence: number;
  ocrConfidence: number | null;
  method: string;
  validationStatus: string;
  validationIssues: string[];
  correction: { correctedValue: string; reason: string | null; createdAt: string } | null;
  effectiveValue: string;
}

export interface NoteDto {
  id: string;
  body: string;
  author: string | null;
  createdAt: string;
}

export interface FlagFilters {
  status?: 'open' | 'deferred' | 'resolved';
  severity?: string;
  type?: string;
  documentId?: string;
}

export interface ReviewService {
  listFlags(p: Principal, projectId: string, filters: FlagFilters): Promise<FlagDto[]>;
  getFlag(p: Principal, projectId: string, flagId: string): Promise<FlagDto & { notes: NoteDto[] }>;
  resolveFlag(p: Principal, projectId: string, flagId: string, input: ResolveFlag): Promise<FlagDto>;
  changeStatus(p: Principal, projectId: string, flagId: string, input: ChangeFlagStatus): Promise<FlagDto>;
  addNote(p: Principal, projectId: string, flagId: string, body: string): Promise<NoteDto>;
  listFields(p: Principal, projectId: string, documentId?: string): Promise<FieldDto[]>;
  activity(p: Principal, projectId: string): Promise<{ id: string; actor: string; action: string; entityType: string; entityId: string | null; metadata: unknown; createdAt: string }[]>;
}

/**
 * Checks that a correction is a valid value for its field, using the same normalisers and validators as extraction.
 * An invalid correction is refused, so a typo cannot become a "reviewed" value.
 */
export function normaliseCorrection(valueType: FieldValueType, raw: string): { normalized: number | string | null; currency: string | null; unit: string | null } {
  switch (valueType) {
    case 'money': {
      const m = parseMoney(raw);
      return { normalized: m?.amount ?? null, currency: m?.currency ?? null, unit: null };
    }
    case 'date':
      return { normalized: parseDate(raw), currency: null, unit: null };
    case 'percent':
      return { normalized: parsePercent(raw), currency: null, unit: null };
    case 'number': {
      const q = parseQuantityWithUnit(raw);
      return { normalized: q?.quantity ?? parseNumber(raw), currency: null, unit: q?.unit ?? null };
    }
    default:
      return { normalized: raw.trim(), currency: null, unit: null };
  }
}

export function createReviewService(deps: { db: Db; audit: AuditService }): ReviewService {
  const { db, audit } = deps;

  async function assertFlag(projectId: string, flagId: string) {
    const flag = await db.reviewFlag.findFirst({ where: { id: flagId, projectId }, include: { fields: true } });
    if (!flag) throw errors.notFound('Review flag');
    return flag;
  }

  function toFlagDto(f: {
    id: string;
    projectId: string;
    fieldKey: string;
    type: string;
    severity: string;
    status: string;
    reason: string;
    candidates: unknown;
    resolutionNote: string | null;
    resolvedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    documents?: { id: string }[];
    resolvedBy?: { name: string } | null;
  }): FlagDto {
    return {
      id: f.id,
      projectId: f.projectId,
      fieldKey: f.fieldKey,
      type: f.type,
      severity: f.severity,
      status: f.status,
      reason: f.reason,
      candidates: Array.isArray(f.candidates) ? f.candidates : [],
      documentIds: (f.documents ?? []).map((d) => d.id),
      resolutionNote: f.resolutionNote,
      resolvedBy: f.resolvedBy?.name ?? null,
      resolvedAt: f.resolvedAt?.toISOString() ?? null,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
    };
  }

  const flagInclude = { documents: { select: { id: true } }, resolvedBy: { select: { name: true } } } as const;

  return {
    async listFlags(p, projectId, filters) {
      AccessPolicy.assertCanRead(p);
      const flags = await db.reviewFlag.findMany({
        where: {
          projectId,
          ...(filters.status ? { status: filters.status } : {}),
          ...(filters.severity ? { severity: filters.severity as never } : {}),
          ...(filters.type ? { type: filters.type as never } : {}),
          ...(filters.documentId ? { documents: { some: { id: filters.documentId } } } : {}),
        },
        include: flagInclude,
        orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      });
      return flags.map(toFlagDto);
    },

    async getFlag(p, projectId, flagId) {
      AccessPolicy.assertCanRead(p);
      const flag = await db.reviewFlag.findFirst({
        where: { id: flagId, projectId },
        include: { ...flagInclude, notes: { orderBy: { createdAt: 'asc' }, include: { author: { select: { name: true } } } } },
      });
      if (!flag) throw errors.notFound('Review flag');
      return { ...toFlagDto(flag), notes: flag.notes.map((n) => ({ id: n.id, body: n.body, author: n.author?.name ?? null, createdAt: n.createdAt.toISOString() })) };
    },

    async resolveFlag(p, projectId, flagId, input) {
      AccessPolicy.assertCanReview(p);
      const flag = await assertFlag(projectId, flagId);
      if (flag.status === 'resolved') {
        throw errors.conflict('This finding is already resolved. It reopens automatically only if its evidence changes.');
      }

      let correctionCreated = false;
      if (input.correction) {
        const field = flag.fields.find((f) => f.id === input.correction?.extractedFieldId);
        if (!field) throw errors.validation('The correction must target a field that is part of this finding.');
        const valueType = valueTypeOf(field.fieldKey);
        const norm = normaliseCorrection(valueType, input.correction.correctedValue);
        const check = validateValue(valueType, norm.normalized, norm.currency);
        if (check.status === 'invalid') {
          throw errors.validation('The corrected value is not valid for this field.', { issues: check.issues });
        }
        // The correction is a separate record. The extracted original is left as it was.
        await db.fieldCorrection.create({
          data: {
            projectId,
            extractedFieldId: field.id,
            previousValue: field.rawValue,
            correctedValue: input.correction.correctedValue,
            reason: input.correction.reason ?? null,
            correctedById: p.userId,
          },
        });
        correctionCreated = true;
        await audit.record({ projectId, principal: p, action: 'field.corrected', entityType: 'extracted_field', entityId: field.id, metadata: { fieldKey: field.fieldKey } });
      }

      const updated = await db.reviewFlag.update({
        where: { id: flagId },
        data: { status: 'resolved', resolutionNote: input.note, resolvedAt: new Date(), resolvedById: p.userId },
        include: flagInclude,
      });
      await audit.record({
        projectId,
        principal: p,
        action: 'flag.resolved',
        entityType: 'review_flag',
        entityId: flagId,
        metadata: { type: flag.type, correctionApplied: correctionCreated },
      });
      return toFlagDto(updated);
    },

    async changeStatus(p, projectId, flagId, input) {
      AccessPolicy.assertCanReview(p);
      const flag = await assertFlag(projectId, flagId);
      if (flag.status === input.status) {
        throw errors.conflict(`This finding is already ${input.status}.`);
      }
      // Deferring is for an open finding. A resolved one is reopened first, which keeps its history clear.
      if (input.status === 'deferred' && flag.status !== 'open') {
        throw errors.conflict('Only an open finding can be deferred. Reopen it first.');
      }
      const reopening = input.status === 'open';
      const updated = await db.reviewFlag.update({
        where: { id: flagId },
        data: {
          status: input.status,
          ...(reopening ? { resolvedAt: null, resolvedById: null } : {}),
        },
        include: flagInclude,
      });
      // The reason is kept as a note, so the history of the finding reads on its own.
      await db.reviewNote.create({ data: { flagId, body: `${flag.status} → ${input.status}: ${input.note}`, authorId: p.userId } });
      await audit.record({
        projectId,
        principal: p,
        action: 'flag.status_changed',
        entityType: 'review_flag',
        entityId: flagId,
        metadata: { from: flag.status, to: input.status },
      });
      return toFlagDto(updated);
    },

    async addNote(p, projectId, flagId, body) {
      AccessPolicy.assertCanReview(p);
      await assertFlag(projectId, flagId);
      const note = await db.reviewNote.create({ data: { flagId, body, authorId: p.userId }, include: { author: { select: { name: true } } } });
      await audit.record({ projectId, principal: p, action: 'flag.note_added', entityType: 'review_flag', entityId: flagId, metadata: {} });
      return { id: note.id, body: note.body, author: note.author?.name ?? null, createdAt: note.createdAt.toISOString() };
    },

    async listFields(p, projectId, documentId) {
      AccessPolicy.assertCanRead(p);
      const rows = await db.extractedField.findMany({
        where: { projectId, ...(documentId ? { documentId } : {}) },
        include: { document: { select: { originalFilename: true } }, corrections: { orderBy: { createdAt: 'desc' }, take: 1 } },
        orderBy: [{ documentId: 'asc' }, { fieldKey: 'asc' }, { createdAt: 'asc' }],
      });
      return rows.map((r) => {
        const c = r.corrections[0];
        return {
          id: r.id,
          documentId: r.documentId,
          document: r.document.originalFilename,
          fieldKey: r.fieldKey,
          subject: r.subject,
          rawValue: r.rawValue,
          normalizedValue: r.normalizedValue,
          currency: r.currency,
          unit: r.unit,
          pageNumber: r.pageNumber,
          confidence: r.confidence,
          ocrConfidence: r.ocrConfidence,
          method: r.method,
          validationStatus: r.validationStatus,
          validationIssues: Array.isArray(r.validationIssues) ? (r.validationIssues as string[]) : [],
          correction: c ? { correctedValue: c.correctedValue, reason: c.reason, createdAt: c.createdAt.toISOString() } : null,
          effectiveValue: c?.correctedValue ?? r.rawValue,
        };
      });
    },

    async activity(p, projectId) {
      AccessPolicy.assertCanRead(p);
      const events = await db.auditEvent.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' }, take: 200 });
      return events.map((e) => ({
        id: e.id,
        actor: e.actorLabel,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        metadata: e.metadata,
        createdAt: e.createdAt.toISOString(),
      }));
    },
  };
}
