/**
 * Shot tracking (field view / wagon wheel data) and live fan reactions.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { shotFor, shotRegion, shotRngFor } from '../src/cricket/generator';
import type { DeliveryRecord } from '../src/cricket/types';
import { prisma } from '../src/lib/prisma';
import { api, boot, bowl, resetData, server, shutdown, sleep } from './helpers';

const base: DeliveryRecord = {
  innings: 1, over: 0, ball: 1, legalDelivery: true, strikerId: 's', nonStrikerId: 'n', bowlerId: 'b',
  batRuns: 0, extraType: 'NONE', extraRuns: 0, totalRuns: 0, isBoundary: false, isSix: false,
  isWicket: false, dismissalType: null, dismissedPlayerId: null, fielderId: null,
};
const many = (d: Partial<DeliveryRecord>, n = 300) => Array.from({ length: n }, (_, i) => shotFor({ ...base, ...d }, shotRngFor(42, i + 1)));

describe('shot tracking', () => {
  it('a six clears the rope, a four reaches it exactly', () => {
    for (const s of many({ batRuns: 6, totalRuns: 6, isBoundary: true, isSix: true })) {
      expect(s.shotDistance).toBeGreaterThan(100);
      expect(s.shotAngle).toBeGreaterThanOrEqual(0);
      expect(s.shotAngle).toBeLessThan(360);
    }
    for (const s of many({ batRuns: 4, totalRuns: 4, isBoundary: true })) expect(s.shotDistance).toBe(100);
  });

  it('runs stay inside the rope and go further for more runs', () => {
    const avg = (runs: number) => {
      const s = many({ batRuns: runs, totalRuns: runs });
      for (const x of s) expect(x.shotDistance!).toBeLessThan(100);
      return s.reduce((t, x) => t + x.shotDistance!, 0) / s.length;
    };
    expect(avg(1)).toBeLessThan(avg(2));
    expect(avg(2)).toBeLessThan(avg(3));
  });

  it('no shot for wides, byes, leg byes, bowled, LBW and stumpings', () => {
    const none = { shotAngle: null, shotDistance: null };
    expect(shotFor({ ...base, extraType: 'WIDE', legalDelivery: false, extraRuns: 1, totalRuns: 1 }, shotRngFor(1, 1))).toEqual(none);
    expect(shotFor({ ...base, extraType: 'BYE', extraRuns: 2, totalRuns: 2 }, shotRngFor(1, 1))).toEqual(none);
    expect(shotFor({ ...base, extraType: 'LEG_BYE', extraRuns: 1, totalRuns: 1 }, shotRngFor(1, 1))).toEqual(none);
    for (const t of ['BOWLED', 'LBW', 'STUMPED', 'HIT_WICKET'] as const) {
      expect(shotFor({ ...base, isWicket: true, dismissalType: t, dismissedPlayerId: 's' }, shotRngFor(1, 1))).toEqual(none);
    }
    // a catch always has somewhere it went
    for (const s of many({ isWicket: true, dismissalType: 'CAUGHT', dismissedPlayerId: 's' }, 50)) expect(s.shotAngle).not.toBeNull();
  });

  it('is deterministic per match and ball', () => {
    const d = { ...base, batRuns: 2, totalRuns: 2 };
    expect(shotFor(d, shotRngFor(7, 99))).toEqual(shotFor(d, shotRngFor(7, 99)));
  });

  it('names fielding regions from the angle', () => {
    expect(shotRegion(0)).toBe('straight down the ground');
    expect(shotRegion(65)).toBe('through the covers');
    expect(shotRegion(300)).toBe('through midwicket');
    expect(shotRegion(-60)).toBe('through midwicket');
  });
});

beforeAll(boot);
afterAll(shutdown);

describe('shot data through the simulator', () => {
  beforeEach(() => resetData());

  it('persists shots with each ball and serves them in the ball feed', async () => {
    await bowl(60);
    const rows = await prisma.ball.findMany({ where: { matchId: 'demo' }, orderBy: { seq: 'asc' } });
    for (const b of rows) {
      if (b.isSix && b.extraType === 'NONE') expect(b.shotDistance).toBeGreaterThan(100);
      if (b.extraType === 'WIDE' || b.extraType === 'BYE' || b.extraType === 'LEG_BYE') expect(b.shotAngle).toBeNull();
      if (b.batRuns > 0) expect(b.shotAngle).not.toBeNull();
    }
    const res = await api().get('/api/matches/demo/balls?since=0');
    const hit = res.body.balls.find((b: { batRuns: number }) => b.batRuns > 0);
    expect(hit).toMatchObject({ shotAngle: expect.any(Number), shotDistance: expect.any(Number) });
  });
});

describe('fan reactions', () => {
  beforeEach(() => resetData());

  const join = async () => {
    const s = ioClient(server.url, { transports: ['websocket'], query: { matchId: 'demo', since: '0' } });
    await new Promise<void>((r) => s.on('replay_complete', () => r()));
    return s;
  };
  const collect = (s: Socket) => {
    const got: string[] = [];
    s.on('reaction', (e: { emoji: string; matchId: string }) => {
      expect(e.matchId).toBe('demo');
      got.push(e.emoji);
    });
    return got;
  };

  it('broadcasts reactions to every fan in the match and counts them', async () => {
    const a = await join();
    const b = await join();
    const gotA = collect(a);
    const gotB = collect(b);
    a.emit('reaction', { emoji: 'fire' });
    a.emit('reaction', { emoji: 'clap' });
    const deadline = Date.now() + 3000;
    while ((gotA.length < 2 || gotB.length < 2) && Date.now() < deadline) await sleep(20);
    expect(gotA).toEqual(['fire', 'clap']);
    expect(gotB).toEqual(['fire', 'clap']);
    await sleep(100);
    const detail = await api().get('/api/matches/demo');
    expect(detail.body.reactions).toMatchObject({ fire: 1, clap: 1, six: 0 });
    a.disconnect();
    b.disconnect();
  });

  it('ignores anything outside the fixed reaction set', async () => {
    const a = await join();
    const got = collect(a);
    a.emit('reaction', { emoji: '<script>' });
    a.emit('reaction', { emoji: 'fire', extra: 'x'.repeat(10) });
    a.emit('reaction', 'fire');
    await sleep(400);
    expect(got).toEqual(['fire']);
    a.disconnect();
  });

  it('rate-limits each connection (burst of 5, then about 2 per second)', async () => {
    const a = await join();
    const got = collect(a);
    for (let i = 0; i < 20; i++) a.emit('reaction', { emoji: 'wow' });
    await sleep(500);
    expect(got.length).toBe(5);
    a.disconnect();
  });
});
