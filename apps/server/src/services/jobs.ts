/** Job handlers: AI commentary per ball and AI innings summaries. */
import { Prisma } from '@prisma/client';
import { generateCommentary } from '../ai/commentary';
import { buildInningsSummary } from '../ai/summary';
import { oversString, playerName } from '../cricket/engine';
import { logger } from '../lib/logger';
import { metrics } from '../lib/metrics';
import { prisma } from '../lib/prisma';
import { bus } from '../realtime/bus';
import { getMatchConfig, loadMatchState } from './matchData';

export async function processCommentary(ballId: string): Promise<void> {
  const ball = await prisma.ball.findUnique({ where: { id: ballId }, include: { commentary: { select: { id: true } } } });
  if (!ball || ball.commentary) return; // idempotent
  const match = await prisma.match.findUnique({ where: { id: ball.matchId } });
  if (!match) return;
  const cfg = await getMatchConfig(match);
  const battingTeamId = cfg.inningsOrder[ball.innings - 1];
  const bowlingTeamId = cfg.inningsOrder[ball.innings === 1 ? 1 : 0];
  const event = ball.isWicket
    ? `WICKET (${ball.dismissalType?.toLowerCase().replace('_', ' ')})`
    : ball.extraType !== 'NONE'
      ? `${ball.extraType.toLowerCase().replace('_', ' ')} (${ball.extraRuns} extra${ball.extraRuns === 1 ? '' : 's'}${ball.batRuns ? `, ${ball.batRuns} off the bat` : ''})`
      : ball.isSix
        ? 'SIX'
        : ball.isBoundary
          ? 'FOUR'
          : ball.batRuns === 0
            ? 'dot ball'
            : `${ball.batRuns} run${ball.batRuns === 1 ? '' : 's'}`;
  const inn = await prisma.innings.findUnique({ where: { id: ball.inningsId }, select: { target: true } });
  const res = await generateCommentary(
    {
      battingTeam: cfg.teams[battingTeamId].name,
      bowlingTeam: cfg.teams[bowlingTeamId].name,
      overBall: `${ball.over}.${ball.ball}`,
      batter: playerName(cfg, ball.strikerId),
      bowler: playerName(cfg, ball.bowlerId),
      event,
      runsThisBall: ball.totalRuns,
      scoreAfter: `${cfg.teams[battingTeamId].shortName} ${ball.scoreRuns}/${ball.scoreWickets}`,
      oversAfter: oversString(ball.scoreLegalBalls),
      dismissal: ball.isWicket ? `${playerName(cfg, ball.dismissedPlayerId)} out` : null,
      fielder: ball.fielderId ? playerName(cfg, ball.fielderId) : null,
      target: inn?.target ?? null,
    },
    ball.description,
    ball.isWicket || (ball.isBoundary && ball.extraType === 'NONE'),
  );
  try {
    await prisma.commentary.create({
      data: {
        ballId,
        matchId: ball.matchId,
        seq: ball.seq,
        text: res.text,
        source: res.source,
        provider: res.provider,
        error: res.error,
        latencyMs: res.latencyMs,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return; // another attempt won
    throw err;
  }
  if (res.source === 'AI') metrics.ai.commentaryOk++;
  else metrics.ai.commentaryFallback++;
  await bus.broadcast(ball.matchId, {
    type: 'commentary_update',
    matchId: ball.matchId,
    seq: ball.seq,
    ballId,
    text: res.text,
    source: res.source,
  });
}

export async function processSummary(inningsId: string): Promise<void> {
  const inn = await prisma.innings.findUnique({ where: { id: inningsId } });
  if (!inn || inn.summary) return;
  const { config: cfg, state } = await loadMatchState(inn.matchId);
  const st = state.innings[inn.number - 1];
  if (!st?.completed) return;
  const summary = await buildInningsSummary(cfg, st);
  await prisma.innings.update({ where: { id: inningsId }, data: { summary: summary as unknown as Prisma.InputJsonValue } });
  await bus.broadcast(inn.matchId, { type: 'innings_summary', matchId: inn.matchId, innings: inn.number, summary });
  logger.info({ inningsId }, 'innings summary generated');
}
