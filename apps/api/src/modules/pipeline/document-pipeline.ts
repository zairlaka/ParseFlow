import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { pipeline as streamPipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Db } from '../../db/client.js';
import type { Logger } from '../../common/logger.js';
import type { DocumentStorageProvider } from '../storage/storage.types.js';
import type { JobQueue } from '../jobs/job-queue.js';
import type { AuditService } from '../audit/audit.service.js';
import { ParseFailure, type ParseOutput } from '../parsing/parser.types.js';
import type { ParserRouter } from '../parsing/router.js';
import { categoryFor } from '../parsing/router.js';
import type { DocumentStatus } from '@parseflow/shared';
import type { Prisma } from '../../generated/prisma/client.js';

/** Converts a plain value into Prisma's JSON input type (values are JSON-serialisable by construction). */
function toJsonInput(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export const MAX_JOB_ATTEMPTS = 3;
const STALE_RUNNING_MS = 10 * 60 * 1000;

export interface PipelineDeps {
  db: Db;
  storage: DocumentStorageProvider;
  parser: ParserRouter;
  queue: JobQueue;
  audit: AuditService;
  logger: Logger;
  /** Called after pages are stored. Extraction and conflict detection attach here (later phases). */
  afterParse?: (documentId: string, projectId: string) => Promise<void>;
}

export interface DocumentPipeline {
  /** Processes one ProcessingJob. Safe to call more than once for the same job. */
  run(processingJobId: string): Promise<void>;
  /** Re-enqueues jobs left queued or stuck in running after a crash. */
  recoverPending(): Promise<number>;
}

const SAFE_PARSE_MESSAGE: Record<string, string> = {
  corrupt_document: 'The document could not be read. It may be damaged.',
  password_protected: 'The document is password protected.',
  ocr_unavailable: 'Scanned content needs OCR, which is not available on the server.',
  parser_error: 'The document could not be parsed. It will be retried.',
};

export function createDocumentPipeline(deps: PipelineDeps): DocumentPipeline {
  const { db, storage, parser, queue, logger } = deps;

  /** Copies the stored original to a temp file so parsers can read by path. Streams; no full buffering. */
  async function materialise(key: string, filename: string): Promise<string> {
    const tmpPath = join(tmpdir(), `pf-${randomUUID()}-${filename.replace(/[^A-Za-z0-9._-]/g, '_')}`);
    const source = await storage.get(key);
    await streamPipeline(source, createWriteStream(tmpPath, { mode: 0o600 }));
    return tmpPath;
  }

  async function storePages(documentId: string, output: ParseOutput): Promise<void> {
    await db.$transaction(async (tx) => {
      await tx.documentPage.deleteMany({ where: { documentId } });
      if (output.pages.length > 0) {
        await tx.documentPage.createMany({
          data: output.pages.map((p) => ({
            documentId,
            pageNumber: p.pageNumber,
            text: p.text,
            width: p.width,
            height: p.height,
            blocks: p.blocks.length > 0 ? toJsonInput(p.blocks) : undefined,
            parserName: p.parserName,
            ocrEngine: p.ocrEngine,
            ocrApplied: p.ocrApplied,
            needsOcr: p.needsOcr,
            ocrConfidence: p.ocrConfidence,
          })),
        });
      }
    });
  }

  function finalStatus(output: ParseOutput): { status: DocumentStatus; message: string | null } {
    const totalChars = output.pages.reduce((n, p) => n + p.text.length, 0);
    if (totalChars === 0) {
      return { status: 'needs_review', message: 'No text could be extracted. The document may be blank or unreadable; please review it manually.' };
    }
    const unreadable = output.pages.filter((p) => p.needsOcr && !p.ocrApplied).length;
    if (output.warnings.length > 0 || unreadable > 0) {
      return { status: 'completed_with_warnings', message: output.warnings.join(' ') || null };
    }
    return { status: 'completed', message: null };
  }

  async function failJob(jobId: string, documentId: string, code: string, message: string, retryable: boolean, attempts: number): Promise<void> {
    if (retryable && attempts < MAX_JOB_ATTEMPTS) {
      await db.processingJob.update({ where: { id: jobId }, data: { status: 'queued', lastError: code } });
      await db.document.update({ where: { id: documentId }, data: { status: 'queued' } });
      await queue.enqueue(jobId);
      return;
    }
    await db.processingJob.update({ where: { id: jobId }, data: { status: 'failed', lastError: code, finishedAt: new Date() } });
    await db.document.update({ where: { id: documentId }, data: { status: 'failed', errorMessage: message } });
  }

  return {
    async run(processingJobId) {
      // Claim the job atomically. A second worker (or a repeat call) finds nothing to claim.
      const claimed = await db.processingJob.updateMany({
        where: { id: processingJobId, status: { in: ['queued'] } },
        data: { status: 'running', startedAt: new Date(), attempts: { increment: 1 } },
      });
      if (claimed.count === 0) return;

      const job = await db.processingJob.findUniqueOrThrow({ where: { id: processingJobId }, include: { document: true } });
      const doc = job.document;
      await db.document.update({ where: { id: doc.id }, data: { status: 'processing', errorMessage: null } });

      let tmpPath: string | null = null;
      try {
        tmpPath = await materialise(doc.storageKey, doc.storedFilename);
        const output = await parser.parse({ path: tmpPath, category: categoryFor(doc.extension) });
        await storePages(doc.id, output);

        const ocrEngine = output.pages.find((p) => p.ocrEngine)?.ocrEngine ?? null;
        const { status, message } = finalStatus(output);
        await db.document.update({
          where: { id: doc.id },
          data: {
            status,
            pageCount: output.pageCount,
            parserName: output.parserName,
            ocrEngine,
            errorMessage: message,
          },
        });
        await db.processingJob.update({ where: { id: job.id }, data: { status: 'completed', finishedAt: new Date(), lastError: null } });
        if (deps.afterParse) await deps.afterParse(doc.id, doc.projectId);
      } catch (err) {
        if (err instanceof ParseFailure) {
          const retryable = err.code === 'parser_error';
          logger.warn('document_parse_failed', { documentId: doc.id, code: err.code });
          await failJob(job.id, doc.id, err.code, SAFE_PARSE_MESSAGE[err.code] ?? err.message, retryable, job.attempts + 1);
        } else {
          logger.error('document_pipeline_error', { documentId: doc.id, error: err });
          await failJob(job.id, doc.id, 'internal', 'An unexpected error occurred while processing this document.', true, job.attempts + 1);
        }
      } finally {
        if (tmpPath) await rm(tmpPath, { force: true });
      }
    },

    async recoverPending() {
      const staleBefore = new Date(Date.now() - STALE_RUNNING_MS);
      await db.processingJob.updateMany({
        where: { status: 'running', startedAt: { lt: staleBefore } },
        data: { status: 'queued' },
      });
      const pending = await db.processingJob.findMany({ where: { status: 'queued' }, select: { id: true } });
      for (const p of pending) await queue.enqueue(p.id);
      return pending.length;
    },
  };
}
