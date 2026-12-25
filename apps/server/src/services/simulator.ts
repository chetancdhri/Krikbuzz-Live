/**
 * Ball simulator.
 *
 * Write path for one delivery (recordNextBall):
 *   BEGIN
 *     SELECT … FROM "Match" WHERE id = $1 FOR UPDATE   -- serialises writers
 *     state  = fold(balls)                              -- memoised by lastSeq
 *     ball   = generate(state, rng(seed, lastSeq + 1))
 *     INSERT Ball (unique(matchId, seq)), Wicket, Partnership; UPDATE Innings, Match.lastSeq
 *   COMMIT
 *   PUBLISH delivery(seq) on Redis  → every instance → every connection
 *   enqueue commentary job; score finished over; enqueue innings summary
 *
 * Leader election: a Redis lease (krik:sim:leader) ensures a single instance
 * runs the loop. Even if two instances raced, the row lock + unique seq
 * makes duplicate balls impossible.
 */
import type { Match, Prisma } from '@prisma/client';
import { config } from '../config';
import { applyDelivery, currentInnings } from '../cricket/engine';
import { describeDelivery } from '../cricket/describe';
import { generateDelivery, rngFor, shotFor, shotRngFor } from '../cricket/generator';
import type { MatchConfig, MatchState, SequencedDelivery } from '../cricket/types';
import { acquireOrRenew, release } from '../lib/lock';
import { logger } from '../lib/logger';
import { metrics } from '../lib/metrics';
import { prisma, type Tx } from '../lib/prisma';
import { redis } from '../lib/redis';
import { AppError, badRequest, notFound } from '../lib/errors';
import { bus } from '../realtime/bus';
import { hub } from '../realtime/hub';
import type { OutEvent } from '../realtime/types';
import { ballEvent, buildScoreboard, cacheMatchState, getMoments, invalidateMatchCaches, loadMatchState } from './matchData';
import { enqueueCommentary, enqueueSummary } from './queue';
import { reconcilePredictionScores, scoreOver } from './predictions';

export interface RecordedBall {
  match: Match;
  config: MatchConfig;
  state: MatchState;
  delivery: SequencedDelivery;
  ballId: string;
  events: OutEvent[];
}

