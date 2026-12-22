/**
 * Fan poll ("who will win?"): one vote per fan, switchable, closed when the
 * match ends, totals pushed to the match room in realtime.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient } from 'socket.io-client';
import { prisma } from '../src/lib/prisma';
import { percentages } from '../src/services/poll';
import { api, boot, resetData, server, shutdown, signup } from './helpers';

describe('poll percentages', () => {
  it('always add up to 100 and handle no votes', () => {
    expect(percentages([0, 0])).toEqual([0, 0]);
    expect(percentages([1, 2])).toEqual([33, 67]);
    expect(percentages([1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(percentages([5, 0])).toEqual([100, 0]);
  });
});

describe('API: fan poll', () => {
  beforeAll(boot);
  afterAll(shutdown);
  beforeEach(() => resetData());

  const auth = (t: string) => ({ authorization: `Bearer ${t}` });

  it('lists both teams with zero votes and needs a login to vote', async () => {
    const res = await api().get('/api/matches/demo/poll');
    expect(res.status).toBe(200);
    expect(res.body.poll).toMatchObject({ id: 'winner', open: true, total: 0, mine: null });
    expect(res.body.poll.options.map((o: { id: string }) => o.id)).toEqual(['mum', 'che']);
    expect((await api().post('/api/matches/demo/poll').send({ choice: 'mum' })).status).toBe(401);
    expect((await api().get('/api/matches/nope/poll')).status).toBe(404);
  });

  it('stores one vote per fan, lets them switch, and rejects other teams', async () => {
    const a = await signup('Poll A');
    const b = await signup('Poll B');
    const v1 = await api().post('/api/matches/demo/poll').set(auth(a.token)).send({ choice: 'mum' });
    expect(v1.status).toBe(200);
    expect(v1.body.poll).toMatchObject({ total: 1, mine: 'mum' });
    await api().post('/api/matches/demo/poll').set(auth(b.token)).send({ choice: 'che' });
    const sw = await api().post('/api/matches/demo/poll').set(auth(a.token)).send({ choice: 'che' });
    expect(sw.body.poll.total).toBe(2);
    expect(sw.body.poll.options.find((o: { id: string }) => o.id === 'che')).toMatchObject({ votes: 2, pct: 100 });
    expect(await prisma.pollVote.count({ where: { matchId: 'demo' } })).toBe(2);

    expect((await api().post('/api/matches/demo/poll').set(auth(a.token)).send({ choice: 'xyz' })).status).toBe(400);
    expect((await api().post('/api/matches/demo/poll').set(auth(a.token)).send({ choice: 'mum', extra: 1 })).status).toBe(400);
    const mine = await api().get('/api/matches/demo/poll').set(auth(b.token));
    expect(mine.body.poll.mine).toBe('che');
  });

  it('closes voting once the match is completed', async () => {
    const a = await signup('Poll Late');
    await prisma.match.update({ where: { id: 'demo' }, data: { status: 'COMPLETED' } });
    const res = await api().post('/api/matches/demo/poll').set(auth(a.token)).send({ choice: 'mum' });
    expect(res.status).toBe(409);
    expect((await api().get('/api/matches/demo/poll')).body.poll.open).toBe(false);
  });

  it('pushes poll_update to everyone in the match room without the voter identity', async () => {
    const s = ioClient(server.url, { transports: ['websocket'], query: { matchId: 'demo', since: '0' } });
    await new Promise<void>((r) => s.on('replay_complete', () => r()));
    const got = new Promise<Record<string, any>>((r) => s.on('poll_update', (e) => r(e)));
    const a = await signup('Poll Live');
    await api().post('/api/matches/demo/poll').set(auth(a.token)).send({ choice: 'mum' });
    const e = await got;
    expect(e.matchId).toBe('demo');
    expect(e.poll.total).toBe(1);
    expect(e.poll.mine).toBeUndefined();
    s.close();
  });
});
