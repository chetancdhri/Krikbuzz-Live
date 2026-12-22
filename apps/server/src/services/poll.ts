/**
 * Fan poll: "Who will win?". Options are the two teams of the match.
 * One vote per fan per match (unique index); a fan may switch sides while the
 * match is in progress, and voting closes once the match is completed.
 * Results are broadcast to the match room as `poll_update`.
 */
import { z } from 'zod';
import { AppError, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { bus } from '../realtime/bus';

export const WINNER_POLL = 'winner';
export const pollVoteSchema = z.object({ choice: z.string().min(1).max(64) }).strict();

export interface PollView {
  id: string;
  question: string;
  open: boolean;
  total: number;
  options: Array<{ id: string; label: string; shortName: string; color: string; votes: number; pct: number }>;
  mine: string | null;
  winnerTeamId: string | null;
}

async function loadMatch(matchId: string) {
  const m = await prisma.match.findUnique({ where: { id: matchId }, include: { homeTeam: true, awayTeam: true } });
  if (!m) throw notFound('Match not found');
  return m;
}

/** Percentages are rounded so that they always add up to 100 (largest remainder). */
export function percentages(votes: number[]): number[] {
  const total = votes.reduce((a, b) => a + b, 0);
  if (!total) return votes.map(() => 0);
  const raw = votes.map((v) => (v * 100) / total);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
}

export async function getPoll(matchId: string, userId?: string): Promise<PollView> {
  const m = await loadMatch(matchId);
  const teams = [m.homeTeam, m.awayTeam];
  const [counts, mine] = await Promise.all([
    prisma.pollVote.groupBy({ by: ['choice'], where: { matchId, poll: WINNER_POLL }, _count: { _all: true } }),
    userId ? prisma.pollVote.findUnique({ where: { matchId_poll_userId: { matchId, poll: WINNER_POLL, userId } } }) : null,
  ]);
  const votes = teams.map((t) => counts.find((c) => c.choice === t.id)?._count._all ?? 0);
  const pct = percentages(votes);
  return {
    id: WINNER_POLL,
    question: 'Who will win this match?',
    open: m.status !== 'COMPLETED',
    total: votes.reduce((a, b) => a + b, 0),
    options: teams.map((t, i) => ({ id: t.id, label: t.name, shortName: t.shortName, color: t.color, votes: votes[i], pct: pct[i] })),
    mine: mine?.choice ?? null,
    winnerTeamId: m.winnerTeamId,
  };
}

export async function votePoll(userId: string, matchId: string, choice: string): Promise<PollView> {
  const m = await loadMatch(matchId);
  if (m.status === 'COMPLETED') throw new AppError(409, 'POLL_CLOSED', 'Voting has closed: this match is over');
  if (choice !== m.homeTeamId && choice !== m.awayTeamId) throw new AppError(400, 'INVALID_CHOICE', 'Pick one of the two teams');
  await prisma.pollVote.upsert({
    where: { matchId_poll_userId: { matchId, poll: WINNER_POLL, userId } },
    create: { matchId, poll: WINNER_POLL, userId, choice },
    update: { choice },
  });
  const view = await getPoll(matchId, userId);
  // everyone else gets the totals; `mine` is per-fan, so it is not broadcast
  const { mine: _mine, ...shared } = view;
  await bus.broadcast(matchId, { type: 'poll_update', matchId, poll: shared }).catch(() => {});
  return view;
}
