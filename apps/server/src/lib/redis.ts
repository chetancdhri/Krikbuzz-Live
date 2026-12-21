import Redis from 'ioredis';
import { config } from '../config';
import { logger } from './logger';

/** General-purpose command connection. */
export const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 3, lazyConnect: false });
redis.on('error', (e) => logger.warn({ err: e.message }, 'redis error'));

/** Factory for connections that must be dedicated (pub/sub, BullMQ). */
export function createRedis(opts: { bullmq?: boolean } = {}): Redis {
  const r = new Redis(config.REDIS_URL, opts.bullmq ? { maxRetriesPerRequest: null } : { maxRetriesPerRequest: 3 });
  r.on('error', (e) => logger.warn({ err: e.message }, 'redis error'));
  return r;
}
