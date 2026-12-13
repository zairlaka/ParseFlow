import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from './config/env.js';
import { createDb, type Db } from './db/client.js';
import { createAuditService } from './modules/audit/audit.service.js';
import { createProjectsService } from './modules/projects/projects.service.js';
import { createSettingsService } from './modules/settings/settings.service.js';
import { createDataAdminService } from './modules/data-admin/data-admin.service.js';
import { createDocumentsService } from './modules/documents/documents.service.js';
import { createLocalStorageProvider } from './modules/storage/local.storage.js';
import { createS3StorageProvider } from './modules/storage/s3.storage.js';
import type { DocumentStorageProvider } from './modules/storage/storage.types.js';
import { SequentialJobQueue, type JobQueue } from './modules/jobs/job-queue.js';
import { createBullMqProducer } from './modules/jobs/bullmq.queue.js';
import { createLiteParseProvider } from './modules/parsing/liteparse.provider.js';
import { createPdfJsTextProvider } from './modules/parsing/pdfjs.provider.js';
import { createDocxProvider } from './modules/parsing/docx.provider.js';
import { createParserRouter, type ParserRouter } from './modules/parsing/router.js';
import { createDocumentPipeline, type DocumentPipeline } from './modules/pipeline/document-pipeline.js';
import { silentLogger, type Logger } from './common/logger.js';
import type { AppServices } from './app.js';
import { createConflictsService, type ConflictsService } from './modules/conflicts/conflicts.service.js';
import { createExtractionService, type ExtractionService } from './modules/extraction/extraction.service.js';
import { createAiEnrichmentService, type AiEnrichmentService } from './modules/ai/ai.service.js';
import { createReviewService, type ReviewService } from './modules/review/review.service.js';
import { createExportService, type ExportService } from './modules/exports/export.service.js';
import { createGeminiProvider } from './modules/ai/gemini.provider.js';
import type { AiProvider } from './modules/ai/ai.types.js';
import { GoogleGenAI } from '@google/genai';

export function createStorageProvider(config: AppConfig): DocumentStorageProvider {
  if (config.storage.provider === 's3') {
    if (!config.storage.s3) throw new Error('S3 storage selected without region/bucket configuration');
    return createS3StorageProvider({
      region: config.storage.s3.region,
      bucket: config.storage.s3.bucket,
      ...(config.storage.s3.accessKeyId && config.storage.s3.secretAccessKey
        ? { credentials: { accessKeyId: config.storage.s3.accessKeyId, secretAccessKey: config.storage.s3.secretAccessKey } }
        : {}),
    });
  }
  return createLocalStorageProvider(config.storage.localPath);
}

/** Temporary directory for multipart uploads. Kept outside the storage root so partial files never look like originals. */
export function ensureUploadTmpDir(): string {
  const dir = join(tmpdir(), 'parseflow-upload-tmp');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** Parser order per category. LiteParse first; PDF.js text extraction is the fallback for PDFs. */
export function createParsers(config: AppConfig, logger: Logger): ParserRouter {
  const ocrEnabled = config.ocr.enabled && config.ocr.provider !== 'none';
  const liteparse = createLiteParseProvider({
    ocrEnabled,
    preferredBackend: config.ocr.model === 'tesseract' ? 'tesseract' : 'ocria-nano',
    logger,
  });
  const candidates = config.ocr.provider === 'liteparse' ? [liteparse, createPdfJsTextProvider(), createDocxProvider()] : [createPdfJsTextProvider(), createDocxProvider()];
  return createParserRouter(candidates);
}

export interface ContainerOverrides {
  db?: Db;
  storage?: DocumentStorageProvider;
  queue?: JobQueue;
  logger?: Logger;
}

/**
 * Composition root: the only place that knows concrete adapters. Services receive
 * their dependencies, so tests can substitute fakes for storage, queue and AI.
 */
/**
 * The Gemini provider exists only when a key is configured. Without a key there is no client, no network
 * path, and the AI step is skipped.
 */
export function createAiProvider(config: AppConfig): AiProvider | null {
  if (!config.ai.apiKey) return null;
  return createGeminiProvider({
    client: new GoogleGenAI({ apiKey: config.ai.apiKey }),
    model: config.ai.model,
    timeoutMs: config.ai.timeoutMs,
  });
}

export function buildServices(
  config: AppConfig,
  overrides: ContainerOverrides = {},
): AppServices & {
  queue: JobQueue;
  pipeline: DocumentPipeline;
  extraction: ExtractionService;
  conflicts: ConflictsService;
  ai: AiEnrichmentService;
  review: ReviewService;
  exporter: ExportService;
} {
  const db = overrides.db ?? createDb(config.databaseUrl);
  const storage = overrides.storage ?? createStorageProvider(config);
  const audit = createAuditService(db);
  const logger = overrides.logger ?? silentLogger;
  // The queue and pipeline reference each other (retries re-enqueue), so the handler is bound lazily.
  const pipelineRef: { current?: DocumentPipeline } = {};
  // With REDIS_URL, the API only produces jobs and the worker process consumes them (src/worker.ts).
  // Without it, jobs run in this process, one at a time, which is the development default.
  const queue =
    overrides.queue ??
    (config.redisUrl
      ? createBullMqProducer({ redisUrl: config.redisUrl, logger })
      : new SequentialJobQueue({
      logger,
      handler: async (processingJobId) => {
        if (!pipelineRef.current) throw new Error('Pipeline is not initialised');
        await pipelineRef.current.run(processingJobId);
      },
    }));
  const conflicts = createConflictsService({ db, audit, logger });
  const extraction = createExtractionService({ db, logger, conflicts });
  const settings = createSettingsService({ db, config, audit });
  const ai = createAiEnrichmentService({ db, provider: createAiProvider(config), settings, conflicts, logger });
  const review = createReviewService({ db, audit });
  const exporter = createExportService({ db, audit, review });
  const pipeline = createDocumentPipeline({
    db,
    storage,
    parser: createParsers(config, logger),
    queue,
    audit,
    logger,
    // Runs after parsing has committed pages. Each step is logged on failure and never fails the parse:
    // the parsed text is kept, and the AI step only ever adds values that are still labelled for review.
    afterParse: async (documentId) => {
      try {
        await extraction.extractDocument(documentId);
      } catch (error) {
        logger.error('extraction_failed', { documentId, message: error instanceof Error ? error.message : 'unknown' });
      }
      try {
        await ai.enrichDocument(documentId);
      } catch (error) {
        logger.error('ai_enrichment_failed', { documentId, message: error instanceof Error ? error.message : 'unknown' });
      }
    },
  });
  pipelineRef.current = pipeline;
  const uploadTmpDir = ensureUploadTmpDir();

  const projectsService = createProjectsService({ db, audit });
  const documentsService = createDocumentsService({
    db,
    storage,
    queue,
    audit,
    logger,
    maxBytes: config.uploads.maxBytes,
    maxFiles: config.uploads.maxFiles,
  });
  return {
    db,
    storage,
    queue,
    pipeline,
    uploadTmpDir,
    projects: projectsService,
    settings,
    dataAdmin: createDataAdminService({
      db,
      storage,
      projects: projectsService,
      documents: documentsService,
      maxFiles: config.uploads.maxFiles,
      enabled: config.dataAdmin.enabled,
      samplesPath: config.dataAdmin.samplesPath,
      logger,
    }),
    extraction,
    conflicts,
    ai,
    review,
    exporter,
    documents: documentsService,
  };
}
