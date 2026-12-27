/**
 * Native WebSocket endpoint:  ws://host/ws?matchId=demo&since=100
 *
 * Protocol (JSON text frames, server → client):
 *   {"type":"ball","seq":101,"matchId":"demo","innings":1,"over":19,"ball":3,"runs":4,...}
 * By default only `ball` messages are sent, so a client can treat every
 * frame as a ball. Add `events=all` to also receive score_update,
 * commentary_update, chat_message, wicket_alert, innings_end, match_status,
 * prediction_update, leaderboard_update and replay_complete.
 * Optional `token=<JWT>` authenticates the connection.
 * Client → server: {"type":"ping"} → {"type":"pong"} (only with events=all).
 */
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from '../lib/auth';
import { logger } from '../lib/logger';
import { metrics } from '../lib/metrics';
import { prisma } from '../lib/prisma';
import { hub } from './hub';

export function attachNativeWs(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws' && url.pathname !== '/ws/') return; // socket.io handles its own path
    wss.handleUpgrade(req, socket, head, (ws) => void onConnection(ws, url));
  });

  async function onConnection(ws: WebSocket, url: URL) {
    const matchId = url.searchParams.get('matchId') ?? 'demo';
    const sinceRaw = url.searchParams.get('since');
    const since = sinceRaw != null && /^\d+$/.test(sinceRaw) ? Number(sinceRaw) : null;
    const wantsAll = url.searchParams.get('events') === 'all';
    const token = url.searchParams.get('token');
    const user = token ? verifyToken(token) : null;
    if (token && !user) {
      ws.close(4401, 'invalid token');
      return;
    }
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(matchId) || !(await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } }))) {
      ws.close(4404, 'match not found');
      return;
    }
    const conn = hub.create({
      matchId,
      transport: 'native',
      wantsAll,
      userId: user?.id,
      send: (ev) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(ev));
      },
      close: (code, reason) => ws.close(code, reason),
      backlog: () => ws.bufferedAmount,
    });
    metrics.ws.native++;
    let alive = true;
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 25000);
    ws.on('pong', () => (alive = true));
    ws.on('message', (raw) => {
      if (!wantsAll) return;
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'ping') ws.send(JSON.stringify({ type: 'pong', t: Date.now() }));
      } catch {
        /* ignore */
      }
    });
    ws.on('close', () => {
      clearInterval(ping);
      metrics.ws.native--;
      hub.unregister(conn);
    });
    ws.on('error', (err) => logger.debug({ err }, 'ws error'));
    await hub.register(conn, since);
  }

  return wss;
}