export async function recordNextBall(
  matchId: string,
  opts: { force?: boolean; skipJobs?: boolean; skipPublish?: boolean } = {},
): Promise<RecordedBall | null> {
  const res = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE`;
      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) throw notFound('Match not found');
      if (match.status === 'COMPLETED') return null;
      if (!opts.force && match.simStatus !== 'RUNNING') return null;

      const { config: cfg, state } = await loadMatchState(match, tx);
      const before = currentInnings(state);
      const seq = match.lastSeq + 1;
      const rec = generateDelivery(state, cfg, rngFor(match.rngSeed, seq));
      const d: SequencedDelivery = { ...rec, ...shotFor(rec, shotRngFor(match.rngSeed, seq)), seq };
      const next = applyDelivery(state, cfg, d);
      const inn = next.innings[d.innings - 1];

      const inningsRow = await tx.innings.findUnique({ where: { matchId_number: { matchId, number: d.innings } } });
      if (!inningsRow) throw new AppError(500, 'INTEGRITY', `innings ${d.innings} row missing`);

      const description = describeDelivery(cfg, d, {
        runs: inn.runs,
        wickets: inn.wickets,
        legalBalls: inn.legalBalls,
        teamShort: cfg.teams[inn.battingTeamId].shortName,
      });

      const ball = await tx.ball.create({
        data: {
          matchId,
          inningsId: inningsRow.id,
          seq,
          innings: d.innings,
          over: d.over,
          ball: d.ball,
          legalDelivery: d.legalDelivery,
          strikerId: d.strikerId,
          nonStrikerId: d.nonStrikerId,
          bowlerId: d.bowlerId,
          batRuns: d.batRuns,
          extraType: d.extraType,
          extraRuns: d.extraRuns,
          totalRuns: d.totalRuns,
          isBoundary: d.isBoundary,
          isSix: d.isSix,
          isWicket: d.isWicket,
          dismissalType: d.dismissalType,
          dismissedPlayerId: d.dismissedPlayerId,
          fielderId: d.fielderId,
          shotAngle: d.shotAngle ?? null,
          shotDistance: d.shotDistance ?? null,
          scoreRuns: inn.runs,
          scoreWickets: inn.wickets,
          scoreLegalBalls: inn.legalBalls,
          description,
        },
      });

      if (d.isWicket && d.dismissalType && d.dismissedPlayerId) {
        await tx.wicket.create({
          data: {
            ballId: ball.id,
            matchId,
            inningsId: inningsRow.id,
            wicketNumber: inn.wickets,
            playerId: d.dismissedPlayerId,
            bowlerId: d.dismissalType === 'RUN_OUT' ? null : d.bowlerId,
            fielderId: d.fielderId,
            dismissalType: d.dismissalType,
            runsAtFall: inn.runs,
            legalBalls: inn.legalBalls,
          },
        });
      }

      for (const p of inn.partnerships.slice(-2)) {
        await tx.partnership.upsert({
          where: { inningsId_wicketNumber: { inningsId: inningsRow.id, wicketNumber: p.wicketNumber } },
          create: {
            matchId,
            inningsId: inningsRow.id,
            wicketNumber: p.wicketNumber,
            batter1Id: p.batter1Id,
            batter2Id: p.batter2Id,
            runs: p.runs,
            balls: p.balls,
            isActive: p.isActive,
          },
          update: { runs: p.runs, balls: p.balls, isActive: p.isActive },
        });
      }

      await tx.innings.update({
        where: { id: inningsRow.id },
        data: {
          runs: inn.runs,
          wickets: inn.wickets,
          legalBalls: inn.legalBalls,
          extras: inn.extras.total,
          status: inn.completed ? 'COMPLETED' : 'IN_PROGRESS',
          completedAt: inn.completed ? new Date() : null,
        },
      });

      if (inn.completed && inn.number === 1) {
        const i2 = next.innings[1];
        await tx.innings.create({
          data: { matchId, number: 2, battingTeamId: i2.battingTeamId, bowlingTeamId: i2.bowlingTeamId, target: i2.target },
        });
      }

      const updated = await tx.match.update({
        where: { id: matchId },
        data: {
          lastSeq: seq,
          status: next.completed ? 'COMPLETED' : match.status === 'UPCOMING' ? 'LIVE' : match.status,
          result: next.result,
          winnerTeamId: next.winnerTeamId,
          completedAt: next.completed ? new Date() : null,
        },
      });

      const overClosed = inn.overs.find((o) => o.over === d.over);
      const overCompleted =
        !!overClosed?.complete && ((d.legalDelivery && before.ballsInCurrentOver === 5) || inn.completed);

      return {
        match: updated,
        config: cfg,
        state: next,
        delivery: d,
        ball,
        overCompleted,
        overRuns: overClosed?.runs ?? 0,
        overStarted: before.deliveriesInCurrentOver === 0,
        inningsCompleted: inn.completed,
        inningsId: inningsRow.id,
      };
    },
    { timeout: 15000, maxWait: 10000 },
  );
  if (!res) return null;

  // ── after commit ────────────────────────────────────────────────────────
  cacheMatchState(res.match, res.state);
  metrics.sim.ballsGenerated++;
  metrics.sim.lastBallAt = Date.now();
  const d = res.delivery;
  const scoreboard = buildScoreboard(res.match, res.config, res.state);
  const be = ballEvent({ ...res.ball, commentary: null });
  const events: OutEvent[] = [be, { type: 'score_update', seq: d.seq, matchId, scoreboard }];
  if (d.isWicket) {
    events.push({
      type: 'wicket_alert',
      seq: d.seq,
      matchId,
      playerId: d.dismissedPlayerId,
      dismissalType: d.dismissalType,
      description: res.ball.description,
      score: be.score,
    });
  }
  if (res.inningsCompleted) {
    const inn = res.state.innings[d.innings - 1];
    events.push({
      type: 'innings_end',
      seq: d.seq,
      matchId,
      innings: d.innings,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: be.score.overs,
      reason: inn.endReason,
      target: res.state.innings[1]?.target ?? null,
    });
  }
  try {
    for (const m of (await getMoments(res.match)).filter((x) => x.seq === d.seq)) events.push({ ...m, type: 'milestone', matchId, moment: m.type });
  } catch (err) {
    logger.warn({ err }, 'moments failed'); // never blocks the ball
  }
  if (res.state.completed) {
    events.push({ type: 'match_status', seq: d.seq, matchId, status: 'COMPLETED', result: res.state.result });
  }
  if (!opts.skipPublish) await bus.delivery(matchId, d.seq, events).catch((err) => logger.error({ err }, 'publish failed'));
  if (opts.skipJobs) {
    if (res.overCompleted) await scoreOver(matchId, d.innings, d.over, res.overRuns);
    return { match: res.match, config: res.config, state: res.state, delivery: d, ballId: res.ball.id, events };
  }

  // background jobs: never block the broadcast above
  enqueueCommentary(res.ball.id).catch((err) => logger.warn({ err }, 'enqueue commentary failed'));
  if (res.overStarted) {
    bus
      .broadcast(matchId, { type: 'prediction_update', kind: 'locked', matchId, innings: d.innings, over: d.over })
      .catch(() => {});
  }
  if (res.overCompleted) {
    scoreOver(matchId, d.innings, d.over, res.overRuns).catch((err) => logger.error({ err }, 'scoreOver failed'));
  }
  if (res.inningsCompleted) {
    enqueueSummary(res.inningsId).catch((err) => logger.warn({ err }, 'enqueue summary failed'));
  }
  return { match: res.match, config: res.config, state: res.state, delivery: d, ballId: res.ball.id, events };
}

// ───────────────────────────── match lifecycle ────────────────────────────

export async function createMatch(
  tx: Tx,
  data: Omit<Prisma.MatchUncheckedCreateInput, 'innings'>,
): Promise<Match> {
  const m = await tx.match.create({ data });
  const second = data.battingFirstId === data.homeTeamId ? data.awayTeamId : data.homeTeamId;
  await tx.innings.create({ data: { matchId: m.id, number: 1, battingTeamId: data.battingFirstId, bowlingTeamId: second } });
  return m;
}

function stamp(d = new Date()) {
  return d.toISOString().replace(/[-:T]/g, '').slice(0, 12);
}

/**
 * Archive the finished demo match (renaming its id cascades to every child
 * row) and start a fresh edition under the same id. Its seq continues from
 * the previous edition so seq stays strictly increasing for matchId "demo".
 */
export async function restartDemo(reason: 'auto' | 'admin' = 'auto'): Promise<Match | null> {
  const id = config.demoMatchId;
  const created = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${id} FOR UPDATE`;
    const old = await tx.match.findUnique({ where: { id } });
    if (!old) return null;
    if (reason === 'auto' && old.status !== 'COMPLETED') return null;
    const archivedId = `demo-e${old.edition}-${stamp()}`;
    await tx.$executeRaw`UPDATE "Match" SET id = ${archivedId}, "isDemo" = false, status = 'COMPLETED', "simStatus" = 'STOPPED', "completedAt" = COALESCE("completedAt", now()) WHERE id = ${id}`;
    const battingFirstId = old.battingFirstId === old.homeTeamId ? old.awayTeamId : old.homeTeamId;
    return createMatch(tx, {
      id,
      title: old.title,
      venue: old.venue,
      format: old.format,
      oversPerInnings: config.MATCH_OVERS,
      homeTeamId: old.homeTeamId,
      awayTeamId: old.awayTeamId,
      battingFirstId,
      tossWinnerId: battingFirstId,
      tossDecision: 'bat',
      status: 'LIVE',
      simStatus: 'RUNNING',
      lastSeq: old.lastSeq,
      edition: old.edition + 1,
      isDemo: true,
      rngSeed: Math.floor(Math.random() * 1e9),
      startTime: new Date(),
    });
  });
  invalidateMatchCaches();
  if (created) {
    logger.info({ edition: created.edition }, 'demo match restarted');
    await bus.broadcast(id, { type: 'match_status', matchId: id, status: 'RESET', edition: created.edition, lastSeq: created.lastSeq });
  }
  return created;
}

