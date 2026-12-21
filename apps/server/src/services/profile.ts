/**
 * Fan profile: career prediction stats across every match, the live demo
 * rank, recent predictions with their results, and achievement badges.
 * Badges are computed from stored predictions and chat on every request,
 * so they can never drift from the underlying data.
 */
import { config } from '../config';
import { prisma } from '../lib/prisma';
import { getLeaderboard } from './predictions';

export interface BadgeInput {
  predictions: number;
  scored: number;
  correct: number;
  points: number;
  bestStreak: number;
  chatMessages: number;
  matchesPlayed: number;
  demoRank: number | null;
}

export interface Badge {
  id: string;
  label: string;
  description: string;
  earned: boolean;
  progress: number;
  target: number;
}

const DEFS: Array<{ id: string; label: string; description: string; target: number; value: (s: BadgeInput) => number }> = [
  { id: 'first-call', label: 'First Call', description: 'Make your first prediction', target: 1, value: (s) => s.predictions },
  { id: 'sharp-eye', label: 'Sharp Eye', description: 'Call an over exactly right', target: 1, value: (s) => s.correct },
  { id: 'hot-streak', label: 'Hot Streak', description: 'Three correct calls in a row', target: 3, value: (s) => s.bestStreak },
  { id: 'half-century', label: 'Half-Century', description: 'Score 50 prediction points', target: 50, value: (s) => s.points },
  { id: 'century', label: 'Century Maker', description: 'Score 100 prediction points', target: 100, value: (s) => s.points },
  { id: 'regular', label: 'Every Over', description: 'Predict 10 overs', target: 10, value: (s) => s.predictions },
  { id: 'globetrotter', label: 'Season Ticket', description: 'Predict in 3 different matches', target: 3, value: (s) => s.matchesPlayed },
  { id: 'voice', label: 'Voice of the Crowd', description: 'Post 10 chat messages', target: 10, value: (s) => s.chatMessages },
  { id: 'podium', label: 'Podium', description: 'Reach the top 3 on the live leaderboard', target: 1, value: (s) => (s.demoRank != null && s.demoRank <= 3 ? 1 : 0) },
];

export function computeBadges(s: BadgeInput): Badge[] {
  return DEFS.map((d) => {
    const v = d.value(s);
    return { id: d.id, label: d.label, description: d.description, target: d.target, progress: Math.min(v, d.target), earned: v >= d.target };
  });
}

/** Longest run of consecutive correct predictions, in the order they were scored. */
export function bestStreak(results: boolean[]): number {
  let best = 0;
  let cur = 0;
  for (const r of results) {
    cur = r ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return best;
}

export async function getProfile(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, role: true, createdAt: true } });
  if (!user) return null;
  const [preds, chatMessages, board] = await Promise.all([
    prisma.prediction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { score: true, match: { select: { id: true, title: true } } },
    }),
    prisma.chatMessage.count({ where: { userId, status: 'APPROVED' } }),
    getLeaderboard(config.demoMatchId, { page: 1, pageSize: 1, userId }).catch(() => null),
  ]);
  const scored = preds.filter((p) => p.score).sort((a, z) => a.score!.createdAt.getTime() - z.score!.createdAt.getTime());
  const correct = scored.filter((p) => p.score!.correct).length;
  const points = scored.reduce((s, p) => s + p.score!.points, 0);
  const stats: BadgeInput = {
    predictions: preds.length,
    scored: scored.length,
    correct,
    points,
    bestStreak: bestStreak(scored.map((p) => p.score!.correct)),
    chatMessages,
    matchesPlayed: new Set(preds.map((p) => p.matchId)).size,
    demoRank: board?.me?.rank ?? null,
  };
  return {
    user,
    stats: { ...stats, accuracy: scored.length ? Math.round((correct / scored.length) * 1000) / 10 : 0 },
    demo: board?.me ?? null,
    badges: computeBadges(stats),
    recent: preds.slice(0, 20).map((p) => ({
      id: p.id,
      matchId: p.matchId,
      matchTitle: p.match.title,
      innings: p.innings,
      over: p.over,
      bucket: p.bucket,
      createdAt: p.createdAt,
      result: p.score ? { actualRuns: p.score.actualRuns, actualBucket: p.score.actualBucket, points: p.score.points, correct: p.score.correct } : null,
    })),
  };
}
