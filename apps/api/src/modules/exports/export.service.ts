import type { Db } from '../../db/client.js';
import { errors } from '../../common/errors.js';
import { AccessPolicy } from '../access/policy.js';
import type { Principal } from '../access/principal.js';
import type { AuditService } from '../audit/audit.service.js';
import type { ReviewService } from '../review/review.service.js';

export type ExportFormat = 'json' | 'csv';

export interface ExportFile {
  contentType: string;
  filename: string;
  body: string;
}

/**
 * CSV cell escaping. Quotes and line breaks are escaped per RFC 4180. A cell starting with a formula character
 * is prefixed with an apostrophe, so a spreadsheet cannot execute text that came from a document.
 */
export function csvCell(value: unknown): string {
  let s: string;
  if (value === null || value === undefined) s = '';
  else if (typeof value === 'string') s = value;
  else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') s = String(value);
  // Objects and arrays only reach here from the API's own data, and those always serialise.
  else s = JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_COLUMNS = [
  'document',
  'page',
  'field',
  'subject',
  'original_value',
  'normalized_value',
  'currency',
  'unit',
  'confidence',
  'ocr_confidence',
  'method',
  'validation_status',
  'corrected_value',
  'correction_reason',
  'effective_value',
] as const;

export interface ExportService {
  build(p: Principal, projectId: string, format: ExportFormat): Promise<ExportFile>;
}

export function createExportService(deps: { db: Db; audit: AuditService; review: ReviewService }): ExportService {
  const { db, audit, review } = deps;

  return {
    async build(p, projectId, format) {
      AccessPolicy.assertCanRead(p);
      const project = await db.project.findUnique({ where: { id: projectId } });
      if (!project) throw errors.notFound('Project');
      const fields = await review.listFields(p, projectId);
      const flags = await review.listFlags(p, projectId, {});
      const stamp = new Date().toISOString().slice(0, 10);
      await audit.record({ projectId, principal: p, action: 'project.exported', entityType: 'project', entityId: projectId, metadata: { format, fields: fields.length, flags: flags.length } });

      if (format === 'json') {
        const body = JSON.stringify(
          {
            project: { id: project.id, name: project.name, projectNumber: project.projectNumber, location: project.location },
            generatedAt: new Date().toISOString(),
            notice:
              'original_value is the text as extracted. correction is a reviewer decision recorded separately. effective_value is the correction when one exists, otherwise the original. Nothing here is a verified fact until a human has reviewed the findings.',
            fields: fields.map((f) => ({
              document: f.document,
              page: f.pageNumber,
              field: f.fieldKey,
              subject: f.subject,
              original: {
                value: f.rawValue,
                normalizedValue: f.normalizedValue,
                currency: f.currency,
                unit: f.unit,
                confidence: f.confidence,
                ocrConfidence: f.ocrConfidence,
                method: f.method,
                validationStatus: f.validationStatus,
                validationIssues: f.validationIssues,
              },
              correction: f.correction,
              effectiveValue: f.effectiveValue,
            })),
            flags: flags.map((f) => ({
              field: f.fieldKey,
              type: f.type,
              severity: f.severity,
              status: f.status,
              reason: f.reason,
              resolutionNote: f.resolutionNote,
              resolvedAt: f.resolvedAt,
            })),
          },
          null,
          2,
        );
        return { contentType: 'application/json; charset=utf-8', filename: `${slug(project.name)}-${stamp}.json`, body };
      }

      const lines = [CSV_COLUMNS.join(',')];
      for (const f of fields) {
        lines.push(
          [
            f.document,
            f.pageNumber,
            f.fieldKey,
            f.subject,
            f.rawValue,
            f.normalizedValue,
            f.currency,
            f.unit,
            f.confidence,
            f.ocrConfidence,
            f.method,
            f.validationStatus,
            f.correction?.correctedValue ?? null,
            f.correction?.reason ?? null,
            f.effectiveValue,
          ]
            .map(csvCell)
            .join(','),
        );
      }

      return { contentType: 'text/csv; charset=utf-8', filename: `${slug(project.name)}-${stamp}.csv`, body: lines.join('\r\n') + '\r\n' };
    },
  };
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
}
