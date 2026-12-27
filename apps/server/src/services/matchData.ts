import type { Ball, Match, Prisma } from '@prisma/client';
import {
  BALLS_PER_OVER,
  economy,
  foldDeliveries,
  oversString,
  requiredRunRate,
  runRate,
  strikeRate,
} from '../cricket/engine';
import type { InningsState, MatchConfig, MatchState, SequencedDelivery } from '../cricket/types';
import { prisma, type Tx } from '../lib/prisma';
import { notFound } from '../lib/errors';
import { keyMoments, type Moment } from '../cricket/milestones';
import { config as appConfig } from '../config';

type Db = Tx | typeof prisma;

const configCache = new Map<string, MatchConfig>();
const momentCache = new Map<string, { key: string; moments: Moment[] }>();
const stateCache = new Map<string, { key: string; state: MatchState }>();

function configKey(m: Match) {
  return `${m.id}:${m.edition}:${m.homeTeamId}:${m.awayTeamId}:${m.battingFirstId}:${m.oversPerInnings}`;
}

export async function getMatchConfig(match: Match, db: Db = prisma): Promise<MatchConfig> {
  const key = configKey(match);
  const hit = configCache.get(key);
  if (hit) return hit;
  const teams = await db.team.findMany({
    where: { id: { in: [match.homeTeamId, match.awayTeamId] } },
    include: { players: { orderBy: { battingOrder: 'asc' } } },
  });
  const first = match.battingFirstId;
  const second = first === match.homeTeamId ? match.awayTeamId : match.homeTeamId;
  const cfg: MatchConfig = {
    matchId: match.id,
    oversPerInnings: match.oversPerInnings,
    inningsOrder: [first, second],
    teams: Object.fromEntries(
      teams.map((t) => [
        t.id,
        {
          id: t.id,
          name: t.name,
          shortName: t.shortName,
          color: t.color,
          players: t.players.map((p) => ({
            id: p.id,
            name: p.name,
            role: p.role,
            battingOrder: p.battingOrder,
            bowlingRank: p.bowlingRank,
          })),
        },
      ]),
    ),
  };
  configCache.set(key, cfg);
  return cfg;
}

export function ballToDelivery(b: Ball): SequencedDelivery {
  return {
    seq: b.seq,
    innings: b.innings,
    over: b.over,
    ball: b.ball,
    legalDelivery: b.legalDelivery,
    strikerId: b.strikerId,
    nonStrikerId: b.nonStrikerId,
    bowlerId: b.bowlerId,
    batRuns: b.batRuns,
    extraType: b.extraType,
    extraRuns: b.extraRuns,
    totalRuns: b.totalRuns,
    isBoundary: b.isBoundary,
    isSix: b.isSix,
    isWicket: b.isWicket,
    dismissalType: b.dismissalType,
    dismissedPlayerId: b.dismissedPlayerId,
    fielderId: b.fielderId,
    shotAngle: b.shotAngle,
    shotDistance: b.shotDistance,
  };
}

/**
 * Load the authoritative match state. Rebuilt from the Ball table (source of
 * truth) and memoised by (match edition, lastSeq).
 */
export async function loadMatchState(
  matchOrId: Match | string,
  db: Db = prisma,
): Promise<{ match: Match; config: MatchConfig; state: MatchState }> {
  const match = typeof matchOrId === 'string' ? await db.match.findUnique({ where: { id: matchOrId } }) : matchOrId;
  if (!match) throw notFound('Match not found');
  const config = await getMatchConfig(match, db);
  const key = `${configKey(match)}:${match.lastSeq}`;
  const cached = stateCache.get(match.id);
  if (cached && cached.key === key) return { match, config, state: cached.state };
  const balls = await db.ball.findMany({ where: { matchId: match.id }, orderBy: { seq: 'asc' } });
  const state = foldDeliveries(config, balls.map(ballToDelivery));
  state.lastSeq = match.lastSeq;
  stateCache.set(match.id, { key, state });
  return { match, config, state };
}

export function cacheMatchState(match: Match, state: MatchState) {
  stateCache.set(match.id, { key: `${configKey(match)}:${match.lastSeq}`, state });
}

export function invalidateMatchCaches(matchId?: string) {
  if (!matchId) {
    momentCache.clear();
    stateCache.clear();
    configCache.clear();
    return;
  }
  stateCache.delete(matchId);
  momentCache.delete(matchId);
  for (const k of configCache.keys()) if (k.startsWith(`${matchId}:`)) configCache.delete(k);
}

// ───────────────────────────── views ──────────────────────────────────────

function teamView(config: MatchConfig, id: string) {
  const t = config.teams[id];
  return { id: t.id, name: t.name, shortName: t.shortName, color: t.color };
}

