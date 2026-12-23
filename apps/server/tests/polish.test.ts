/**
 * All-time leaderboard scope and the home page's trending discussion.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createMatch } from '../src/services/simulator';
import { api, boot, resetData, shutdown, signup } from './helpers';

async function scored(userId: string, matchId: string, over: number, points: number) {
  const p = await prisma.prediction.create({ data: { userId, matchId, innings: 1, over, bucket: '6-10' } });
  await prisma.predictionScore.create({ data: { predictionId: p.id, userId, matchId, actualRuns: 8, actualBucket: '6-10', points, correct: points === 10 } });
}

describe('API: leaderboard scope', () => {
  beforeAll(boot);
  afterAll(shutdown);
  beforeEach(async () => {
    await resetData();
    await prisma.$transaction((tx) =>
      createMatch(tx, {
        id: 'old-edition', title: 'Old demo', venue: 'Test Oval', oversPerInnings: 20, homeTeamId: 'mum', awayTeamId: 'che',
        battingFirstId: 'mum', tossWinnerId: 'mum', status: 'COMPLETED', simStatus: 'STOPPED', isDemo: false, rngSeed: 1, startTime: new Date(),
      }),
    );
  });

  it('defaults to this match and ranks every match with scope=all', async () => {
    const a = await signup('Veteran');
    const b = await signup('Newcomer');
    await scored(a.user.id, 'old-edition', 0, 10);
    await scored(a.user.id, 'old-edition', 1, 10);
    await scored(b.user.id, 'demo', 0, 3);

    const match = await api().get('/api/matches/demo/leaderboard');
    expect(match.status).toBe(200);
    expect(match.body.scope).toBe('match');
    expect(match.body.leaderboard.map((r: { name: string }) => r.name)).toEqual(['Newcomer']);

    const all = await api().get('/api/matches/demo/leaderboard?scope=all').set({ authorization: `Bearer ${b.token}` });
    expect(all.body.scope).toBe('all');
    expect(all.body.total).toBe(2);
    expect(all.body.leaderboard.map((r: { name: string; points: number }) => [r.name, r.points])).toEqual([['Veteran', 20], ['Newcomer', 3]]);
    expect(all.body.me).toMatchObject({ rank: 2, points: 3 });

    expect((await api().get('/api/matches/demo/leaderboard?scope=season')).status).toBe(400);
  });
});

describe('API: trending fan discussion', () => {
  beforeAll(boot);
  afterAll(shutdown);
  beforeEach(() => resetData());

  it('shows one recent message per fan and drops messages older than a day', async () => {
    const a = await signup('Chatty');
    const b = await signup('Quiet');
    const base = Date.now();
    for (let i = 0; i < 4; i++) {
      await prisma.chatMessage.create({ data: { matchId: 'demo', userId: a.user.id, text: `chatty ${i}`, status: 'APPROVED', createdAt: new Date(base - (10 - i) * 1000) } });
    }
    await prisma.chatMessage.create({ data: { matchId: 'demo', userId: b.user.id, text: 'quiet one', status: 'APPROVED', createdAt: new Date(base - 20_000) } });
    await prisma.chatMessage.create({ data: { matchId: 'demo', userId: b.user.id, text: 'stale', status: 'APPROVED', createdAt: new Date(base - 2 * 24 * 3600 * 1000) } });
    await prisma.chatMessage.create({ data: { matchId: 'demo', userId: b.user.id, text: 'blocked', status: 'BLOCKED', createdAt: new Date(base) } });

    const res = await api().get('/api/feed');
    expect(res.status).toBe(200);
    expect(res.body.trending.messages.map((m: { text: string }) => m.text)).toEqual(['chatty 3', 'quiet one']);
  });
});
