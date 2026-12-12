import { createApp } from '../../src/app.js';
import { loadConfig, type AppConfig } from '../../src/config/env.js';
import { buildServices } from '../../src/container.js';
import { createDb, type Db } from '../../src/db/client.js';
import { silentLogger } from '../../src/common/logger.js';
import type { Express } from 'express';
import { RecordingQueue } from './recordingQueue.js';
import type { DocumentPipeline } from '../../src/modules/pipeline/document-pipeline.js';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://zairomer@localhost:5432/parseflow_test';

export const TEST_ADMIN_TOKEN = 'test-admin-token-not-a-secret';

/** Builds a configuration for tests. Never reads a real Gemini key or AWS credential. */
export function testConfig(overrides: Partial<Record<string, string>> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DATABASE_URL,
    ADMIN_API_TOKEN: TEST_ADMIN_TOKEN,
    LOCAL_STORAGE_PATH: './test/.tmp-uploads',
    LOG_LEVEL: 'silent',
    RATE_LIMIT_PER_MINUTE: '10000',
    ...overrides,
  });
}

export interface TestApp {
  app: Express;
  db: Db;
  config: AppConfig;
  queue: RecordingQueue;
  pipeline: DocumentPipeline;
  close(): Promise<void>;
}

export function createTestApp(overrides: Partial<Record<string, string>> = {}): TestApp {
  const config = testConfig(overrides);
  const db = createDb(config.databaseUrl);
  const queue = new RecordingQueue();
  const services = buildServices(config, { db, queue });
  const app = createApp({ config, logger: silentLogger, services });
  return { app, db, config, queue, pipeline: services.pipeline, close: () => db.$disconnect() };
}

/** Removes all rows in dependency-safe order. Only ever used against the test database. */
export async function resetDatabase(db: Db): Promise<void> {
  await db.$executeRawUnsafe(
    'TRUNCATE "AuditEvent","AiProcessingLog","ReviewNote","FieldCorrection","ExtractedField","ProcessingJob","DocumentPage","Document","Project","AppSetting","User" RESTART IDENTITY CASCADE',
  );
}
