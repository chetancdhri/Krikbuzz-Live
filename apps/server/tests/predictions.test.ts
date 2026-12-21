import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { loadMatchState } from '../src/services/matchData';
import { scoreOver } from '../src/services/predictions';
import { api, boot, bowl, resetData, shutdown, signup, waitUntil } from './helpers';

beforeAll(boot);
afterAll(shutdown);
beforeEach(() => resetData());

const predict = (token: string, body: object) => api().post('/api/matches/demo/predictions').set('Authorization', `Bearer ${token}`).send(body);

async function bowlUntilOverComplete(over: number) {
  for (;;) {
    const { state } = await loadMatchState('demo');
    const o = state.innings[0].overs.find((x) => x.over === over);
    if (o?.complete) return o.runs;
    await bowl(1);
  }
}

describe('predictions', () => {
  it('accepts a valid prediction for an over that has not started', async () => {
    const { token } = await signup();
    const res = await predict(token, { innings: 1, over: 0, bucket: '6-10' });
    expect(res.status).toBe(201);
    expect(res.body.prediction).toMatchObject({ innings: 1, over: 0, bucket: '6-10' });
    expect(await prisma.prediction.count()).toBe(1);
  });

  it('requires authentication', async () => {
    expect((await api().post('/api/matches/demo/predictions').send({ innings: 1, over: 0, bucket: '0-5' })).status).toBe(401);
  });

  it('rejects an invalid bucket with 400', async () => {
    const { token } = await signup();
    const res = await predict(token, { innings: 1, over: 0, bucket: '7-9' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a duplicate prediction for the same innings+over with 409', async () => {
    const { token } = await signup();
    expect((await predict(token, { innings: 1, over: 2, bucket: '0-5' })).status).toBe(201);
    const dup = await predict(token, { innings: 1, over: 2, bucket: '11+' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_PREDICTION');
    expect(await prisma.prediction.count()).toBe(1);
  });

  it('locks predictions as soon as the over starts (first delivery)', async () => {
    const { token } = await signup();
    await bowl(1); // over 0 has started
    const res = await predict(token, { innings: 1, over: 0, bucket: '0-5' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PREDICTION_LOCKED');
    // the next over is still open
    expect((await predict(token, { innings: 1, over: 1, bucket: '0-5' })).status).toBe(201);
  });

  it('concurrent duplicate submissions produce exactly one prediction', async () => {
    const { token } = await signup();
    const results = await Promise.all(Array.from({ length: 6 }, () => predict(token, { innings: 1, over: 3, bucket: '6-10' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
  });

  it('scores correct (10), adjacent (3) and incorrect (0) after the over, exactly once, and updates the leaderboard', async () => {
    const a = await signup('Alice');
    const b = await signup('Bob');
    const c = await signup('Carol');
    // decide buckets after bowling deterministically is impossible, so predict every bucket and check against the actual runs
    await predict(a.token, { innings: 1, over: 0, bucket: '0-5' });
    await predict(b.token, { innings: 1, over: 0, bucket: '6-10' });
    await predict(c.token, { innings: 1, over: 0, bucket: '11+' });
    const runs = await bowlUntilOverComplete(0);
    await waitUntil(async () => (await prisma.predictionScore.count()) === 3);
    const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
    const expected = [0, 1, 2].map((i) => (i === actual ? 10 : Math.abs(i - actual) === 1 ? 3 : 0));
    const scores = await prisma.predictionScore.findMany({ include: { prediction: true } });
    const byBucket = Object.fromEntries(scores.map((s) => [s.prediction.bucket, s.points]));
    expect([byBucket['0-5'], byBucket['6-10'], byBucket['11+']]).toEqual(expected);
    expect(scores.every((s) => s.actualRuns === runs)).toBe(true);

    // re-running scoring is a no-op (no duplicate scoring)
    expect(await scoreOver('demo', 1, 0, runs)).toBe(0);
    expect(await prisma.predictionScore.count()).toBe(3);

    const lb = await api().get('/api/matches/demo/leaderboard').set('Authorization', `Bearer ${a.token}`);
    expect(lb.status).toBe(200);
    expect(lb.body.leaderboard).toHaveLength(3);
    expect(lb.body.leaderboard[0].points).toBe(10);
    expect(lb.body.leaderboard[0]).toMatchObject({ rank: 1, correct: 1, total: 1, accuracy: 100 });
    const pts = lb.body.leaderboard.map((r: { points: number }) => r.points);
    expect(pts).toEqual([...pts].sort((x: number, y: number) => y - x));
    expect(lb.body.me.userId).toBe(a.user.id);
  });

  it('leaderboard paginates with stable tie-breaking', async () => {
    const users = [];
    for (let i = 0; i < 5; i++) users.push(await signup(`Tie ${i}`));
    for (const u of users) await predict(u.token, { innings: 1, over: 0, bucket: '6-10' });
    const p1 = await api().get('/api/matches/demo/leaderboard?page=1&pageSize=2');
    const p2 = await api().get('/api/matches/demo/leaderboard?page=2&pageSize=2');
    const p3 = await api().get('/api/matches/demo/leaderboard?page=3&pageSize=2');
    const ids = [...p1.body.leaderboard, ...p2.body.leaderboard, ...p3.body.leaderboard].map((r: { userId: string }) => r.userId);
    expect(new Set(ids).size).toBe(5);
    expect(ids).toEqual(users.map((u) => u.user.id)); // tie → earliest first prediction wins
    expect(p1.body.totalPages).toBe(3);
  });
});
