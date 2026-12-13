import express, { type Express } from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import type { AppConfig } from './config/env.js';
import type { Db } from './db/client.js';
import type { Logger } from './common/logger.js';
import { errorHandler, notFoundHandler } from './common/http.js';
import { principalMiddleware } from './modules/access/principal.middleware.js';
import { projectsRouter } from './modules/projects/projects.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { dataAdminRouter } from './modules/data-admin/data-admin.routes.js';
import type { DataAdminService } from './modules/data-admin/data-admin.service.js';
import { documentsRouter } from './modules/documents/documents.routes.js';
import { reviewRouter } from './modules/review/review.routes.js';
import type { ReviewService } from './modules/review/review.service.js';
import type { ExportService } from './modules/exports/export.service.js';
import type { ProjectsService } from './modules/projects/projects.service.js';
import type { SettingsService } from './modules/settings/settings.service.js';
import type { DocumentsService } from './modules/documents/documents.service.js';
import type { DocumentStorageProvider } from './modules/storage/storage.types.js';

/** Services the HTTP layer needs. Built in container.ts; tests can pass fakes. */
export interface AppServices {
  db: Db;
  projects: ProjectsService;
  settings: SettingsService;
  documents: DocumentsService;
  storage: DocumentStorageProvider;
  uploadTmpDir: string;
  review: ReviewService;
  exporter: ExportService;
  dataAdmin: DataAdminService;
}

export interface AppDeps {
  config: AppConfig;
  logger: Logger;
  services: AppServices;
}

export function createApp(deps: AppDeps): Express {
  const { config, logger, services } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(
    cors({
      origin: config.frontendUrl,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-User-Email'],
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    }),
  );
  app.use(express.json({ limit: '64kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use(principalMiddleware({ db: services.db }));

  // Sensitive endpoints get a stricter per-IP limit.
  const sensitiveLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.rateLimitPerMinute,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'rate_limited', message: 'Too many requests, please try again shortly' } },
  });

  // General limit for the whole API. Settings keeps its own, stricter limiter on top.
  app.use(
    '/api',
    rateLimit({ windowMs: 60_000, limit: config.rateLimitPerMinute, standardHeaders: 'draft-7', legacyHeaders: false }),
  );
  app.use('/api/projects', projectsRouter(services.projects));
  app.use('/api/projects/:projectId', reviewRouter({ review: services.review, exporter: services.exporter }));
  app.use(
    '/api/projects/:projectId/documents',
    documentsRouter(services.documents, {
      tmpDir: services.uploadTmpDir,
      maxBytes: config.uploads.maxBytes,
      maxFiles: config.uploads.maxFiles,
      storage: services.storage,
      frontendOrigin: new URL(config.frontendUrl).origin,
    }),
  );
  app.use('/api/settings', sensitiveLimiter, settingsRouter(services.settings));
  app.use('/api/data-admin', sensitiveLimiter, dataAdminRouter(services.dataAdmin));

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}
