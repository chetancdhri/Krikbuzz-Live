import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { api, boot, connectWs, resetData, shutdown, signup } from './helpers';

beforeAll(boot);
afterAll(shutdown);
beforeEach(() => resetData());

const send = (token: string, text: unknown) => api().post('/api/matches/demo/chat').set('Authorization', `Bearer ${token}`).send({ text });

describe('fan chat', () => {
  it('posts a valid message, persists it and broadcasts it in real time', async () => {
    const { token, user } = await signup('Chatty');
    const ws = await connectWs('matchId=demo&events=all');
    await ws.waitFor((m) => m.some((x) => x.type === 'replay_complete'));
    const res = await send(token, 'What a brilliant six!');
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({ text: 'What a brilliant six!', user: { id: user.id, name: 'Chatty', role: 'fan' } });
    const row = await prisma.chatMessage.findUnique({ where: { id: res.body.message.id } });
    expect(row?.status).toBe('APPROVED');
    await ws.waitFor((m) => m.some((x) => x.type === 'chat_message' && x.text === 'What a brilliant six!'));
    const list = await api().get('/api/matches/demo/chat');
    expect(list.body.messages.map((m: { text: string }) => m.text)).toContain('What a brilliant six!');
    ws.close();
  });

  it('requires authentication', async () => {
    expect((await api().post('/api/matches/demo/chat').send({ text: 'hi' })).status).toBe(401);
  });

  it('rate limits to 5 messages per 10 seconds per user (429)', async () => {
    const { token } = await signup();
    const statuses = [];
    for (let i = 0; i < 7; i++) statuses.push((await send(token, `message number ${i}`)).status);
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses.slice(5)).toEqual([429, 429]);
    const other = await signup('Other');
    expect((await send(other.token, 'I am not limited')).status).toBe(201);
  });

  it('rejects abusive messages with 422, stores them as BLOCKED and never broadcasts them', async () => {
    const { token } = await signup();
    const ws = await connectWs('matchId=demo&events=all');
    await ws.waitFor((m) => m.some((x) => x.type === 'replay_complete'));
    for (const text of ['you are an idiot', 'f*ck this team', 'I will kill you', 'Y0u st*pid m0ron']) {
      const res = await send(token, text);
      expect(res.status, text).toBe(422);
      expect(res.body.code).toBe('MESSAGE_REJECTED');
    }
    expect(await prisma.chatMessage.count({ where: { status: 'BLOCKED' } })).toBe(4);
    await new Promise((r) => setTimeout(r, 200));
    expect(ws.messages.some((m) => m.type === 'chat_message')).toBe(false);
    const list = await api().get('/api/matches/demo/chat');
    expect(list.body.messages).toHaveLength(0);
    ws.close();
  });

  it('validates text: empty, oversized, non-string and oversized payloads', async () => {
    const { token } = await signup();
    expect((await send(token, '   ')).status).toBe(400);
    expect((await send(token, 'x'.repeat(281))).status).toBe(400);
    expect((await send(token, 12345)).status).toBe(400);
    const huge = await api().post('/api/matches/demo/chat').set('Authorization', `Bearer ${token}`).set('content-type', 'application/json').send(JSON.stringify({ text: 'a'.repeat(20000) }));
    expect(huge.status).toBe(413);
  });

  it('stores HTML as plain text (rendered escaped by the client)', async () => {
    const { token } = await signup();
    const res = await send(token, '<b>bold</b> move by the captain');
    expect(res.status).toBe(201);
    expect(res.body.message.text).toBe('<b>bold</b> move by the captain');
  });
});
