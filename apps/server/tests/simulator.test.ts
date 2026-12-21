import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { acquireOrRenew, release } from '../src/lib/lock';
import { prisma } from '../src/lib/prisma';
import { loadMatchState } from '../src/services/matchData';
import { recordNextBall, restartDemo, simulator } from '../src/services/simulator';
import { boot, bowl, connectWs, resetData, shutdown, sleep } from './helpers';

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
