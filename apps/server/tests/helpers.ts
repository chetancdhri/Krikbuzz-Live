import request from 'supertest';
import WebSocket from 'ws';
import { prisma } from '../src/lib/prisma';
import { redis } from '../src/lib/redis';
import { startServer, type RunningServer } from '../src/server';
import { createMatch, recordNextBall } from '../src/services/simulator';
import { invalidateMatchCaches } from '../src/services/matchData';
import { ensureAdmin } from '../src/scripts/create-admin';
import { seedTeams } from '../prisma/seed';
import { setLlmProviderOverride } from '../src/ai/llm';

export let server: RunningServer;

export async function boot() {
  server = await startServer({ port: 0, simulator: false, workers: true });
  return server;
}

export async function shutdown() {
  await server?.close();
}

/** Fresh database: teams, admin, and a demo match with no balls. */
export async function resetData(opts: { overs?: number } = {}) {
  setLlmProviderOverride(undefined);
  await prisma.$executeRawUnsafe(
    'TRUNCATE "AdminAuditLog","ChatMessage","PredictionScore","Prediction","Partnership","Wicket","Commentary","Ball","Innings","Match","User" CASCADE',
  );
  const keys = (await redis.keys('krik-test:*')).filter((k) => !k.includes(':bull:'));
  if (keys.length) await redis.del(...keys);
  invalidateMatchCaches();
  await seedTeams();
  await ensureAdmin();
  await prisma.$transaction((tx) =>
    createMatch(tx, {
      id: 'demo',
      title: 'Mumbai Mavericks vs Chennai Cyclones',
      venue: 'Test Oval',
      oversPerInnings: opts.overs ?? 20,
      homeTeamId: 'mum',
      awayTeamId: 'che',
      battingFirstId: 'mum',
      tossWinnerId: 'mum',
      status: 'LIVE',
      simStatus: 'STOPPED',
      isDemo: true,
      rngSeed: 12345,
      startTime: new Date(),
    }),
  );
}

export async function bowl(n: number, matchId = 'demo') {
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = await recordNextBall(matchId, { force: true });
    if (!r) break;
    out.push(r);
  }
  return out;
}

let counter = 0;
export async function signup(name = 'Test Fan') {
  const email = `fan${Date.now()}${counter++}@example.com`;
  const res = await request(server.server).post('/api/auth/signup').send({ email, password: 'SecurePassword123', name });
  if (res.status !== 201) throw new Error(`signup failed ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token as string, user: res.body.user as { id: string; name: string; role: string }, email };
}

export async function adminToken() {
  const res = await request(server.server).post('/api/auth/login').send({ email: 'admin@test.local', password: 'AdminPass123!' });
  return res.body.token as string;
}

export interface WsClient {
  ws: WebSocket;
  messages: any[];
  balls: () => any[];
  seqs: () => number[];
  waitFor: (pred: (msgs: any[]) => boolean, timeoutMs?: number) => Promise<void>;
  close: () => void;
}

export function connectWs(query: string): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws?${query}`);
    const messages: any[] = [];
    ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
    const client: WsClient = {
      ws,
      messages,
      balls: () => messages.filter((m) => m.type === 'ball'),
      seqs: () => messages.filter((m) => m.type === 'ball').map((m) => m.seq),
      waitFor: (pred, timeoutMs = 10000) =>
        new Promise((res, rej) => {
          const start = Date.now();
          const t = setInterval(() => {
            if (pred(messages)) {
              clearInterval(t);
              res();
            } else if (Date.now() - start > timeoutMs) {
              clearInterval(t);
              rej(new Error(`timeout; got ${messages.length} messages: ${JSON.stringify(messages.map((m) => `${m.type}:${m.seq}`))}`));
            }
          }, 10);
        }),
      close: () => ws.close(),
    };
    ws.once('open', () => resolve(client));
    ws.once('error', reject);
  });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitUntil(fn: () => Promise<boolean> | boolean, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await sleep(25);
  }
  throw new Error('waitUntil timeout');
}

export function api() {
  return request(server.server);
}
