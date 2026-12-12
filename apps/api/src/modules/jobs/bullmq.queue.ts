import { Queue, Worker, type ConnectionOptions, type Job } from 'bullmq';
import type { Logger } from '../../common/logger.js';
import type { JobHandler, JobQueue } from './job-queue.js';

export const PROCESSING_QUEUE = 'parseflow-processing';

/**
 * Every BullMQ key starts with this prefix (for example parseflow:parseflow-processing:wait). BullMQ's default
 * prefix is "bull", which other projects sharing the same Redis may also use. Changing this prefix would orphan
 * jobs already queued under the old one, so change it only while the queue is empty.
 */
export const REDIS_KEY_PREFIX = 'parseflow';

interface JobData {
  processingJobId: string;
}

/**
 * Parses a Redis URL into connection options. The password is never logged. BullMQ workers require
 * maxRetriesPerRequest to be null, so a dropped connection is retried rather than failing the worker.
 */
export function redisConnection(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const db = url.pathname.length > 1 ? Number(url.pathname.slice(1)) : undefined;
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    ...(db !== undefined && Number.isInteger(db) ? { db } : {}),
    maxRetriesPerRequest: null,
  };
}

/**
 * Producer side: the API process uses this to hand work to the worker. Retries are not handled here;
 * the pipeline re-enqueues a job itself, and its claim step makes a duplicate delivery harmless.
 */
export function createBullMqProducer(opts: { redisUrl: string; queueName?: string; logger: Logger }): JobQueue {
  const queue = new Queue<JobData>(opts.queueName ?? PROCESSING_QUEUE, {
    connection: redisConnection(opts.redisUrl),
    prefix: REDIS_KEY_PREFIX,
    defaultJobOptions: { removeOnComplete: 500, removeOnFail: 2000, attempts: 1 },
  });
  return {
    mode: 'bullmq',
    async enqueue(processingJobId) {
      await queue.add('process', { processingJobId });
    },
    async drain() {
      // Waits until nothing is waiting, active or delayed. Used by tests and by graceful shutdown.
      for (;;) {
        const counts = await queue.getJobCounts('waiting', 'active', 'delayed');
        if ((counts.waiting ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0) === 0) return;
        await new Promise((r) => setTimeout(r, 50));
      }
    },
    async close() {
      await queue.close();
    },
  };
}

/**
 * Worker side: consumes jobs and runs the pipeline handler. Run from src/worker.ts, not from the API process.
 * A handler error is logged with the job id only, and the processing job row carries the real status.
 */
export function startBullMqWorker(opts: {
  redisUrl: string;
  handler: JobHandler;
  logger: Logger;
  concurrency?: number;
  queueName?: string;
}): { close(): Promise<void> } {
  const worker = new Worker<JobData>(
    opts.queueName ?? PROCESSING_QUEUE,
    async (job: Job<JobData>) => {
      await opts.handler(job.data.processingJobId);
    },
    { connection: redisConnection(opts.redisUrl), prefix: REDIS_KEY_PREFIX, concurrency: opts.concurrency ?? 2 },
  );
  worker.on('failed', (job, err) => {
    opts.logger.error('job_failed', { bullJobId: job?.id, processingJobId: job?.data.processingJobId, message: err.message });
  });
  return {
    async close() {
      await worker.close();
    },
  };
}
