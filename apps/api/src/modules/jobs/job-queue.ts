import type { Logger } from '../../common/logger.js';

/**
 * Background job port. Two adapters exist:
 *  - SequentialJobQueue: in-process, one job at a time, no Redis. Default for local development.
 *  - BullMqJobQueue: production adapter backed by Redis (see bullmq.queue.ts).
 * Jobs are identified by ProcessingJob.id in the database; the queue carries only the id.
 */
export type JobHandler = (processingJobId: string) => Promise<void>;

export interface JobQueue {
  readonly mode: 'sequential' | 'bullmq';
  enqueue(processingJobId: string): Promise<void>;
  /** Waits for in-flight work to finish (used by tests and graceful shutdown). */
  drain(): Promise<void>;
  close(): Promise<void>;
}

export interface SequentialQueueOptions {
  handler: JobHandler;
  logger: Logger;
}

/**
 * Runs jobs one at a time in arrival order. Failures are logged and the job row is
 * the source of truth for status, so a crash mid-run is recovered by re-enqueuing
 * jobs left in `queued` or `running` (see recoverPending in the pipeline module).
 */
export class SequentialJobQueue implements JobQueue {
  readonly mode = 'sequential' as const;
  private readonly pending: string[] = [];
  private running = false;

  constructor(private readonly opts: SequentialQueueOptions) {}

  enqueue(processingJobId: string): Promise<void> {
    if (this.pending.includes(processingJobId)) return Promise.resolve();
    this.pending.push(processingJobId);
    this.kick();
    return Promise.resolve();
  }

  drain(): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (!this.running && this.pending.length === 0) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
  }

  close(): Promise<void> {
    this.pending.length = 0;
    return this.drain();
  }

  private kick(): void {
    if (this.running) return;
    this.running = true;
    setImmediate(() => {
      void this.loop();
    });
  }

  private async loop(): Promise<void> {
    while (this.pending.length > 0) {
      const id = this.pending.shift();
      if (!id) continue;
      try {
        await this.opts.handler(id);
      } catch (err) {
        this.opts.logger.error('job_failed', { processingJobId: id, error: err });
      }
    }
    this.running = false;
  }
}
