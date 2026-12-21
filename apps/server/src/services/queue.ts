/**
 * Background jobs on BullMQ (Redis). Job ids are derived from the entity id,
 * so enqueueing twice is a no-op and retries never produce duplicates (the
 * Commentary row is also unique per ball).
 */
import { Queue, Worker, type Job } from 'bullmq';
import { config } from '../config';
import { createRedis } from '../lib/redis';
import { logger } from '../lib/logger';

let commentaryQueue: Queue | null = null;
let summaryQueue: Queue | null = null;
const workers: Worker[] = [];

function queues() {
  if (!commentaryQueue) {
    const connection = createRedis({ bullmq: true });
    const defaultJobOptions = { attempts: 3, backoff: { type: 'exponential', delay: 500 }, removeOnComplete: 1000, removeOnFail: 1000 };
    commentaryQueue = new Queue('commentary', { connection, defaultJobOptions, prefix: `${config.REDIS_PREFIX}:bull` });
    summaryQueue = new Queue('summary', { connection, defaultJobOptions, prefix: `${config.REDIS_PREFIX}:bull` });
  }
  return { commentaryQueue: commentaryQueue!, summaryQueue: summaryQueue! };
}

export async function enqueueCommentary(ballId: string) {
  await queues().commentaryQueue.add('ball', { ballId }, { jobId: `ball-${ballId}` });
}

export async function enqueueSummary(inningsId: string) {
  await queues().summaryQueue.add('innings', { inningsId }, { jobId: `innings-${inningsId}` });
}

export function startWorkers(handlers: {
  commentary: (job: Job<{ ballId: string }>) => Promise<void>;
  summary: (job: Job<{ inningsId: string }>) => Promise<void>;
}) {
  const mk = (name: string, fn: (job: Job) => Promise<void>, concurrency: number) => {
    const w = new Worker(name, fn, { connection: createRedis({ bullmq: true }), concurrency, prefix: `${config.REDIS_PREFIX}:bull` });
    w.on('failed', (job, err) => logger.warn({ job: job?.id, err: err.message }, `${name} job failed`));
    workers.push(w);
  };
  mk('commentary', handlers.commentary, 8);
  mk('summary', handlers.summary, 2);
  logger.info('background workers started');
}

export async function queueCounts() {
  const { commentaryQueue: c, summaryQueue: s } = queues();
  return { commentary: await c.getJobCounts(), summary: await s.getJobCounts() };
}

export async function stopQueues() {
  await Promise.all(workers.map((w) => w.close().catch(() => {})));
  workers.length = 0;
  await commentaryQueue?.close().catch(() => {});
  await summaryQueue?.close().catch(() => {});
  commentaryQueue = summaryQueue = null;
}
