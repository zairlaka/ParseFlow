import './load-env.js';
import { loadConfig, ConfigError } from './config/env.js';
import { createLogger } from './common/logger.js';
import { buildServices } from './container.js';
import { startBullMqWorker } from './modules/jobs/bullmq.queue.js';

/**
 * Worker process: consumes parsing and extraction jobs from Redis. Start with `npm run worker`.
 * Requires REDIS_URL. Without Redis, jobs run inside the API process instead.
 */
async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
  if (!config.redisUrl) {
    process.stderr.write('REDIS_URL is not set. The worker needs Redis. Without it, jobs run in the API process.\n');
    process.exit(1);
  }

  const logger = createLogger(config.logLevel);
  const services = buildServices(config, { logger });
  // Pick up anything left queued by a previous crash before taking new work.
  await services.pipeline.recoverPending();

  const worker = startBullMqWorker({
    redisUrl: config.redisUrl,
    logger,
    concurrency: 2,
    handler: async (processingJobId) => {
      await services.pipeline.run(processingJobId);
    },
  });
  logger.info('worker_started', { queue: 'parseflow-processing' });

  const shutdown = async (signal: string) => {
    logger.info('worker_stopping', { signal });
    await worker.close();
    await services.queue.close();
    await services.db.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  process.stderr.write(`Worker failed to start: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exit(1);
});
