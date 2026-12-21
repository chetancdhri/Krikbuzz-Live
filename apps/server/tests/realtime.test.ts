import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient } from 'socket.io-client';
import { prisma } from '../src/lib/prisma';
import { api, boot, bowl, connectWs, resetData, server, shutdown, sleep, type WsClient } from './helpers';

beforeAll(boot);
afterAll(shutdown);
beforeEach(() => resetData());

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

describe('real-time delivery', () => {
  it('broadcasts each ball to a connected client with the required shape', async () => {
    const c = await connectWs('matchId=demo');
    await sleep(100);
    await bowl(3);
    await c.waitFor((m) => m.filter((x) => x.type === 'ball').length === 3);
    const b = c.balls()[0];
    expect(b).toMatchObject({ type: 'ball', seq: 1, matchId: 'demo', innings: 1, over: 0, ball: 1 });
    expect(typeof b.runs).toBe('number');
    expect(typeof b.wicket).toBe('boolean');
    expect(typeof b.extras).toBe('number');
    expect(typeof b.legalDelivery).toBe('boolean');
    expect(new Date(b.timestamp).toISOString()).toBe(b.timestamp);
    // default native stream carries only ball frames
    expect(c.messages.every((m) => m.type === 'ball')).toBe(true);
    c.close();
  });

  it('delivers balls in strictly increasing seq order', async () => {
    const c = await connectWs('matchId=demo&since=0');
    await sleep(50);
    await bowl(25);
    await c.waitFor((m) => m.length >= 25);
    expect(c.seqs()).toEqual(range(1, 25));
    c.close();
  });

  it('replays missed balls after reconnect, then continues live', async () => {
    const a = await connectWs('matchId=demo&since=0');
    await sleep(50);
    await bowl(5);
    await a.waitFor((m) => m.length === 5);
    const last = a.seqs().at(-1)!;
    a.close(); // network drop
    await bowl(7); // seq 6..12 happen while offline
    const b = await connectWs(`matchId=demo&since=${last}`);
    await b.waitFor((m) => m.length === 7);
    expect(b.seqs()).toEqual(range(6, 12));
    await bowl(3);
    await b.waitFor((m) => m.length === 10);
    expect(b.seqs()).toEqual(range(6, 15));
    b.close();
  });

  it('REST GET /balls?since returns the same missed balls ascending', async () => {
    await bowl(10);
    const res = await api().get('/api/matches/demo/balls?since=4');
    expect(res.status).toBe(200);
    expect(res.body.balls.map((b: { seq: number }) => b.seq)).toEqual(range(5, 10));
    expect(res.body.balls[0].type).toBe('ball');
  });

  it('never sends a duplicate (since in the past while live events flow)', async () => {
    await bowl(10);
    const c = await connectWs('matchId=demo&since=3');
    await bowl(10);
    await c.waitFor((m) => m.length >= 17);
    await sleep(200);
    expect(c.seqs()).toEqual(range(4, 20));
    expect(new Set(c.seqs()).size).toBe(c.seqs().length);
    c.close();
  });

  it('race: clients connecting with replay while balls are generated concurrently get every seq exactly once, in order', async () => {
    await bowl(15);
    let generating = true;
    const gen = (async () => {
      while (generating) await bowl(1);
    })();
    const clients: Array<{ since: number; c: WsClient }> = [];
    for (let i = 0; i < 12; i++) {
      const since = Math.floor(Math.random() * 15);
      clients.push({ since, c: await connectWs(`matchId=demo&since=${since}`) });
      await sleep(15);
    }
    await sleep(500);
    generating = false;
    await gen;
    const { lastSeq } = (await prisma.match.findUnique({ where: { id: 'demo' } }))!;
    for (const { since, c } of clients) {
      await c.waitFor((m) => m.at(-1)?.seq === lastSeq);
      expect(c.seqs()).toEqual(range(since + 1, lastSeq));
      c.close();
    }
  });

  it('every one of 50 concurrent clients receives every ball', async () => {
    const clients = await Promise.all(Array.from({ length: 50 }, () => connectWs('matchId=demo')));
    await sleep(200);
    await bowl(12);
    await Promise.all(clients.map((c) => c.waitFor((m) => m.length === 12)));
    for (const c of clients) {
      expect(c.seqs()).toEqual(range(1, 12));
      c.close();
    }
  });

  it('events=all adds score_update, wicket_alert etc. alongside balls', async () => {
    const c = await connectWs('matchId=demo&events=all');
    await c.waitFor((m) => m.some((x) => x.type === 'replay_complete'));
    await bowl(2);
    await c.waitFor((m) => m.filter((x) => x.type === 'score_update').length >= 3);
    const su = c.messages.filter((m) => m.type === 'score_update').at(-1);
    expect(su.scoreboard).toMatchObject({ matchId: 'demo', lastSeq: 2 });
    c.close();
  });

  it('rejects unknown matches', async () => {
    const c = await connectWs('matchId=nope');
    const code = await new Promise<number>((r) => c.ws.on('close', (code) => r(code)));
    expect(code).toBe(4404);
  });

  it('Socket.IO clients subscribe with since and receive replay + live events', async () => {
    await bowl(4);
    const sock = ioClient(server.url, { transports: ['websocket'], query: { matchId: 'demo', since: '2' } });
    const seqs: number[] = [];
    const types = new Set<string>();
    sock.on('ball', (b: { seq: number }) => seqs.push(b.seq));
    sock.onAny((t) => types.add(t));
    await new Promise<void>((r) => sock.on('replay_complete', () => r()));
    await bowl(2);
    const deadline = Date.now() + 5000;
    while (seqs.length < 4 && Date.now() < deadline) await sleep(20);
    expect(seqs).toEqual([3, 4, 5, 6]);
    expect(types.has('score_update')).toBe(true);
    sock.disconnect();
  });
});
