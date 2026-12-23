/** Home-page feed derived from stored match data (no fabricated news). */
import { Router } from 'express';
import { oversString } from '../cricket/engine';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../middleware';
import { loadMatchState } from '../services/matchData';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const updates: Array<{ id: string; kind: string; title: string; body: string; matchId: string; at: string }> = [];
    const demo = await prisma.match.findFirst({ where: { isDemo: true } });
    if (demo) {
      const { config, state } = await loadMatchState(demo);
      for (const inn of state.innings) {
        for (const b of inn.batting.filter((x) => x.runs >= 50)) {
          updates.push({ id: `ms-${inn.number}-${b.playerId}`, kind: 'milestone', title: `${b.runs >= 100 ? 'Century' : 'Fifty'} for ${b.name}`, body: `${b.name} has ${b.runs} off ${b.balls} for ${config.teams[inn.battingTeamId].name}.`, matchId: demo.id, at: new Date().toISOString() });
        }
      }
      const wickets = await prisma.wicket.findMany({ where: { matchId: demo.id }, orderBy: { createdAt: 'desc' }, take: 3, include: { ball: true } });
      for (const w of wickets) updates.push({ id: `wk-${w.id}`, kind: 'wicket', title: `Wicket at ${w.ball.over}.${w.ball.ball}`, body: w.ball.description, matchId: demo.id, at: w.createdAt.toISOString() });
    }
    const done = await prisma.match.findMany({ where: { status: 'COMPLETED' }, orderBy: { completedAt: 'desc' }, take: 4, include: { innings: { orderBy: { number: 'asc' } }, homeTeam: true, awayTeam: true } });
    for (const m of done) {
      const teams = { [m.homeTeam.id]: m.homeTeam.shortName, [m.awayTeam.id]: m.awayTeam.shortName };
      updates.push({
        id: `res-${m.id}`,
        kind: 'result',
        title: m.result ?? 'Result',
        body: m.innings.map((i) => `${teams[i.battingTeamId]} ${i.runs}/${i.wickets} (${oversString(i.legalBalls)})`).join(' · '),
        matchId: m.id,
        at: (m.completedAt ?? m.updatedAt).toISOString(),
      });
    }
    const since = new Date(Date.now() - 6 * 3600 * 1000);
    const hot = await prisma.chatMessage.groupBy({ by: ['matchId'], where: { status: 'APPROVED', createdAt: { gte: since } }, _count: { _all: true }, orderBy: { _count: { matchId: 'desc' } }, take: 3 });
    // Trending: recent approved messages, newest first, one per fan so a single chatty account can't fill the panel.
    const recent = await prisma.chatMessage.findMany({ where: { status: 'APPROVED', createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } }, orderBy: { createdAt: 'desc' }, take: 60, include: { user: { select: { name: true, role: true } } } });
    const seenUsers = new Set<string>();
    const latest = recent.filter((m) => !seenUsers.has(m.userId) && seenUsers.add(m.userId)).slice(0, 6);
    res.json({
      updates: updates.slice(0, 10),
      trending: {
        matches: hot.map((h) => ({ matchId: h.matchId, messages: h._count._all })),
        messages: latest.map((m) => ({ id: m.id, matchId: m.matchId, text: m.text, user: m.user.name, role: m.user.role, createdAt: m.createdAt.toISOString() })),
      },
    });
  }),
);

export default router;
