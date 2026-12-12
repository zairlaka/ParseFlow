import type { JobQueue } from '../../src/modules/jobs/job-queue.js';

/** Queue for tests: records enqueued job ids and never processes them, so tests drive the pipeline explicitly. */
export class RecordingQueue implements JobQueue {
  readonly mode = 'sequential' as const;
  readonly enqueued: string[] = [];
  enqueue(processingJobId: string): Promise<void> {
    this.enqueued.push(processingJobId);
    return Promise.resolve();
  }
  drain(): Promise<void> {
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}
