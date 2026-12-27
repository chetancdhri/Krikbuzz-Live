/**
 * ConnectionHub — per-connection, gap-free, duplicate-free, ordered delivery.
 *
 * Race-free replay ("high-water mark + buffer"):
 *   1. The connection is registered with the hub FIRST, so every live event
 *      published from now on is captured.
 *   2. The replay is the first task on the connection's serial task queue.
 *      Live events that arrive during replay are queued behind it (this queue
 *      IS the buffer) and cannot overtake the replay.
 *   3. Replay captures the high-water mark (Match.lastSeq, committed in the
 *      same transaction as each ball) and streams persisted balls in
 *      (since, hwm] ascending.
 *   4. Each buffered/live event is then processed against `lastSent`:
 *        seq <= lastSent      -> duplicate, dropped
 *        seq == lastSent + 1  -> sent
 *        seq >  lastSent + 1  -> the gap is filled from PostgreSQL first
 *      so a sequence number is never silently skipped.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { metrics } from '../lib/metrics';
import { buildScoreboard, loadMatchState, replayedBallEvent, replayPage, replayStart } from '../services/matchData';
import type { BusMessage, OutEvent } from './types';

export interface Connection {
  id: string;
  matchId: string;
  transport: 'native' | 'socketio';
  /** receive non-ball events (score_update, chat_message, …) */
  wantsAll: boolean;
  userId?: string;
  lastSent: number;
  closed: boolean;
  pending: number;
  queue: Promise<void>;
  send(event: OutEvent): void;
  /** bytes (approximate) accepted by send() but not yet written to the network */
  backlog?(): number;
  close(code?: number, reason?: string): void;
}

const MAX_PENDING = 2000;
const PAGE = 500;
const MAX_BACKLOG = 1024 * 1024;
const DRAIN_TIMEOUT_MS = 30_000;

export class ConnectionHub {
  private byMatch = new Map<string, Set<Connection>>();

  create(
    partial: Pick<Connection, 'matchId' | 'transport' | 'wantsAll' | 'userId' | 'send' | 'close' | 'backlog'>,
  ): Connection {
    return { id: randomUUID(), lastSent: 0, closed: false, pending: 0, queue: Promise.resolve(), ...partial };
  }

  count(matchId?: string): number {
    if (matchId) return this.byMatch.get(matchId)?.size ?? 0;
    let n = 0;
    for (const s of this.byMatch.values()) n += s.size;
    return n;
  }

  countsByMatch(): Record<string, number> {
    return Object.fromEntries([...this.byMatch.entries()].map(([k, v]) => [k, v.size]));
  }

  /** Register then replay everything after `since` (null = live only). */
  register(conn: Connection, since: number | null): Promise<void> {
    let set = this.byMatch.get(conn.matchId);
    if (!set) this.byMatch.set(conn.matchId, (set = new Set()));
    set.add(conn);
    metrics.ws.connections = this.count();
    return this.enqueue(conn, () => this.replay(conn, since));
  }

  unregister(conn: Connection) {
    conn.closed = true;
    const set = this.byMatch.get(conn.matchId);
    if (set) {
      set.delete(conn);
      if (set.size === 0) this.byMatch.delete(conn.matchId);
    }
    metrics.ws.connections = this.count();
  }

  dispatch(msg: BusMessage) {
    const set = this.byMatch.get(msg.matchId);
    if (!set) return;
    for (const conn of set) {
      if (msg.kind === 'delivery') {
        void this.enqueue(conn, () => this.deliver(conn, msg));
      } else if (conn.wantsAll || msg.event.type === 'match_status') {
        void this.enqueue(conn, async () => this.safeSend(conn, msg.event));
      }
    }
  }

