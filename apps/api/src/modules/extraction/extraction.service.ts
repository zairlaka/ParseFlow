import type { Db } from '../../db/client.js';
import type { Logger } from '../../common/logger.js';
import { errors } from '../../common/errors.js';
import { classifyDocument } from './classifier.js';
import { extractCandidates, type PageInput } from './extractor.js';
import type { ConflictsService } from '../conflicts/conflicts.service.js';

export interface ExtractionService {
  /** Classifies a document and stores its extracted fields. Then recomputes project-wide findings. */
  extractDocument(documentId: string): Promise<{ documentType: string; fieldCount: number }>;
}

export function createExtractionService(deps: { db: Db; logger: Logger; conflicts: ConflictsService }): ExtractionService {
  const { db, logger, conflicts } = deps;

  return {
    async extractDocument(documentId) {
      const doc = await db.document.findUniqueOrThrow({
        where: { id: documentId },
        include: { pages: { orderBy: { pageNumber: 'asc' } } },
      });

      // Re-extraction replaces field rows. Doing that under existing reviewer corrections would
      // silently detach them, so it is refused and the document must be handled explicitly.
      const correctionCount = await db.fieldCorrection.count({ where: { extractedField: { documentId } } });
      if (correctionCount > 0) {
        throw errors.conflict('This document has reviewer corrections, so it cannot be re-extracted in place.');
      }

      const pages: PageInput[] = doc.pages.map((p) => ({
        pageNumber: p.pageNumber,
        text: p.text,
        ocrApplied: p.ocrApplied,
        ocrConfidence: p.ocrConfidence,
      }));
      const classification = classifyDocument(pages[0]?.text ?? '');
      const candidates = extractCandidates(pages, classification.type);

      await db.$transaction(async (tx) => {
        await tx.extractedField.deleteMany({ where: { documentId } });
        if (candidates.length > 0) {
          await tx.extractedField.createMany({
            data: candidates.map((c) => ({
              projectId: doc.projectId,
              documentId,
              fieldKey: c.fieldKey,
              subject: c.subject,
              rawValue: c.rawValue,
              normalizedValue: c.normalizedValue === null ? undefined : c.normalizedValue,
              currency: c.currency,
              unit: c.unit,
              pageNumber: c.pageNumber,
              evidence: c.evidence,
              confidence: c.confidence,
              ocrConfidence: c.ocrConfidence,
              method: 'deterministic',
              validationStatus: c.validation.status,
              validationIssues: c.validation.issues.length > 0 ? c.validation.issues : undefined,
              extractorVersion: c.extractorVersion,
            })),
          });
        }
        await tx.document.update({
          where: { id: documentId },
          data: { documentType: classification.type, documentTypeSource: classification.source },
        });
      });

      logger.info('document_extracted', { documentId, type: classification.type, fields: candidates.length });
      await conflicts.recomputeProject(doc.projectId);
      return { documentType: classification.type, fieldCount: candidates.length };
    },
  };
}
