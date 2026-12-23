/**
 * Predictions: runs in an over, bucketed 0-5 / 6-10 / 11+.
 *
 * Locking: a prediction for (innings, over) is accepted only while that over
 * has not started. The check runs inside a transaction holding the Match row
 * lock — the same lock the simulator takes to insert a ball — so a prediction
 * can never slip in after the first delivery of its over.
 *
 * Scoring: INSERT … SELECT … ON CONFLICT (predictionId) DO NOTHING, so each
 * prediction is scored exactly once however many times scoring runs.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BALLS_PER_OVER, BUCKETS } from '../cricket/engine';
import { AppError, conflict, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { bus } from '../realtime/bus';
import { loadMatchState } from './matchData';

export const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0).max(49),
  bucket: z.enum(['0-5', '6-10', '11+'], { errorMap: () => ({ message: 'bucket must be one of "0-5", "6-10", "11+"' }) }),
});

/** Which overs are open for prediction right now. */
export function openWindow(state: Awaited<ReturnType<typeof loadMatchState>>['state']) {
  if (state.completed) return null;
  const inn = state.innings[state.currentInnings - 1];
  const currentOver = Math.floor(inn.legalBalls / BALLS_PER_OVER);
  const started = inn.deliveriesInCurrentOver > 0;
  // the current over is open only until its first delivery; the next over is open while the current one is bowled
  const firstOpen = started ? currentOver + 1 : currentOver;
  const lastOver = state.oversPerInnings - 1;
  if (firstOpen > lastOver) return { innings: inn.number, firstOpen: null, currentOver, currentOverStarted: started, lastOver };
  return { innings: inn.number, firstOpen, currentOver, currentOverStarted: started, lastOver };
}

export async function submitPrediction(userId: string, matchId: string, input: z.infer<typeof predictionSchema>) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE`;
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match) throw notFound('Match not found');
    if (match.status === 'COMPLETED') throw conflict('Match is completed; predictions are closed', 'PREDICTION_LOCKED');
    if (input.over >= match.oversPerInnings) throw new AppError(400, 'INVALID_OVER', `over must be between 0 and ${match.oversPerInnings - 1}`);
    const { state } = await loadMatchState(match, tx);
    const win = openWindow(state);
    const lockedMsg = `Predictions for innings ${input.innings}, over ${input.over} are locked: the over has already started`;
    if (!win || input.innings < win.innings) throw conflict(lockedMsg, 'PREDICTION_LOCKED');
    if (input.innings === win.innings) {
      if (win.firstOpen == null || input.over < win.firstOpen) throw conflict(lockedMsg, 'PREDICTION_LOCKED');
    }
    // innings 2 overs may be predicted during innings 1 (they have not started)
    try {
      return await tx.prediction.create({ data: { userId, matchId, innings: input.innings, over: input.over, bucket: input.bucket } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw conflict('You have already made a prediction for this over', 'DUPLICATE_PREDICTION');
      }
      throw err;
    }
  });
}

export async function scoreOver(matchId: string, innings: number, over: number, actualRuns: number): Promise<number> {
  const actualBucket = actualRuns <= 5 ? '0-5' : actualRuns <= 10 ? '6-10' : '11+';
  const actualIdx = BUCKETS.indexOf(actualBucket);
  const inserted = await prisma.$executeRaw`
    INSERT INTO "PredictionScore" ("id", "predictionId", "userId", "matchId", "actualRuns", "actualBucket", "points", "correct", "createdAt")
    SELECT gen_random_uuid()::text, p."id", p."userId", p."matchId", ${actualRuns}, ${actualBucket},
           CASE WHEN p."bucket" = ${actualBucket} THEN 10
                WHEN abs((CASE p."bucket" WHEN '0-5' THEN 0 WHEN '6-10' THEN 1 ELSE 2 END) - ${actualIdx}) = 1 THEN 3
                ELSE 0 END,
           p."bucket" = ${actualBucket},
           now()
    FROM "Prediction" p
    WHERE p."matchId" = ${matchId} AND p."innings" = ${innings} AND p."over" = ${over}
    ON CONFLICT ("predictionId") DO NOTHING`;
  await bus.broadcast(matchId, { type: 'prediction_update', kind: 'scored', matchId, innings, over, actualRuns, actualBucket, scored: inserted });
  if (inserted > 0) {
    const lb = await getLeaderboard(matchId, { page: 1, pageSize: 10 });
    await bus.broadcast(matchId, { type: 'leaderboard_update', matchId, ...lb });
  }
  return inserted;
}

/** Safety net: score any completed over whose predictions were missed (e.g. crash after commit). */
export async function reconcilePredictionScores(matchId: string) {
  const pending = await prisma.$queryRaw<Array<{ innings: number; over: number }>>`
    SELECT DISTINCT p."innings", p."over" FROM "Prediction" p
    LEFT JOIN "PredictionScore" s ON s."predictionId" = p."id"
    WHERE p."matchId" = ${matchId} AND s."id" IS NULL`;
  if (pending.length === 0) return;
  const { state } = await loadMatchState(matchId);
  for (const { innings, over } of pending) {
    const inn = state.innings[innings - 1];
    const o = inn?.overs.find((x) => x.over === over);
    if (o?.complete) await scoreOver(matchId, innings, over, o.runs);
  }
}

export interface LeaderboardRow {
  rank: number;
  userId: string;
  name: string;
  points: number;
  correct: number;
  total: number;
  scored: number;
  accuracy: number;
}

/**
 * Ranking: points DESC, correct DESC, accuracy DESC, earliest first
 * prediction ASC, userId ASC — fully deterministic. Tied users (same points,
 * correct and accuracy) share a rank (standard competition ranking).
 */
export type LeaderboardScope = 'match' | 'all';

export async function getLeaderboard(matchId: string, opts: { page: number; pageSize: number; userId?: string; scope?: LeaderboardScope }) {
  const offset = (opts.page - 1) * opts.pageSize;
  // 'all' ranks every prediction ever made (all matches, every demo edition); 'match' just this one.
  const where = opts.scope === 'all' ? Prisma.sql`TRUE` : Prisma.sql`p."matchId" = ${matchId}`;
  const rows = await prisma.$queryRaw<Array<{ userId: string; name: string; points: bigint; correct: bigint; total: bigint; scored: bigint; rank: bigint; first_at: Date }>>`
    WITH agg AS (
      SELECT p."userId",
             COALESCE(SUM(s."points"), 0) AS points,
             COUNT(*) FILTER (WHERE s."correct") AS correct,
             COUNT(p."id") AS total,
             COUNT(s."id") AS scored,
             MIN(p."createdAt") AS first_at
      FROM "Prediction" p
      LEFT JOIN "PredictionScore" s ON s."predictionId" = p."id"
      WHERE ${where}
      GROUP BY p."userId"
    ), ranked AS (
      SELECT a.*, u."name",
             CASE WHEN a.scored > 0 THEN a.correct::float / a.scored ELSE 0 END AS acc,
             RANK() OVER (ORDER BY a.points DESC, a.correct DESC,
                          CASE WHEN a.scored > 0 THEN a.correct::float / a.scored ELSE 0 END DESC) AS rank
      FROM agg a JOIN "User" u ON u."id" = a."userId"
    )
    SELECT * FROM ranked ORDER BY rank ASC, first_at ASC, "userId" ASC
    LIMIT ${opts.pageSize} OFFSET ${offset}`;
  const [{ count }] = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(DISTINCT p."userId") AS count FROM "Prediction" p WHERE ${where}`;
  const map = (r: (typeof rows)[number]): LeaderboardRow => ({
    rank: Number(r.rank),
    userId: r.userId,
    name: r.name,
    points: Number(r.points),
    correct: Number(r.correct),
    total: Number(r.total),
    scored: Number(r.scored),
    accuracy: Number(r.scored) > 0 ? Math.round((Number(r.correct) / Number(r.scored)) * 1000) / 10 : 0,
  });
  let me: LeaderboardRow | null = null;
  if (opts.userId) {
    const mine = await prisma.$queryRaw<typeof rows>`
      WITH agg AS (
        SELECT p."userId", COALESCE(SUM(s."points"), 0) AS points, COUNT(*) FILTER (WHERE s."correct") AS correct,
               COUNT(p."id") AS total, COUNT(s."id") AS scored, MIN(p."createdAt") AS first_at
        FROM "Prediction" p LEFT JOIN "PredictionScore" s ON s."predictionId" = p."id"
        WHERE ${where} GROUP BY p."userId"
      ), ranked AS (
        SELECT a.*, u."name", RANK() OVER (ORDER BY a.points DESC, a.correct DESC,
               CASE WHEN a.scored > 0 THEN a.correct::float / a.scored ELSE 0 END DESC) AS rank
        FROM agg a JOIN "User" u ON u."id" = a."userId"
      ) SELECT * FROM ranked WHERE "userId" = ${opts.userId}`;
    me = mine[0] ? map(mine[0]) : null;
  }
  const total = Number(count);
  return {
    entries: rows.map(map),
    page: opts.page,
    pageSize: opts.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / opts.pageSize)),
    me,
    scope: opts.scope ?? 'match',
  };
}

