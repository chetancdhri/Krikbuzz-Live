/**
 * Key moments (milestones), fan profile badges, and the OpenAPI docs.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyDelivery, createInitialState, currentInnings } from '../src/cricket/engine';
import { keyMoments } from '../src/cricket/milestones';
import type { DeliveryRecord, MatchConfig, MatchState, SequencedDelivery } from '../src/cricket/types';
import { openapi } from '../src/openapi';
import { bestStreak, computeBadges } from '../src/services/profile';
import { prisma } from '../src/lib/prisma';
import { api, boot, bowl, resetData, shutdown, signup } from './helpers';

function team(id: string) {
  return {
    id,
    name: id.toUpperCase() + ' XI',
    shortName: id.toUpperCase(),
    color: '#fff',
    players: Array.from({ length: 11 }, (_, i) => ({
      id: `${id}${i + 1}`,
      name: `${id.toUpperCase()} Player ${i + 1}`,
      role: i === 4 ? 'WK' : i >= 6 ? 'BOWL' : 'BAT',
      battingOrder: i + 1,
      bowlingRank: i >= 5 ? 11 - i : null,
    })),
  };
}
const cfg: MatchConfig = { matchId: 't', oversPerInnings: 20, inningsOrder: ['a', 'b'], teams: { a: team('a'), b: team('b') } };

/** Plays deliveries one by one, filling in striker/bowler/over from the running state. */
function scenario() {
  let state: MatchState = createInitialState(cfg);
  const balls: SequencedDelivery[] = [];
  const play = (over: Partial<DeliveryRecord> = {}) => {
    const inn = currentInnings(state);
    const base = {
      innings: inn.number,
      over: Math.floor(inn.legalBalls / 6),
      ball: inn.ballsInCurrentOver + 1,
      strikerId: inn.strikerId!,
      nonStrikerId: inn.nonStrikerId!,
      bowlerId: inn.currentBowlerId ?? (inn.lastOverBowlerId === 'b11' ? 'b10' : 'b11'),
      batRuns: 0,
      extraType: 'NONE' as const,
      extraRuns: 0,
      isBoundary: false,
      isSix: false,
      isWicket: false,
      dismissalType: null,
      dismissedPlayerId: null,
      fielderId: null,
      ...over,
    };
    const d: SequencedDelivery = { ...base, legalDelivery: base.extraType !== 'WIDE' && base.extraType !== 'NO_BALL', totalRuns: base.batRuns + base.extraRuns, seq: state.lastSeq + 1 };
    state = applyDelivery(state, cfg, d);
    balls.push(d);
    return d;
  };
  const four = () => play({ batRuns: 4, isBoundary: true });
  const bowled = () => play({ isWicket: true, dismissalType: 'BOWLED', dismissedPlayerId: currentInnings(state).strikerId });
  return { play, four, bowled, balls, moments: () => keyMoments(cfg, balls) };
}

describe('key moments', () => {
  it('detects a fifty on the ball it is reached, plus partnership, team and big-over milestones', () => {
    const s = scenario();
    // a1 faces overs 1 and 3 (24 runs each = 48), a2 faces overs 2 and 4; a1 reaches 52 on the first ball of over 5
    for (let i = 0; i < 25; i++) s.four();
    const m = s.moments();
    const fifty = m.filter((x) => x.type === 'FIFTY');
    expect(fifty).toHaveLength(1);
    expect(fifty[0].playerIds).toEqual(['a1']);
    expect(fifty[0].seq).toBe(25);
    expect(fifty[0].celebrate).toBe(true);
    expect(fifty[0].text).toContain('52 off 13 balls');
    // team 50 on ball 13 (52 runs), 100 on ball 25
    expect(m.filter((x) => x.type === 'TEAM').map((x) => x.seq)).toEqual([13, 25]);
    expect(m.filter((x) => x.type === 'PARTNERSHIP').map((x) => x.seq)).toEqual([13, 25]);
    // each completed over went for 24
    expect(m.filter((x) => x.type === 'BIG_OVER').map((x) => x.seq)).toEqual([6, 12, 18, 24]);
  });

  it('records a hat-trick across a wide, but not when a legal dot ball breaks it', () => {
    const a = scenario();
    a.bowled();
    a.bowled();
    a.play({ extraType: 'WIDE', extraRuns: 1 });
    a.bowled();
    const hat = a.moments().filter((x) => x.type === 'HAT_TRICK');
    expect(hat).toHaveLength(1);
    expect(hat[0].playerIds).toEqual(['b11']);
    expect(a.moments().filter((x) => x.type === 'WICKET')).toHaveLength(3);

    const b = scenario();
    b.bowled();
    b.bowled();
    b.play();
    b.bowled();
    expect(b.moments().filter((x) => x.type === 'HAT_TRICK')).toHaveLength(0);
  });

  it('does not credit a run out towards a hat-trick', () => {
    const s = scenario();
    s.bowled();
    s.bowled();
    s.play({ isWicket: true, dismissalType: 'RUN_OUT', dismissedPlayerId: 'a4' });
    expect(s.moments().filter((x) => x.type === 'HAT_TRICK')).toHaveLength(0);
  });
});