  private enqueue(conn: Connection, task: () => Promise<void>): Promise<void> {
    if (conn.closed) return Promise.resolve();
    if (++conn.pending > MAX_PENDING) {
      logger.warn({ conn: conn.id }, 'slow consumer, closing');
      conn.close(1013, 'slow consumer');
      this.unregister(conn);
      return Promise.resolve();
    }
    conn.queue = conn.queue
      .then(async () => {
        if (!conn.closed) await task();
      })
      .catch((err) => logger.error({ err, conn: conn.id }, 'connection task failed'))
      .finally(() => {
        conn.pending--;
      });
    return conn.queue;
  }

  private safeSend(conn: Connection, ev: OutEvent) {
    if (conn.closed) return;
    try {
      conn.send(ev);
      metrics.ws.messagesSent++;
    } catch (err) {
      logger.debug({ err }, 'send failed');
    }
  }

  private async sendRange(conn: Connection, fromExclusive: number, toInclusive: number, counter: 'replayedBalls' | 'gapFills') {
    let cursor = await replayStart(conn.matchId, fromExclusive);
    while (!conn.closed && cursor < toInclusive) {
      if (!(await this.drained(conn))) return;
      const rows = await replayPage(conn.matchId, cursor, toInclusive, PAGE);
      if (rows.length === 0) break;
      for (const r of rows) {
        if (r.seq <= conn.lastSent) continue;
        this.safeSend(conn, replayedBallEvent(r, conn.matchId));
        conn.lastSent = r.seq;
        metrics.ws[counter]++;
      }
      cursor = rows[rows.length - 1].seq;
    }
    // nothing (more) is stored for this range: advance past it
    if (conn.lastSent < toInclusive) conn.lastSent = toInclusive;
  }

  /** A long replay waits for the client to read, so it never piles up in memory. */
  private async drained(conn: Connection): Promise<boolean> {
    const deadline = Date.now() + DRAIN_TIMEOUT_MS;
    while (!conn.closed && (conn.backlog?.() ?? 0) > MAX_BACKLOG) {
      if (Date.now() > deadline) {
        logger.warn({ conn: conn.id }, 'client too slow to read its replay, closing');
        conn.close(1013, 'slow consumer');
        this.unregister(conn);
        return false;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    return !conn.closed;
  }

  private async replay(conn: Connection, since: number | null) {
    const m = await prisma.match.findUnique({ where: { id: conn.matchId }, select: { lastSeq: true } });
    const hwm = m?.lastSeq ?? 0;
    if (since == null || since >= hwm) {
      conn.lastSent = since == null ? hwm : Math.min(since, hwm);
    } else {
      conn.lastSent = Math.max(0, since);
      await this.sendRange(conn, conn.lastSent, hwm, 'replayedBalls');
    }
    if (conn.wantsAll) {
      this.safeSend(conn, { type: 'replay_complete', matchId: conn.matchId, since, lastSeq: conn.lastSent });
      try {
        const { match, config, state } = await loadMatchState(conn.matchId);
        this.safeSend(conn, { type: 'score_update', seq: state.lastSeq, matchId: conn.matchId, scoreboard: buildScoreboard(match, config, state) });
      } catch (err) {
        logger.warn({ err }, 'snapshot failed');
      }
    }
  }

  private async deliver(conn: Connection, msg: Extract<BusMessage, { kind: 'delivery' }>) {
    if (msg.seq <= conn.lastSent) {
      metrics.ws.duplicatesDropped++;
      return;
    }
    if (msg.seq > conn.lastSent + 1) {
      await this.sendRange(conn, conn.lastSent, msg.seq - 1, 'gapFills');
    }
    for (const ev of msg.events) {
      if (ev.type !== 'ball' && !conn.wantsAll) continue;
      this.safeSend(conn, ev);
      if (ev.type === 'ball' && typeof ev.timestamp === 'string') {
        metrics.ws.broadcastLatency.observe(Date.now() - Date.parse(ev.timestamp));
      }
    }
    conn.lastSent = msg.seq;
  }
}

export const hub = new ConnectionHub();