function inningsSummary(config: MatchConfig, inn: InningsState) {
  return {
    number: inn.number,
    battingTeam: teamView(config, inn.battingTeamId),
    bowlingTeam: teamView(config, inn.bowlingTeamId),
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: oversString(inn.legalBalls),
    runRate: runRate(inn.runs, inn.legalBalls),
    target: inn.target,
    extras: inn.extras,
    completed: inn.completed,
    endReason: inn.endReason,
  };
}

export function buildScoreboard(match: Match, config: MatchConfig, state: MatchState) {
  const inn = state.innings[state.currentInnings - 1];
  const striker = inn.batting.find((b) => b.playerId === inn.strikerId);
  const nonStriker = inn.batting.find((b) => b.playerId === inn.nonStrikerId);
  const bowlerId = inn.currentBowlerId ?? inn.lastOverBowlerId;
  const bowler = inn.bowling.find((b) => b.playerId === bowlerId);
  const part = inn.partnerships[inn.partnerships.length - 1];
  const totalBalls = state.oversPerInnings * BALLS_PER_OVER;
  const ballsLeft = totalBalls - inn.legalBalls;
  const bat = (b?: (typeof inn.batting)[number]) =>
    b ? { id: b.playerId, name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, strikeRate: strikeRate(b) } : null;

  let statusText: string;
  if (state.completed) statusText = state.result ?? 'Match completed';
  else if (match.status === 'UPCOMING') statusText = 'Match yet to begin';
  else if (inn.target != null) {
    const need = inn.target - inn.runs;
    statusText = `${config.teams[inn.battingTeamId].shortName} need ${need} run${need === 1 ? '' : 's'} from ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}`;
  } else statusText = `${config.teams[inn.battingTeamId].shortName} batting first · ${oversString(inn.legalBalls)} of ${state.oversPerInnings} overs`;

  return {
    matchId: match.id,
    status: match.status,
    simStatus: match.simStatus,
    edition: match.edition,
    lastSeq: state.lastSeq,
    oversPerInnings: state.oversPerInnings,
    statusText,
    result: state.result,
    winnerTeamId: state.winnerTeamId,
    currentInnings: state.currentInnings,
    innings: state.innings.map((i) => inningsSummary(config, i)),
    battingTeam: teamView(config, inn.battingTeamId),
    bowlingTeam: teamView(config, inn.bowlingTeamId),
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: oversString(inn.legalBalls),
    runRate: runRate(inn.runs, inn.legalBalls),
    requiredRunRate: requiredRunRate(inn.target, inn.runs, inn.legalBalls, state.oversPerInnings),
    target: inn.target,
    runsNeeded: inn.target != null ? Math.max(0, inn.target - inn.runs) : null,
    ballsRemaining: ballsLeft,
    striker: bat(striker),
    nonStriker: bat(nonStriker),
    bowler: bowler
      ? {
          id: bowler.playerId,
          name: bowler.name,
          overs: oversString(bowler.legalBalls),
          runs: bowler.runs,
          wickets: bowler.wickets,
          maidens: bowler.maidens,
          economy: economy(bowler),
        }
      : null,
    partnership: part ? { runs: part.runs, balls: part.balls } : null,
    lastSix: inn.recentBalls.slice(-6),
    thisOver: {
      over: Math.floor(inn.legalBalls / BALLS_PER_OVER),
      legalBalls: inn.ballsInCurrentOver,
      runs: inn.currentBowlerId ? inn.overs[inn.overs.length - 1]?.runs ?? 0 : 0,
    },
  };
}

export function buildScorecard(config: MatchConfig, state: MatchState) {
  return state.innings.map((inn) => ({
    ...inningsSummary(config, inn),
    batting: inn.batting.map((b) => ({
      id: b.playerId,
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: strikeRate(b),
      isOut: b.isOut,
      dismissal: b.dismissal ?? (b.playerId === inn.strikerId || b.playerId === inn.nonStrikerId ? 'not out' : 'not out'),
      atCrease: !inn.completed && (b.playerId === inn.strikerId || b.playerId === inn.nonStrikerId),
      onStrike: !inn.completed && b.playerId === inn.strikerId,
    })),
    didNotBat: config.teams[inn.battingTeamId].players
      .filter((p) => !inn.batting.some((b) => b.playerId === p.id))
      .map((p) => ({ id: p.id, name: p.name })),
    bowling: inn.bowling.map((b) => ({
      id: b.playerId,
      name: b.name,
      overs: oversString(b.legalBalls),
      maidens: b.maidens,
      runs: b.runs,
      wickets: b.wickets,
      economy: economy(b),
      wides: b.wides,
      noBalls: b.noBalls,
      dots: b.dots,
    })),
    fallOfWickets: inn.fallOfWickets,
    partnerships: inn.partnerships.map((p) => ({
      ...p,
      batter1: config.teams[inn.battingTeamId].players.find((x) => x.id === p.batter1Id)?.name ?? '',
      batter2: config.teams[inn.battingTeamId].players.find((x) => x.id === p.batter2Id)?.name ?? '',
    })),
    overHistory: inn.overs,
  }));
}