export async function getPredictionOverview(matchId: string, userId?: string) {
  const { state } = await loadMatchState(matchId);
  const win = openWindow(state);
  const target = win?.firstOpen != null ? { innings: win.innings, over: win.firstOpen } : null;
  const dist = target
    ? await prisma.prediction.groupBy({
        by: ['bucket'],
        where: { matchId, innings: target.innings, over: target.over },
        _count: { _all: true },
      })
    : [];
  const distribution = Object.fromEntries(BUCKETS.map((b) => [b, dist.find((d) => d.bucket === b)?._count._all ?? 0]));
  const totals = await prisma.predictionScore.aggregate({ where: { matchId }, _count: { _all: true } });
  const correctAll = await prisma.predictionScore.count({ where: { matchId, correct: true } });
  let mine: unknown[] = [];
  let myStats = null;
  if (userId) {
    const rows = await prisma.prediction.findMany({
      where: { matchId, userId },
      include: { score: true },
      orderBy: [{ innings: 'desc' }, { over: 'desc' }],
      take: 50,
    });
    mine = rows.map((r) => ({
      id: r.id,
      innings: r.innings,
      over: r.over,
      bucket: r.bucket,
      createdAt: r.createdAt,
      result: r.score ? { actualRuns: r.score.actualRuns, actualBucket: r.score.actualBucket, points: r.score.points, correct: r.score.correct } : null,
    }));
    const scored = rows.filter((r) => r.score);
    myStats = {
      total: rows.length,
      scored: scored.length,
      correct: scored.filter((r) => r.score!.correct).length,
      points: scored.reduce((s, r) => s + r.score!.points, 0),
      accuracy: scored.length ? Math.round((scored.filter((r) => r.score!.correct).length / scored.length) * 1000) / 10 : 0,
    };
  }
  return {
    window: win,
    target,
    distribution,
    community: { scored: totals._count._all, correct: correctAll, correctRate: totals._count._all ? Math.round((correctAll / totals._count._all) * 1000) / 10 : 0 },
    mine,
    myStats,
  };
}
