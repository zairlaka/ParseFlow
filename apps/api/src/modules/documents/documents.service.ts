import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { Prisma } from '../../generated/prisma/client.js';
import type { Document as DocumentRow } from '../../generated/prisma/client.js';
import type { Db } from '../../db/client.js';
import { errors } from '../../common/errors.js';
import type { Logger } from '../../common/logger.js';
import type { AiRun, Document as DocumentDto, DocumentPage as DocumentPageDto } from '@parseflow/shared';
import { DocumentTypeSchema, DocumentStatusSchema } from '@parseflow/shared';
import type { Principal } from '../access/principal.js';
import { AccessPolicy } from '../access/policy.js';
import type { AuditService } from '../audit/audit.service.js';
import type { DocumentStorageProvider } from '../storage/storage.types.js';
import type { JobQueue } from '../jobs/job-queue.js';
import { sanitizeFilename, validateUploadedFile, type UploadRejection } from './file-validation.js';

export interface UploadedTempFile {
  originalName: string;
  /** Path of the temporary file written by the upload middleware. Deleted by this service. */
  path: string;
  /** Client-declared MIME type. Recorded for diagnostics only; never trusted. */
  declaredMime: string;
}

export type UploadItemResult =
  | { filename: string; status: 'accepted'; document: DocumentDto }
  | { filename: string; status: 'duplicate'; existingDocumentId: string; message: string }
  | { filename: string; status: 'rejected'; rejection: UploadRejection };

export interface DocumentDownload {
  stream: Readable;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export interface DocumentsServiceDeps {
  db: Db;
  storage: DocumentStorageProvider;
  queue: JobQueue;
  audit: AuditService;
  logger: Logger;
  maxBytes: number;
  maxFiles: number;
}

export function toDocumentDto(row: DocumentRow, reviewerCorrections = 0): DocumentDto {
  const type = row.documentType && DocumentTypeSchema.safeParse(row.documentType);
  const status = DocumentStatusSchema.safeParse(row.status);
  return {
    id: row.id,
    projectId: row.projectId,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    extension: row.extension,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    documentType: type && type.success ? (type.data) : null,
    status: (status.success ? status.data : 'failed'),
    pageCount: row.pageCount,
    parserName: row.parserName,
    ocrEngine: row.ocrEngine,
    errorMessage: row.errorMessage,
    reviewerCorrections,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface DocumentsService {
  upload(p: Principal, projectId: string, files: UploadedTempFile[]): Promise<UploadItemResult[]>;
  list(p: Principal, projectId: string): Promise<DocumentDto[]>;
  get(p: Principal, projectId: string, documentId: string): Promise<DocumentDto>;
  openOriginal(p: Principal, projectId: string, documentId: string): Promise<DocumentDownload>;
  pages(p: Principal, projectId: string, documentId: string): Promise<DocumentPageDto[]>;
  remove(p: Principal, projectId: string, documentId: string): Promise<void>;
  reprocess(p: Principal, projectId: string, documentId: string): Promise<DocumentDto>;
  /** Latest AI step per document in the project. Documents that never reached the AI step are absent. */
  latestAiRuns(p: Principal, projectId: string): Promise<AiRun[]>;
}

export function createDocumentsService(deps: DocumentsServiceDeps): DocumentsService {
  const { db, storage, queue, audit, logger } = deps;

  function assertCanRead(p: Principal): void {
    if (!AccessPolicy.canReadProject(p)) throw errors.forbidden();
  }

  async function assertProject(projectId: string): Promise<void> {
    const exists = await db.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!exists) throw errors.notFound('Project');
  }

  /** Reviewer corrections per document, counted from the stored corrections. */
  async function correctionCounts(projectId: string, documentId?: string): Promise<Map<string, number>> {
    const rows = await db.fieldCorrection.findMany({
      where: { extractedField: { document: { projectId, ...(documentId ? { id: documentId } : {}) } } },
      select: { extractedField: { select: { documentId: true } } },
    });
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.extractedField.documentId, (counts.get(r.extractedField.documentId) ?? 0) + 1);
    return counts;
  }

  async function loadDocument(projectId: string, documentId: string): Promise<DocumentRow> {
    const row = await db.document.findFirst({ where: { id: documentId, projectId } });
    if (!row) throw errors.notFound('Document');
    return row;
  }

  async function discard(path: string): Promise<void> {
    await rm(path, { force: true });
  }

  async function processOne(p: Principal, projectId: string, file: UploadedTempFile): Promise<UploadItemResult> {
    const filename = sanitizeFilename(file.originalName);
    const outcome = await validateUploadedFile(file.path, file.originalName, deps.maxBytes);
    if (!outcome.ok) {
      logger.info('upload_rejected', { projectId, code: outcome.rejection.code, declaredMime: file.declaredMime });
      return { filename, status: 'rejected', rejection: outcome.rejection };
    }

    const existing = await db.document.findUnique({
      where: { projectId_sha256: { projectId, sha256: outcome.sha256 } },
      select: { id: true },
    });
    if (existing) {
      return {
        filename,
        status: 'duplicate',
        existingDocumentId: existing.id,
        message: 'This file has already been uploaded to this project.',
      };
    }

    const documentId = randomUUID();
    const storageKey = `projects/${projectId}/${documentId}.${outcome.kind.extension}`;
    try {
      const created = await db.document.create({
        data: {
          id: documentId,
          projectId,
          originalFilename: filename,
          storedFilename: `${documentId}.${outcome.kind.extension}`,
          storageProvider: storage.name,
          storageKey,
          mimeType: outcome.detectedMime,
          extension: outcome.kind.extension,
          sizeBytes: outcome.sizeBytes,
          sha256: outcome.sha256,
          status: 'uploaded',
          uploadedById: p.userId,
        },
      });

      await storage.put(storageKey, createReadStream(file.path), {
        contentType: outcome.detectedMime,
        sizeBytes: outcome.sizeBytes,
      });

      const job = await db.processingJob.create({
        data: { documentId, idempotencyKey: `${documentId}:${outcome.sha256}:v1`, status: 'queued' },
      });
      const updated = await db.document.update({ where: { id: documentId }, data: { status: 'queued' } });
      await queue.enqueue(job.id);
      await audit.record({
        projectId,
        principal: p,
        action: 'document.uploaded',
        entityType: 'document',
        entityId: created.id,
        metadata: { extension: outcome.kind.extension, sizeBytes: outcome.sizeBytes },
      });
      return { filename, status: 'accepted', document: toDocumentDto(updated) };
    } catch (err) {
      // Lost a race with an identical upload: report it as a duplicate, not a failure.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const dup = await db.document.findUnique({ where: { projectId_sha256: { projectId, sha256: outcome.sha256 } }, select: { id: true } });
        if (dup) {
          return { filename, status: 'duplicate', existingDocumentId: dup.id, message: 'This file has already been uploaded to this project.' };
        }
      }
      logger.error('document_store_failed', { projectId, documentId, error: err });
      await db.document.deleteMany({ where: { id: documentId } }).catch(() => undefined);
      return {
        filename,
        status: 'rejected',
        rejection: { code: 'storage_failed', message: 'The file could not be stored. Please try again.' },
      };
    }
  }