/** Wire format of a ball (REST + WebSocket). */
export function ballEvent(b: Ball & { commentary?: { text: string; source: string } | null }) {
  return {
    type: 'ball' as const,
    seq: b.seq,
    matchId: b.matchId,
    innings: b.innings,
    over: b.over,
    ball: b.ball,
    label: `${b.over}.${b.ball}`,
    runs: b.totalRuns,
    batRuns: b.batRuns,
    wicket: b.isWicket,
    extras: b.extraRuns,
    extraType: b.extraType,
    legalDelivery: b.legalDelivery,
    isBoundary: b.isBoundary,
    isSix: b.isSix,
    dismissalType: b.dismissalType,
    dismissedPlayerId: b.dismissedPlayerId,
    strikerId: b.strikerId,
    nonStrikerId: b.nonStrikerId,
    bowlerId: b.bowlerId,
    shotAngle: b.shotAngle,
    shotDistance: b.shotDistance,
    score: { runs: b.scoreRuns, wickets: b.scoreWickets, legalBalls: b.scoreLegalBalls, overs: oversString(b.scoreLegalBalls) },
    description: b.description,
    commentary: b.commentary?.text ?? null,
    commentarySource: b.commentary?.source ?? null,
    timestamp: b.createdAt.toISOString(),
  };
}
export type BallEvent = ReturnType<typeof ballEvent>;

export type MatchWithTeams = Prisma.MatchGetPayload<{ include: { homeTeam: true; awayTeam: true } }>;

/*
 * Replay across demo matches. The demo loops forever: when an edition ends it is
 * archived under "demo-e<n>-<stamp>" and a new edition continues the same seq
 * under "demo". A fan who was away over one or more restarts still needs every
 * ball after `since`, so a replay walks through the archived editions in order.
 */
const archivedDemo = (matchId: string) => ({ id: { startsWith: `${matchId}-e` } });

/** Where a replay starts. For the demo, since = 0 means "a new viewer": only the current match. */
export async function replayStart(matchId: string, since: number): Promise<number> {
  if (since > 0 || matchId !== appConfig.demoMatchId) return Math.max(0, since);
  const { _max } = await prisma.match.aggregate({ where: archivedDemo(matchId), _max: { lastSeq: true } });
  return _max.lastSeq ?? 0;
}

/**
 * The next balls in (after, upTo], ascending, from the one match that holds them.
 * May return fewer than `limit`: call again from the last seq. Empty only when
 * no stored ball is left in the range.
 */
export async function replayPage(matchId: string, after: number, upTo: number, limit: number) {
  for (let attempt = 0; ; attempt++) {
    const archived =
      matchId === appConfig.demoMatchId
        ? await prisma.match.findFirst({ where: { ...archivedDemo(matchId), lastSeq: { gt: after } }, orderBy: { lastSeq: 'asc' }, select: { id: true } })
        : null;
    const rows = await prisma.ball.findMany({
      where: { matchId: archived?.id ?? matchId, seq: { gt: after, lte: upTo } },
      orderBy: { seq: 'asc' },
      take: limit,
      include: { commentary: { select: { text: true, source: true } } },
    });
    // empty can mean the demo was archived between the two reads: look again
    if (rows.length || attempt === 2) return rows;
  }
}

/** A replayed ball, labelled with the match the client asked for. */
export function replayedBallEvent(b: Parameters<typeof ballEvent>[0], requestedMatchId: string) {
  const ev = ballEvent(b);
  return b.matchId === requestedMatchId ? ev : { ...ev, matchId: requestedMatchId, archivedMatchId: b.matchId };
}

// ───────────────────────────── key moments ────────────────────────────────
/** Key moments for a match, recomputed from its balls and memoised per lastSeq. */
export async function getMoments(matchOrId: Match | string, db: Db = prisma): Promise<Moment[]> {
  const { match, config } = await loadMatchState(matchOrId, db);
  const key = `${configKey(match)}:${match.lastSeq}`;
  const hit = momentCache.get(match.id);
  if (hit && hit.key === key) return hit.moments;
  const balls = await db.ball.findMany({ where: { matchId: match.id }, orderBy: { seq: 'asc' } });
  const moments = keyMoments(config, balls.map(ballToDelivery));
  momentCache.set(match.id, { key, moments });
  return moments;
}
