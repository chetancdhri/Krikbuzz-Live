import { Router } from 'express';
import { z } from 'zod';
import { oversString } from '../cricket/engine';
import { notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { reactionKey, REACTIONS } from '../realtime/socketio';
import { asyncHandler, optionalAuth, parse, requireAuth, requireRole } from '../middleware';
import { askSchema, askTheMatch, SUGGESTED_QUESTIONS } from '../services/ask';
import { chatSchema, listChat, postChat } from '../services/chat';
import { buildScoreboard, buildScorecard, getMoments, loadMatchState, replayedBallEvent, replayPage, replayStart } from '../services/matchData';
import { getLeaderboard, getPredictionOverview, predictionSchema, submitPrediction } from '../services/predictions';
import { getPoll, pollVoteSchema, votePoll } from '../services/poll';
import { controlSimulation, presenceTotals } from '../services/simulator';

const router = Router();
const idParam = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'invalid match id');

async function matchListItem(id?: string) {
  const rows = await prisma.match.findMany({
    where: id ? { id } : {},
    include: { homeTeam: true, awayTeam: true, innings: { orderBy: { number: 'asc' } } },
    orderBy: [{ startTime: 'desc' }],
  });
  return rows.map((m) => ({
    id: m.id,
    title: m.title,
    venue: m.venue,
    format: m.format,
    status: m.status,
    simStatus: m.simStatus,
    isDemo: m.isDemo,
    edition: m.edition,
    oversPerInnings: m.oversPerInnings,
    startTime: m.startTime.toISOString(),
    result: m.result,
    winnerTeamId: m.winnerTeamId,
    lastSeq: m.lastSeq,
    homeTeam: { id: m.homeTeam.id, name: m.homeTeam.name, shortName: m.homeTeam.shortName, color: m.homeTeam.color },
    awayTeam: { id: m.awayTeam.id, name: m.awayTeam.name, shortName: m.awayTeam.shortName, color: m.awayTeam.color },
    toss: { winnerId: m.tossWinnerId, decision: m.tossDecision },
    innings: m.innings.map((i) => ({
      number: i.number,
      battingTeamId: i.battingTeamId,
      runs: i.runs,
      wickets: i.wickets,
      overs: oversString(i.legalBalls),
      target: i.target,
      status: i.status,
    })),
  }));
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const matches = await matchListItem();
    const order = { LIVE: 0, PAUSED: 1, UPCOMING: 2, COMPLETED: 3 } as const;
    matches.sort((a, b) => order[a.status] - order[b.status] || (a.status === 'UPCOMING' ? a.startTime.localeCompare(b.startTime) : b.startTime.localeCompare(a.startTime)));
    res.json({ matches });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const [item] = await matchListItem(id);
    if (!item) throw notFound('Match not found');
    const { match, config, state } = await loadMatchState(id);
    const innings = await prisma.innings.findMany({ where: { matchId: id }, orderBy: { number: 'asc' }, select: { number: true, summary: true } });
    res.json({
      match: item,
      teams: Object.values(config.teams).map((t) => ({ ...t })),
      scoreboard: buildScoreboard(match, config, state),
      scorecard: buildScorecard(config, state),
      summaries: innings.filter((i) => i.summary).map((i) => i.summary),
      online: (await presenceTotals())[id] ?? 0,
      reactions: await reactionTotals(id),
    });
  }),
);

router.get(
  '/:id/balls',
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const q = parse(
      z.object({ since: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(1000).default(1000) }),
      req.query,
    );
    const exists = await prisma.match.findUnique({ where: { id }, select: { id: true, lastSeq: true } });
    if (!exists) throw notFound('Match not found');
    const rows: Awaited<ReturnType<typeof replayPage>> = [];
    let cursor = await replayStart(id, q.since);
    while (rows.length < q.limit && cursor < exists.lastSeq) {
      const page = await replayPage(id, cursor, exists.lastSeq, q.limit - rows.length);
      if (!page.length) break;
      rows.push(...page);
      cursor = page[page.length - 1].seq;
    }
    res.json({ balls: rows.map((r) => replayedBallEvent(r, id)), lastSeq: exists.lastSeq, hasMore: rows.length === q.limit && rows[rows.length - 1].seq < exists.lastSeq });
  }),
);

router.get(
  '/:id/moments',
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    res.json({ moments: await getMoments(id) });
  }),
);