describe('profile badges', () => {
  it('computes the longest correct streak', () => {
    expect(bestStreak([])).toBe(0);
    expect(bestStreak([true, true, false, true, true, true, false])).toBe(3);
  });

  it('marks badges earned only once their target is met, with capped progress', () => {
    const badges = computeBadges({ predictions: 12, scored: 10, correct: 2, points: 61, bestStreak: 2, chatMessages: 0, matchesPlayed: 1, demoRank: 2 });
    const by = Object.fromEntries(badges.map((b) => [b.id, b]));
    expect(by['first-call'].earned).toBe(true);
    expect(by['half-century'].earned).toBe(true);
    expect(by.century).toMatchObject({ earned: false, progress: 61, target: 100 });
    expect(by['hot-streak']).toMatchObject({ earned: false, progress: 2 });
    expect(by.regular).toMatchObject({ earned: true, progress: 10 });
    expect(by.podium.earned).toBe(true);
    expect(by.voice.earned).toBe(false);
  });
});

describe('API: moments, profile, docs', () => {
  beforeAll(boot);
  afterAll(shutdown);
  beforeEach(() => resetData());

  it('GET /api/matches/:id/moments returns moments derived from stored balls', async () => {
    await bowl(12);
    const res = await api().get('/api/matches/demo/moments');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.moments)).toBe(true);
    const maxSeq = (await prisma.ball.aggregate({ where: { matchId: 'demo' }, _max: { seq: true } }))._max.seq ?? 0;
    for (const m of res.body.moments) expect(m.seq).toBeLessThanOrEqual(maxSeq);
    expect((await api().get('/api/matches/nope/moments')).status).toBe(404);
  });

  it('GET /api/me/profile needs a login and reflects stored predictions', async () => {
    expect((await api().get('/api/me/profile')).status).toBe(401);
    const fan = await signup('Profile Fan');
    const empty = await api().get('/api/me/profile').set('authorization', `Bearer ${fan.token}`);
    expect(empty.status).toBe(200);
    expect(empty.body.stats).toMatchObject({ predictions: 0, points: 0, accuracy: 0 });
    expect(empty.body.badges.every((b: { earned: boolean }) => !b.earned)).toBe(true);

    const p = await api().post('/api/matches/demo/predictions').set('authorization', `Bearer ${fan.token}`).send({ innings: 1, over: 0, bucket: '6-10' });
    expect(p.status).toBe(201);
    const after = await api().get('/api/me/profile').set('authorization', `Bearer ${fan.token}`);
    expect(after.body.stats.predictions).toBe(1);
    expect(after.body.recent[0]).toMatchObject({ matchId: 'demo', over: 0, bucket: '6-10', result: null });
    expect(after.body.badges.find((b: { id: string }) => b.id === 'first-call').earned).toBe(true);
    expect(after.body.user.email).toBe(fan.email);
    expect(after.body.user.passwordHash).toBeUndefined();
  });

  it('serves the OpenAPI spec and Swagger UI, and the spec lists every API route', async () => {
    const spec = await api().get('/api/openapi.json');
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe('3.1.0');
    const docs = await api().get('/api/docs');
    expect(docs.status).toBe(200);
    expect(docs.text).toContain('swagger-ui-bundle.js');
    expect((await api().get('/api/docs/swagger-ui-bundle.js')).status).toBe(200);

    const documented = new Set(Object.keys(openapi.paths).map((p) => p.replace(/\{(\w+)\}/g, ':$1')));
    const routes = [
      '/api/health', '/api/auth/signup', '/api/auth/login', '/api/auth/me', '/api/me/profile', '/api/feed',
      '/api/matches', '/api/matches/:id', '/api/matches/:id/balls', '/api/matches/:id/moments', '/api/matches/:id/stats',
      '/api/matches/:id/leaderboard', '/api/matches/:id/predictions', '/api/matches/:id/chat', '/api/matches/:id/poll', '/api/matches/:id/ask',
      '/api/matches/:id/ask/suggestions', '/api/matches/:id/simulate',
      ...['overview', 'metrics', 'balls', 'predictions', 'moderation', 'commentary-failures', 'audit'].map((p) => `/api/admin/${p}`),
    ];
    for (const r of routes) expect(documented, r).toContain(r);
  });
});
