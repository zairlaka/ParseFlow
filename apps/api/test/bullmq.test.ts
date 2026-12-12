import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { silentLogger } from '../src/common/logger.js';
import { createBullMqProducer, redisConnection, startBullMqWorker } from '../src/modules/jobs/bullmq.queue.js';

/**
 * Real Redis round trip. Runs only when TEST_REDIS_URL is set (for example redis://localhost:6379).
 * Each run uses its own queue name so it cannot see jobs from other runs.
 */
const REDIS_URL = process.env.TEST_REDIS_URL;

describe('redisConnection', () => {
  it('parses host, port, credentials and database, and requires maxRetriesPerRequest null for workers', () => {
    const c = redisConnection('redis://user:p%40ss@cache.internal:6380/2');
    expect(c).toMatchObject({ host: 'cache.internal', port: 6380, username: 'user', password: 'p@ss', db: 2, maxRetriesPerRequest: null });
  });

  it('defaults the port and enables TLS for rediss URLs', () => {
    expect(redisConnection('redis://localhost')).toMatchObject({ host: 'localhost', port: 6379 });
    expect(redisConnection('rediss://secure.example:6380')).toMatchObject({ tls: {} });
  });
});

describe.skipIf(!REDIS_URL)('BullMQ queue (real Redis)', () => {
  it('delivers an enqueued processing job id to the worker exactly as enqueued', async () => {
    const queueName = `test-${randomUUID()}`;
    const producer = createBullMqProducer({ redisUrl: REDIS_URL ?? '', queueName, logger: silentLogger });
    const received: string[] = [];
    const worker = startBullMqWorker({
      redisUrl: REDIS_URL ?? '',
      queueName,
      logger: silentLogger,
      handler: (id) => {
        received.push(id);
        return Promise.resolve();
      },
    });
    try {
      const id = randomUUID();
      await producer.enqueue(id);
      await producer.drain();
      const deadline = Date.now() + 10_000;
      while (received.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      expect(received).toEqual([id]);
    } finally {
      await worker.close();
      await producer.close();
    }
  });
});