router.get(
  '/:id/stats',
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { config, state } = await loadMatchState(id);
    const counts = await prisma.ball.groupBy({
      by: ['innings', 'batRuns', 'extraType', 'isWicket'],
      where: { matchId: id },
      _count: { _all: true },
    });
    const breakdown = state.innings.map((inn) => {
      const rows = counts.filter((c) => c.innings === inn.number);
      const sum = (f: (c: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((s, c) => s + c._count._all, 0);
      return {
        innings: inn.number,
        team: config.teams[inn.battingTeamId].shortName,
        dots: sum((c) => c.batRuns === 0 && (c.extraType === 'NONE' || c.extraType === 'BYE' || c.extraType === 'LEG_BYE') && !c.isWicket),
        singles: sum((c) => c.batRuns === 1 && c.extraType === 'NONE'),
        twos: sum((c) => c.batRuns === 2 && c.extraType === 'NONE'),
        threes: sum((c) => c.batRuns === 3 && c.extraType === 'NONE'),
        fours: inn.batting.reduce((s, b) => s + b.fours, 0),
        sixes: inn.batting.reduce((s, b) => s + b.sixes, 0),
        wickets: inn.wickets,
        extras: inn.extras.total,
      };
    });
    const overs = state.innings.map((inn) => {
      let cum = 0;
      return {
        innings: inn.number,
        team: config.teams[inn.battingTeamId].shortName,
        color: config.teams[inn.battingTeamId].color,
        overs: inn.overs.map((o) => {
          cum += o.runs;
          return { over: o.over + 1, runs: o.runs, wickets: o.wickets, cumulative: cum, runRate: Math.round((cum / (o.over + 1)) * 100) / 100, complete: o.complete };
        }),
      };
    });
    res.json({ breakdown, overs, partnerships: buildScorecard(config, state).map((i) => ({ innings: i.number, partnerships: i.partnerships })) });
  }),
);

router.get(
  '/:id/leaderboard',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const q = parse(z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), scope: z.enum(['match', 'all']).default('match') }), req.query);
    const exists = await prisma.match.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw notFound('Match not found');
    const lb = await getLeaderboard(id, { ...q, userId: req.user?.id });
    res.json({ leaderboard: lb.entries, ...lb });
  }),
);

router.get(
  '/:id/predictions',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    res.json(await getPredictionOverview(id, req.user?.id));
  }),
);

router.post(
  '/:id/predictions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const body = parse(predictionSchema, req.body);
    const p = await submitPrediction(req.user!.id, id, body);
    res.status(201).json({ prediction: { id: p.id, matchId: p.matchId, innings: p.innings, over: p.over, bucket: p.bucket, createdAt: p.createdAt } });
  }),
);

router.get(
  '/:id/chat',
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const q = parse(z.object({ before: z.coerce.date().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }), req.query);
    res.json({ messages: await listChat(id, q) });
  }),
);

router.post(
  '/:id/chat',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { text } = parse(chatSchema, req.body);
    const message = await postChat(req.user!, id, text);
    res.status(201).json({ message });
  }),
);

router.get(
  '/:id/poll',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    res.json({ poll: await getPoll(id, req.user?.id) });
  }),
);

router.post(
  '/:id/poll',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { choice } = parse(pollVoteSchema, req.body);
    res.json({ poll: await votePoll(req.user!.id, id, choice) });
  }),
);

router.get('/:id/ask/suggestions', (_req, res) => {
  res.json({ suggestions: SUGGESTED_QUESTIONS });
});

router.post(
  '/:id/ask',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const body = parse(askSchema, req.body);
    const sessionKey = req.user?.id ?? body.sessionId ?? req.ip ?? 'anon';
    res.json(await askTheMatch(id, body.question, sessionKey));
  }),
);

router.post(
  '/:id/simulate',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { action } = parse(
      z.object({ action: z.enum(['start', 'stop', 'pause', 'resume', 'step', 'restart']).default('step') }),
      req.body ?? {},
    );
    res.json(await controlSimulation(id, action, req.user!.id));
  }),
);

export default router;

async function reactionTotals(matchId: string): Promise<Record<string, number>> {
  const raw = await redis.hgetall(reactionKey(matchId)).catch(() => ({}) as Record<string, string>);
  return Object.fromEntries(REACTIONS.map((r) => [r, Number(raw[r] ?? 0)]));
}