export type SimAction = 'start' | 'stop' | 'pause' | 'resume' | 'step' | 'restart';

export async function controlSimulation(matchId: string, action: SimAction, adminId: string | null) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw notFound('Match not found');
  let result: unknown = null;
  switch (action) {
    case 'start':
    case 'resume':
      if (match.status === 'COMPLETED') throw badRequest('Match is completed', 'MATCH_COMPLETED');
      await prisma.match.update({ where: { id: matchId }, data: { simStatus: 'RUNNING', status: 'LIVE' } });
      break;
    case 'pause':
      await prisma.match.update({ where: { id: matchId }, data: { simStatus: 'PAUSED', status: match.status === 'COMPLETED' ? 'COMPLETED' : 'PAUSED' } });
      break;
    case 'stop':
      await prisma.match.update({ where: { id: matchId }, data: { simStatus: 'STOPPED' } });
      break;
    case 'step': {
      if (match.status === 'COMPLETED') throw badRequest('Match is completed', 'MATCH_COMPLETED');
      const r = await recordNextBall(matchId, { force: true });
      result = r ? { seq: r.delivery.seq, ball: r.events[0] } : null;
      break;
    }
    case 'restart':
      if (matchId !== config.demoMatchId) throw badRequest('Only the demo match can be restarted');
      result = await restartDemo('admin');
      break;
  }
  invalidateMatchCaches(matchId);
  const fresh = await prisma.match.findUnique({ where: { id: matchId } });
  await prisma.adminAuditLog.create({
    data: { userId: adminId, action: `simulate:${action}`, matchId, details: { before: match.simStatus, after: fresh?.simStatus } },
  });
  if (action !== 'step' && action !== 'restart') {
    await bus.broadcast(matchId, { type: 'match_status', matchId, status: fresh?.status, simStatus: fresh?.simStatus, action });
  }
  return { matchId, action, status: fresh?.status, simStatus: fresh?.simStatus, lastSeq: fresh?.lastSeq, result };
}

