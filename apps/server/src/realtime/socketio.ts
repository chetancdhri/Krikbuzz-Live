/**
 * Socket.IO transport for the web app, with the Redis adapter so room
 * broadcasts (presence) reach sockets on every instance.
 *
 *   io(API_URL, { auth: { token }, query: { matchId, since } })
 *   socket.emit('subscribe', { matchId, since })   // switch match / resubscribe
 * Events: ball, score_update, commentary_update, prediction_update,
 * leaderboard_update, chat_message, wicket_alert, innings_end, match_status,
 * innings_summary, replay_complete, presence, reaction.
 *
 *   socket.emit('reaction', { emoji: 'fire' })     // fan reaction (fixed set, no text)
 */
import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server } from 'socket.io';
import { config, isAllowedOrigin } from '../config';
import { verifyToken } from '../lib/auth';
import { metrics } from '../lib/metrics';
import { prisma } from '../lib/prisma';
import { createRedis, redis } from '../lib/redis';

/** Fixed reaction set: no free text, so nothing to moderate. */
export const REACTIONS = ['fire', 'clap', 'six', 'wicket', 'wow', 'heart'] as const;
export type Reaction = (typeof REACTIONS)[number];
const REACTION_BURST = 5; // per socket, refilled at REACTION_RATE per second
const REACTION_RATE = 2;
export const reactionKey = (matchId: string) => `${config.REDIS_PREFIX}:reactions:${matchId}`;
import { hub, type Connection } from './hub';

export function attachSocketIo(server: HttpServer) {
  const io = new Server(server, {
    path: '/socket.io',
    cors: { origin: (origin, cb) => cb(null, isAllowedOrigin(origin)) },
    destroyUpgrade: false, // let /ws upgrades through to the native server
    maxHttpBufferSize: 8 * 1024,
  });
  const pub = createRedis();
  const sub = createRedis();
  io.adapter(createAdapter(pub, sub, { key: `${config.REDIS_PREFIX}:sio` }));

  io.on('connection', (socket) => {
    const token = (socket.handshake.auth as { token?: string })?.token;
    const user = token ? verifyToken(token) : null;
    let conn: Connection | null = null;
    metrics.ws.socketio++;

    const subscribe = async (matchIdRaw: unknown, sinceRaw: unknown) => {
      const matchId = typeof matchIdRaw === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(matchIdRaw) ? matchIdRaw : null;
      if (!matchId) return socket.emit('error_message', { error: 'invalid matchId' });
      if (!(await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } }))) {
        return socket.emit('error_message', { error: 'match not found' });
      }
      const sinceNum = sinceRaw == null || sinceRaw === '' ? null : Number(sinceRaw);
      const since = sinceNum != null && Number.isInteger(sinceNum) && sinceNum >= 0 ? sinceNum : null;
      if (conn) {
        hub.unregister(conn);
        socket.leave(`match:${conn.matchId}`);
      }
      socket.join(`match:${matchId}`);
      conn = hub.create({
        matchId,
        transport: 'socketio',
        wantsAll: true,
        userId: user?.id,
        send: (ev) => socket.emit(ev.type, ev),
        close: () => socket.disconnect(true),
        backlog: () => ((socket.conn as unknown as { writeBuffer?: unknown[] }).writeBuffer?.length ?? 0) * 700, // ~700 bytes per ball
      });
      await hub.register(conn, since);
    };

    // token bucket per socket: fans can tap quickly, but cannot flood the room
    let tokens = REACTION_BURST;
    let refilledAt = Date.now();
    socket.on('reaction', (p: { emoji?: unknown } = {}) => {
      if (!conn || !REACTIONS.includes(p?.emoji as Reaction)) return;
      const now = Date.now();
      tokens = Math.min(REACTION_BURST, tokens + ((now - refilledAt) / 1000) * REACTION_RATE);
      refilledAt = now;
      if (tokens < 1) return;
      tokens -= 1;
      const matchId = conn.matchId;
      const emoji = p.emoji as Reaction;
      metrics.reactions++;
      io.to(`match:${matchId}`).emit('reaction', { matchId, emoji, at: now });
      void redis.hincrby(reactionKey(matchId), emoji, 1).catch(() => {});
    });

    socket.on('subscribe', (p: { matchId?: unknown; since?: unknown } = {}) => void subscribe(p.matchId, p.since));
    const q = socket.handshake.query;
    if (q.matchId) void subscribe(q.matchId, q.since);

    socket.on('disconnect', () => {
      metrics.ws.socketio--;
      if (conn) hub.unregister(conn);
    });
  });

  return {
    io,
    /** Emit presence through the Redis adapter (reaches every instance). */
    broadcastPresence(totals: Record<string, number>) {
      for (const [matchId, count] of Object.entries(totals)) io.to(`match:${matchId}`).emit('presence', { matchId, online: count });
    },
    async close() {
      await new Promise<void>((r) => io.close(() => r()));
      await pub.quit().catch(() => {});
      await sub.quit().catch(() => {});
    },
  };
}
