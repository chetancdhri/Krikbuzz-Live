/** Standalone AI worker process (scale independently of the API). */
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { bus } from './realtime/bus';
import { processCommentary, processSummary } from './services/jobs';
import { startWorkers, stopQueues } from './services/queue';

startWorkers({
  commentary: (job) => processCommentary(job.data.ballId),
  summary: (job) => processSummary(job.data.inningsId),
});
logger.info('AI worker running');

const stop = async () => {
  await stopQueues();
  await bus.stop();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
