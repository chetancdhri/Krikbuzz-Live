/**
 * Cross-instance event bus on Redis Pub/Sub. Every instance subscribes; each
 * message is dispatched to that instance's local connections by the hub.
 * Publishers always publish AFTER the database transaction commits, so any
 * subscriber can fill gaps from PostgreSQL.
 */
import type Redis from 'ioredis';
import { config } from '../config';
import { createRedis } from '../lib/redis';
import { logger } from '../lib/logger';
import { hub } from './hub';
import type { BusMessage, OutEvent } from './types';

const CHANNEL = `${config.REDIS_PREFIX}:events`;

class EventBus {
  private pub: Redis | null = null;
  private sub: Redis | null = null;

  async start() {
    if (this.sub) return;
    this.pub = createRedis();
    this.sub = createRedis();
    await this.sub.subscribe(CHANNEL);
    this.sub.on('message', (_ch, raw) => {
      try {
        hub.dispatch(JSON.parse(raw) as BusMessage);
      } catch (err) {
        logger.error({ err }, 'bad bus message');
      }
    });
  }

  async publish(msg: BusMessage) {
    if (!this.pub) this.pub = createRedis();
    await this.pub.publish(CHANNEL, JSON.stringify(msg));
  }

  delivery(matchId: string, seq: number, events: OutEvent[]) {
    return this.publish({ kind: 'delivery', matchId, seq, events });
  }

  broadcast(matchId: string, event: OutEvent) {
    return this.publish({ kind: 'broadcast', matchId, event });
  }

  async stop() {
    await this.sub?.quit().catch(() => {});
    await this.pub?.quit().catch(() => {});
    this.sub = this.pub = null;
  }
}

export const bus = new EventBus();
