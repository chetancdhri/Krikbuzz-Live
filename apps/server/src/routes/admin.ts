/** Admin-only API. Every route is behind requireAuth + requireRole('admin'). */
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { metrics } from '../lib/metrics';
import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { asyncHandler, parse, requireAuth, requireRole } from '../middleware';
import { hub } from '../realtime/hub';
import { ballEvent } from '../services/matchData';
import { queueCounts } from '../services/queue';
import { presenceTotals } from '../services/simulator';

const router = Router();
router.use(requireAuth, requireRole('admin'));

const page = z.object({
  matchId: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

router.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const t0 = Date.now();
    let db = 'ok';
    let dbMs = 0;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbMs = Date.now() - t0;
    } catch {
      db = 'down';
    }
    const t1 = Date.now();
    let cache = 'ok';
    let redisMs = 0;
    try {
      await redis.ping();
      redisMs = Date.now() - t1;
    } catch {
      cache = 'down';
    }
    const [matches, users, chatBlocked, fallbackCount, queues, leader] = await Promise.all([
      prisma.match.findMany({ select: { id: true, title: true, status: true, simStatus: true, lastSeq: true, edition: true, isDemo: true }, orderBy: { startTime: 'desc' } }),
      prisma.user.count(),
      prisma.chatMessage.count({ where: { status: 'BLOCKED' } }),
      prisma.commentary.count({ where: { source: 'FALLBACK' } }),
      queueCounts().catch(() => null),
      redis.get(`${config.REDIS_PREFIX}:sim:leader`),
    ]);
    res.json({
      health: { api: 'ok', database: db, databaseLatencyMs: dbMs, redis: cache, redisLatencyMs: redisMs },
      simulatorLeader: leader,
      connectedFans: { total: Object.values(await presenceTotals()).reduce((s, n) => s + n, 0), byMatch: await presenceTotals(), thisInstance: hub.count() },
      matches,
      users,
      chatBlocked,
      commentaryFallbacks: fallbackCount,
      queues,
      metrics: metrics.snapshot(),
    });
  }),
);

router.get('/metrics', (_req, res) => res.json(metrics.snapshot()));

router.get(
  '/balls',
  asyncHandler(async (req, res) => {
    const q = parse(page, req.query);
    const rows = await prisma.ball.findMany({
      where: { matchId: q.matchId ?? 'demo' },
      orderBy: { seq: 'desc' },
      take: q.limit,
      include: { commentary: { select: { text: true, source: true } } },
    });
    res.json({ balls: rows.map(ballEvent) });
  }),
);

router.get(
  '/predictions',
  asyncHandler(async (req, res) => {
    const q = parse(page, req.query);
    const rows = await prisma.prediction.findMany({
      where: { matchId: q.matchId ?? 'demo' },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      include: { user: { select: { name: true, email: true } }, score: true },
    });
    res.json({
      predictions: rows.map((p) => ({
        id: p.id,
        user: p.user.name,
        email: p.user.email,
        innings: p.innings,
        over: p.over,
        bucket: p.bucket,
        createdAt: p.createdAt,
        points: p.score?.points ?? null,
        actualRuns: p.score?.actualRuns ?? null,
      })),
    });
  }),
);

router.get(
  '/moderation',
  asyncHandler(async (req, res) => {
    const q = parse(page, req.query);
    const rows = await prisma.chatMessage.findMany({
      where: { status: 'BLOCKED', ...(q.matchId ? { matchId: q.matchId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      include: { user: { select: { name: true, email: true } } },
    });
    res.json({
      events: rows.map((m) => ({ id: m.id, matchId: m.matchId, user: m.user.name, email: m.user.email, text: m.text, reason: m.moderationReason, source: m.moderationSource, createdAt: m.createdAt })),
    });
  }),
);

router.get(
  '/commentary-failures',
  asyncHandler(async (req, res) => {
    const q = parse(page, req.query);
    const rows = await prisma.commentary.findMany({
      where: { source: 'FALLBACK', ...(q.matchId ? { matchId: q.matchId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
    });
    const bySource = await prisma.commentary.groupBy({ by: ['source'], _count: { _all: true } });
    res.json({ failures: rows, bySource: Object.fromEntries(bySource.map((s) => [s.source, s._count._all])) });
  }),
);

router.get(
  '/audit',
  asyncHandler(async (req, res) => {
    const q = parse(page, req.query);
    const rows = await prisma.adminAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: q.limit, include: { user: { select: { name: true } } } });
    res.json({ logs: rows.map((r) => ({ ...r, user: r.user?.name ?? null })) });
  }),
);

export default router;
