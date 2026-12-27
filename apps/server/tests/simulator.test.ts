import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { acquireOrRenew, release } from '../src/lib/lock';
import { prisma } from '../src/lib/prisma';
import { loadMatchState } from '../src/services/matchData';
import { hub } from '../src/realtime/hub';
import { recordNextBall, restartDemo, simulator } from '../src/services/simulator';
import { api, boot, bowl, connectWs, resetData, shutdown, sleep } from './helpers';

beforeAll(boot);
afterAll(shutdown);
beforeEach(() => resetData());

describe('simulator', () => {
  it('concurrent writers (e.g. two instances) never create duplicate or skipped seqs', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => recordNextBall('demo', { force: true })));
    const seqs = results.map((r) => r!.delivery.seq).sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    const rows = await prisma.ball.findMany({ where: { matchId: 'demo' }, orderBy: { seq: 'asc' } });
    expect(rows.map((r) => r.seq)).toEqual(seqs);
  });

  it('persisted balls rebuild exactly the scoreboard (Ball table is the source of truth)', async () => {
    await bowl(60);
    const inn = (await prisma.innings.findFirst({ where: { matchId: 'demo', number: 1 } }))!;
    const { state } = await loadMatchState('demo');
    expect(state.innings[0].runs).toBe(inn.runs);
    expect(state.innings[0].wickets).toBe(inn.wickets);
    expect(state.innings[0].legalBalls).toBe(inn.legalBalls);
    const legal = await prisma.ball.count({ where: { matchId: 'demo', innings: 1, legalDelivery: true } });
    expect(inn.legalBalls).toBe(legal);
    const sum = await prisma.ball.aggregate({ where: { matchId: 'demo', innings: 1 }, _sum: { totalRuns: true } });
    expect(inn.runs).toBe(sum._sum.totalRuns);
  });

  it('plays a full match: innings transition, target, result, never exceeding the overs', async () => {
    await resetData({ overs: 3 });
    let n = 0;
    while (await recordNextBall('demo', { force: true, skipJobs: true })) n++;
    const m = (await prisma.match.findUnique({ where: { id: 'demo' }, include: { innings: { orderBy: { number: 'asc' } } } }))!;
    expect(m.status).toBe('COMPLETED');
    expect(m.result).toBeTruthy();
    expect(m.innings).toHaveLength(2);
    expect(m.innings[1].target).toBe(m.innings[0].runs + 1);
    for (const i of m.innings) expect(i.legalBalls).toBeLessThanOrEqual(18);
    expect(m.lastSeq).toBe(n);
    expect(await recordNextBall('demo', { force: true })).toBeNull();
  });

  it('demo restart archives the match and keeps seq strictly increasing', async () => {
    await resetData({ overs: 1 });
    while (await recordNextBall('demo', { force: true, skipJobs: true }));
    const old = (await prisma.match.findUnique({ where: { id: 'demo' } }))!;
    const fresh = await restartDemo('auto');
    expect(fresh!.edition).toBe(old.edition + 1);
    expect(fresh!.lastSeq).toBe(old.lastSeq);
    const archived = await prisma.match.findMany({ where: { id: { startsWith: 'demo-e1-' } } });
    expect(archived).toHaveLength(1);
    expect(await prisma.ball.count({ where: { matchId: archived[0].id } })).toBe(old.lastSeq);
    const c = await connectWs(`matchId=demo&since=${old.lastSeq}`);
    await sleep(100);
    await bowl(2);
    await c.waitFor((m) => m.length === 2);
    expect(c.seqs()).toEqual([old.lastSeq + 1, old.lastSeq + 2]);
    c.close();
  });

  it('the tick that restarts the demo also bowls, so the feed never pauses', async () => {
    await resetData({ overs: 1 });
    while (await recordNextBall('demo', { force: true, skipJobs: true }));
    const old = await prisma.match.update({ where: { id: 'demo' }, data: { simStatus: 'RUNNING', completedAt: new Date(Date.now() - 2500) } });
    await simulator.tick();
    const fresh = (await prisma.match.findUnique({ where: { id: 'demo' } }))!;
    expect(fresh.edition).toBe(old.edition + 1);
    expect(fresh.lastSeq).toBe(old.lastSeq + 1);
  });

  it('a fan offline across a demo restart still gets every missed ball, in order', async () => {
    await resetData({ overs: 1 });
    while (await recordNextBall('demo', { force: true, skipJobs: true }));
    const old = (await prisma.match.findUnique({ where: { id: 'demo' } }))!;
    const since = old.lastSeq - 3; // last seen 3 balls before the old edition ended
    await restartDemo('auto');
    await bowl(2);
    const want = [since + 1, since + 2, since + 3, old.lastSeq + 1, old.lastSeq + 2];

    // WebSocket reconnect replay
    const c = await connectWs(`matchId=demo&since=${since}`);
    await c.waitFor((m) => m.filter((x) => x.type === 'ball').length >= 5);
    expect(c.seqs()).toEqual(want);
    expect(c.balls().every((b) => b.matchId === 'demo')).toBe(true);
    c.close();

    // REST catch-up gives the same
    const res = await api().get(`/api/matches/demo/balls?since=${since}`);
    expect(res.body.balls.map((b: { seq: number }) => b.seq)).toEqual(want);

    // a brand-new viewer (since=0) only sees the current edition
    const fresh = await api().get('/api/matches/demo/balls?since=0');
    expect(fresh.body.balls.map((b: { seq: number }) => b.seq)).toEqual([old.lastSeq + 1, old.lastSeq + 2]);
  });

  it('a fan many matches behind gets every ball: no archived match is skipped', async () => {
    await resetData({ overs: 1 });
    for (let i = 0; i < 6; i++) {
      while (await recordNextBall('demo', { force: true, skipJobs: true }));
      await restartDemo('auto');
    }
    await bowl(2);
    const { lastSeq } = (await prisma.match.findUnique({ where: { id: 'demo' } }))!;
    const want = Array.from({ length: lastSeq - 2 }, (_, i) => i + 3);

    const c = await connectWs('matchId=demo&since=2');
    await c.waitFor((m) => m.length >= want.length);
    expect(c.seqs()).toEqual(want);

    // REST, in small pages that cross match boundaries
    const got: number[] = [];
    for (let since = 2, more = true; more; since = got[got.length - 1]) {
      const { body } = await api().get(`/api/matches/demo/balls?since=${since}&limit=10`);
      got.push(...body.balls.map((b: { seq: number }) => b.seq));
      more = body.hasMore;
    }
    expect(got).toEqual(want);

    // the match is archived while another replay is running: still nothing missed
    while (await recordNextBall('demo', { force: true, skipJobs: true }));
    const [d] = await Promise.all([connectWs('matchId=demo&since=2'), restartDemo('auto')]);
    await bowl(1);
    const end = (await prisma.match.findUnique({ where: { id: 'demo' } }))!.lastSeq;
    await d.waitFor((m) => m.length >= end - 2);
    expect(d.seqs()).toEqual(Array.from({ length: end - 2 }, (_, i) => i + 3));
    c.close();
    d.close();
  });

  it('a long replay waits for a slow client instead of filling memory', async () => {
    await resetData();
    await bowl(5);
    let backlog = 5 * 1024 * 1024;
    const seqs: unknown[] = [];
    const conn = hub.create({ matchId: 'demo', transport: 'native', wantsAll: false, send: (e) => void seqs.push(e.seq), close: () => {}, backlog: () => backlog });
    const done = hub.register(conn, 0);
    await new Promise((r) => setTimeout(r, 200));
    expect(seqs).toEqual([]);
    backlog = 0;
    await done;
    expect(seqs).toEqual([1, 2, 3, 4, 5]);
    hub.unregister(conn);
  });

  it('leader lease: only one owner at a time', async () => {
    expect(await acquireOrRenew('krik-test:lock:x', 'a', 2000)).toBe(true);
    expect(await acquireOrRenew('krik-test:lock:x', 'b', 2000)).toBe(false);
    expect(await acquireOrRenew('krik-test:lock:x', 'a', 2000)).toBe(true); // renew
    await release('krik-test:lock:x', 'a');
    expect(await acquireOrRenew('krik-test:lock:x', 'b', 2000)).toBe(true);
  });

  it('the running loop produces at least one ball every 3 seconds', async () => {
    await prisma.match.update({ where: { id: 'demo' }, data: { simStatus: 'RUNNING' } });
    simulator.start();
    await sleep(3100);
    await simulator.stop();
    const m = (await prisma.match.findUnique({ where: { id: 'demo' } }))!;
    expect(m.lastSeq).toBeGreaterThanOrEqual(3); // SIM_INTERVAL_MS=200 in tests → many balls
  });
});