// ───────────────────────────── the loop ───────────────────────────────────

const LEADER_KEY = `${config.REDIS_PREFIX}:sim:leader`;
const PRESENCE_PREFIX = `${config.REDIS_PREFIX}:presence:`;
const INSTANCES = `${config.REDIS_PREFIX}:instances`;

class SimulatorLoop {
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private ticks = 0;
  presenceListener: ((totals: Record<string, number>) => void) | null = null;

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule(0);
    logger.info({ intervalMs: config.SIM_INTERVAL_MS }, 'simulator loop started');
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.tick(), ms);
  }

  async tick() {
    const started = Date.now();
    try {
      await this.publishPresence();
      const leader = await acquireOrRenew(LEADER_KEY, config.instanceId, config.SIM_INTERVAL_MS * 4);
      metrics.sim.isLeader = leader;
      if (leader && this.presenceListener) this.presenceListener(await presenceTotals());
      if (leader) {
        const live = await prisma.match.findMany({
          where: { simStatus: 'RUNNING', status: { in: ['LIVE', 'UPCOMING'] } },
          select: { id: true },
        });
        await Promise.all(live.map((m) => recordNextBall(m.id).catch((err) => this.onError(err))));
        const demo = await prisma.match.findUnique({ where: { id: config.demoMatchId } });
        if (demo?.status === 'COMPLETED' && demo.completedAt && Date.now() - demo.completedAt.getTime() >= config.DEMO_RESTART_DELAY_MS) {
          // settle the last over's predictions before the match is archived, then bowl
          // straight away so the feed never pauses for longer than one interval
          await reconcilePredictionScores(demo.id).catch((err) => this.onError(err));
          if (await restartDemo('auto')) await recordNextBall(demo.id);
        }
        if (++this.ticks % 20 === 0) {
          for (const m of live) await reconcilePredictionScores(m.id).catch((err) => this.onError(err));
        }
      }
    } catch (err) {
      this.onError(err);
    } finally {
      this.schedule(Math.max(0, config.SIM_INTERVAL_MS - (Date.now() - started)));
    }
  }

  private onError(err: unknown) {
    metrics.sim.tickErrors++;
    logger.error({ err }, 'simulator tick error');
  }

  /** Each instance reports its local connection counts; totals are summed. */
  private async publishPresence() {
    const key = PRESENCE_PREFIX + config.instanceId;
    await redis.set(key, JSON.stringify(hub.countsByMatch()), 'EX', 15);
    await redis.sadd(INSTANCES, config.instanceId);
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await release(LEADER_KEY, config.instanceId);
    await redis.del(PRESENCE_PREFIX + config.instanceId).catch(() => {});
  }
}

export async function presenceTotals(): Promise<Record<string, number>> {
  const ids = await redis.smembers(INSTANCES);
  if (ids.length === 0) return {};
  const vals = await redis.mget(ids.map((i) => PRESENCE_PREFIX + i));
  const totals: Record<string, number> = {};
  const dead: string[] = [];
  vals.forEach((v, i) => {
    if (!v) return dead.push(ids[i]);
    for (const [m, n] of Object.entries(JSON.parse(v) as Record<string, number>)) totals[m] = (totals[m] ?? 0) + n;
  });
  if (dead.length) await redis.srem(INSTANCES, ...dead);
  return totals;
}

export const simulator = new SimulatorLoop();