  return {
    async upload(p, projectId, files) {
      AccessPolicy.assertCanWrite(p);
      await assertProject(projectId);
      if (files.length === 0) throw errors.badRequest('No files were attached. Use the "files" field.');
      if (files.length > deps.maxFiles) {
        throw errors.payloadTooLarge(`You can upload at most ${String(deps.maxFiles)} files at once.`);
      }
      const results: UploadItemResult[] = [];
      try {
        // Sequential on purpose: duplicate detection within one request must see earlier files.
        for (const file of files) {
          results.push(await processOne(p, projectId, file));
        }
      } finally {
        await Promise.all(files.map((f) => discard(f.path)));
      }
      return results;
    },

    async latestAiRuns(p, projectId) {
      assertCanRead(p);
      await assertProject(projectId);
      const rows = await db.aiProcessingLog.findMany({
        where: { projectId, purpose: 'extraction', documentId: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      });
      const latest = new Map<string, AiRun>();
      for (const r of rows) {
        if (!r.documentId || latest.has(r.documentId)) continue;
        latest.set(r.documentId, {
          documentId: r.documentId,
          status: r.status,
          note: r.note,
          requested: r.requestedCount,
          accepted: r.acceptedCount,
          rejected: r.rejectedCount,
          requestedFields: Array.isArray(r.requestedFields) ? (r.requestedFields as string[]) : null,
          createdAt: r.createdAt.toISOString(),
        });
      }
      return [...latest.values()];
    },

    async list(p, projectId) {
      assertCanRead(p);
      await assertProject(projectId);
      const rows = await db.document.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' } });
      const counts = await correctionCounts(projectId);
      return rows.map((r) => toDocumentDto(r, counts.get(r.id) ?? 0));
    },

    async get(p, projectId, documentId) {
      assertCanRead(p);
      const row = await loadDocument(projectId, documentId);
      return toDocumentDto(row, (await correctionCounts(projectId, documentId)).get(documentId) ?? 0);
    },

    async pages(p, projectId, documentId) {
      assertCanRead(p);
      const row = await loadDocument(projectId, documentId);
      return db.documentPage.findMany({
        where: { documentId: row.id },
        orderBy: { pageNumber: 'asc' },
        select: {
          pageNumber: true,
          text: true,
          width: true,
          height: true,
          parserName: true,
          ocrEngine: true,
          ocrApplied: true,
          ocrConfidence: true,
        },
      });
    },
    async openOriginal(p, projectId, documentId) {
      assertCanRead(p);
      const row = await loadDocument(projectId, documentId);
      const stream = await storage.get(row.storageKey);
      return { stream, filename: row.originalFilename, mimeType: row.mimeType, sizeBytes: row.sizeBytes };
    },

    async reprocess(p, projectId, documentId) {
      AccessPolicy.assertCanWrite(p);
      const row = await loadDocument(projectId, documentId);
      if (row.status === 'queued' || row.status === 'processing') {
        throw errors.conflict('This document is already queued or being processed.');
      }
      // Reprocessing replaces extracted fields. Refused while reviewer corrections exist, so they are never detached.
      const corrections = await db.fieldCorrection.count({ where: { extractedField: { documentId } } });
      if (corrections > 0) {
        throw errors.conflict('Reprocessing is not available for this file because reviewer corrections depend on its current values. Its findings and corrections are unchanged.');
      }
      const job = await db.processingJob.create({
        data: { documentId, idempotencyKey: `${documentId}:reprocess:${randomUUID()}`, status: 'queued' },
      });
      const updated = await db.document.update({ where: { id: documentId }, data: { status: 'queued' } });
      await queue.enqueue(job.id);
      await audit.record({ projectId, principal: p, action: 'document.reprocess_requested', entityType: 'document', entityId: documentId });
      return toDocumentDto(updated);
    },

    async remove(p, projectId, documentId) {
      AccessPolicy.assertCanWrite(p);
      const row = await loadDocument(projectId, documentId);
      await storage.delete(row.storageKey);
      await db.document.delete({ where: { id: row.id } });
      await audit.record({
        projectId,
        principal: p,
        action: 'document.deleted',
        entityType: 'document',
        entityId: row.id,
      });
    },
  };
}
