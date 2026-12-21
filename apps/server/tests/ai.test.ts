import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LlmRateLimitError, parseRetryAfter, setLlmProviderOverride, type LlmProvider } from '../src/ai/llm';
import { config } from '../src/config';
import { isGrounded, allowedNumbers, numbersIn } from '../src/ai/grounding';
import { prisma } from '../src/lib/prisma';
import { processCommentary } from '../src/services/jobs';
import { api, boot, bowl, connectWs, resetData, shutdown, waitUntil } from './helpers';

beforeAll(boot);
afterAll(shutdown);
beforeEach(() => resetData());
afterEach(() => setLlmProviderOverride(undefined));

const failing: LlmProvider = { name: 'failing', generate: async () => { throw new Error('provider down'); } };
const hanging: LlmProvider = { name: 'hanging', generate: () => new Promise(() => {}) };
const fabricator: LlmProvider = { name: 'fabricator', generate: async () => 'He now has 9999 career runs and a record 77 sixes!' };
const ask = (question: string) => api().post('/api/matches/demo/ask').send({ question });

describe('AI commentary', () => {
  it('every ball gets commentary; deterministic template when no provider is configured', async () => {
    setLlmProviderOverride(null);
    await bowl(6);
    await waitUntil(async () => (await prisma.commentary.count()) === 6);
    const rows = await prisma.commentary.findMany({ include: { ball: true } });
    expect(rows.every((r) => r.source === 'TEMPLATE' && r.text === r.ball.description)).toBe(true);
  });

  it('falls back deterministically and records the failure when the LLM errors', async () => {
    setLlmProviderOverride(failing);
    const [b] = await bowl(1);
    await waitUntil(async () => (await prisma.commentary.count()) === 1);
    const c = await prisma.commentary.findUnique({ where: { ballId: b.ballId }, include: { ball: true } });
    expect(c!.source).toBe('FALLBACK');
    expect(c!.text).toBe(c!.ball.description);
    expect(c!.error).toMatch(/provider down/);
  });

  it('rejects LLM commentary that invents numbers', async () => {
    setLlmProviderOverride(fabricator);
    const [b] = await bowl(1);
    await waitUntil(async () => (await prisma.commentary.count()) === 1);
    const c = await prisma.commentary.findUnique({ where: { ballId: b.ballId } });
    expect(c!.source).toBe('FALLBACK');
    expect(c!.text).not.toMatch(/9999/);
  });

  it('accepts grounded LLM commentary and broadcasts commentary_update', async () => {
    setLlmProviderOverride({ name: 'good', generate: async () => 'What a moment in the middle, the crowd is on its feet!' });
    const ws = await connectWs('matchId=demo&events=all');
    await ws.waitFor((m) => m.some((x) => x.type === 'replay_complete'));
    await bowl(1);
    await ws.waitFor((m) => m.some((x) => x.type === 'commentary_update'));
    const cu = ws.messages.find((m) => m.type === 'commentary_update');
    expect(cu).toMatchObject({ seq: 1, source: 'AI', text: 'What a moment in the middle, the crowd is on its feet!' });
    ws.close();
  });

  it('retries never duplicate commentary (idempotent per ball)', async () => {
    setLlmProviderOverride(null);
    const [b] = await bowl(1);
    await waitUntil(async () => (await prisma.commentary.count()) === 1);
    await processCommentary(b.ballId);
    await processCommentary(b.ballId);
    expect(await prisma.commentary.count({ where: { ballId: b.ballId } })).toBe(1);
  });

  it('a hanging AI provider never blocks the ball broadcast or the scoreboard', async () => {
    setLlmProviderOverride(hanging);
    const ws = await connectWs('matchId=demo&events=all');
    await ws.waitFor((m) => m.some((x) => x.type === 'replay_complete'));
    const t0 = Date.now();
    await bowl(5);
    await ws.waitFor((m) => m.filter((x) => x.type === 'ball').length === 5, 3000);
    expect(Date.now() - t0).toBeLessThan(3000);
    const res = await api().get('/api/matches/demo');
    expect(res.status).toBe(200);
    expect(res.body.scoreboard.lastSeq).toBe(5);
    ws.close();
  });
});

describe('Ask the Match', () => {
  it('answers the top scorer from database records', async () => {
    await bowl(40);
    const res = await ask('Who is the top scorer?');
    expect(res.status).toBe(200);
    expect(res.body.intent).toBe('top_scorer');
    const top = await prisma.ball.groupBy({ by: ['strikerId'], where: { matchId: 'demo', extraType: { in: ['NONE', 'NO_BALL'] } }, _sum: { batRuns: true }, orderBy: { _sum: { batRuns: 'desc' } }, take: 1 });
    const player = await prisma.player.findUnique({ where: { id: top[0].strikerId } });
    expect(res.body.answer).toContain(player!.name);
    expect(res.body.answer).toContain(`${top[0]._sum.batRuns} runs`);
  });

  it('answers wickets, sixes, run rate, bowler, overs remaining and last over with verified numbers', async () => {
    await bowl(50);
    const inn = (await prisma.innings.findFirst({ where: { matchId: 'demo', number: 1 } }))!;
    const sixes = await prisma.ball.count({ where: { matchId: 'demo', isSix: true, extraType: { in: ['NONE', 'NO_BALL'] } } });

    const w = await ask('How many wickets have fallen?');
    expect(w.body.intent).toBe('wickets_fallen');
    expect(w.body.answer).toContain(`${inn.wickets} wicket`);

    const s = await ask('How many sixes have been hit?');
    expect(s.body.intent).toBe('sixes');
    expect(s.body.answer.startsWith(`${sixes} `)).toBe(true);

    const rr = await ask('What is the current run rate?');
    expect(rr.body.intent).toBe('run_rate');
    expect(rr.body.answer).toContain(((inn.runs * 6) / inn.legalBalls).toFixed(2));

    expect((await ask('Who is bowling?')).body.intent).toBe('current_bowler');
    const left = 120 - inn.legalBalls;
    const ov = await ask('How many overs are remaining?');
    expect(ov.body.intent).toBe('overs_remaining');
    expect(ov.body.answer).toContain(`${left} balls`);
    expect((await ask('What happened in the last over?')).body.intent).toBe('last_over');
    expect((await ask('What is the highest partnership?')).body.intent).toBe('highest_partnership');
    expect((await ask('Who scored the most boundaries?')).body.intent).toBe('most_boundaries');
  });

  it('refuses unsupported questions instead of guessing', async () => {
    await bowl(10);
    for (const q of ["What is the batter's career average?", 'Who will win the match?', "What's the weather like?", 'Tell me a joke about penguins']) {
      const res = await ask(q);
      expect(res.status).toBe(200);
      expect(res.body.supported, q).toBe(false);
      expect(numbersIn(res.body.answer)).toEqual([]);
    }
  });

  it('never uses LLM-invented numbers: a fabricating model falls back to the verified answer', async () => {
    await bowl(30);
    setLlmProviderOverride(fabricator);
    const res = await ask('How many wickets have fallen?');
    const inn = (await prisma.innings.findFirst({ where: { matchId: 'demo', number: 1 } }))!;
    expect(res.body.source).toBe('template');
    expect(res.body.answer).not.toMatch(/9999|77/);
    expect(res.body.answer).toContain(`${inn.wickets} wicket`);
  });

  it('uses a grounded LLM rephrase when every number is verified', async () => {
    await bowl(30);
    const inn = (await prisma.innings.findFirst({ where: { matchId: 'demo', number: 1 } }))!;
    setLlmProviderOverride({ name: 'echo', generate: async () => `So far ${inn.wickets} wickets are down for the batting side.` });
    const res = await ask('How many wickets have fallen?');
    expect(res.body.source).toBe('ai');
    expect(res.body.answer).toContain(String(inn.wickets));
  });

  it('is context-aware for follow-up questions', async () => {
    await bowl(20);
    const sessionId = 'ctx-test';
    await api().post('/api/matches/demo/ask').send({ question: 'How many sixes have been hit?', sessionId });
    const res = await api().post('/api/matches/demo/ask').send({ question: 'What about the first innings?', sessionId });
    expect(res.body.intent).toBe('sixes');
    expect(res.body.usedContext).toBe(true);
  });

  it('grounding helper rejects unknown numbers', () => {
    const allowed = allowedNumbers({ score: 'MUM 156/4', overs: '18.2' });
    expect(isGrounded('MUM are 156 for 4 after 18.2 overs', allowed)).toBe(true);
    expect(isGrounded('MUM are 160 for 4', allowed)).toBe(false);
  });

  it('grounding also checks spelled-out numbers, but not boundary names', () => {
    const allowed = allowedNumbers({ score: 'CHE 95/5', overs: '10.0', event: 'FOUR' });
    expect(isGrounded('Raghav dispatches it for four, CHE 95/5 after ten overs', allowed)).toBe(true);
    expect(isGrounded('What a six! CHE 95/5', allowed)).toBe(true);
    expect(isGrounded('CHE 95/5 after twelve overs', allowed)).toBe(false);
    expect(isGrounded('his third half-century of the season', allowed)).toBe(false);
    expect(isGrounded('six sixes in the innings', allowed)).toBe(false);
  });
});

describe('AI provider limits (free tiers)', () => {
  afterEach(() => {
    config.AI_COMMENTARY = 'all';
    config.AI_DAILY_REQUEST_BUDGET = 0;
  });

  it('parses provider retry hints', () => {
    expect(parseRetryAfter('30', '')).toBe(30_000);
    expect(parseRetryAfter(null, 'Please try again in 14m24.5s. Need more tokens?')).toBe(864_500);
    expect(parseRetryAfter(null, 'try again in 2h3m')).toBe(7_380_000);
    expect(parseRetryAfter(null, 'try again in 850ms')).toBe(850);
    expect(parseRetryAfter(null, 'no hint')).toBe(60_000);
  });

  it('after a 429 every instance pauses AI calls; balls get template commentary, the score keeps flowing', async () => {
    let calls = 0;
    setLlmProviderOverride(
      { name: 'limited', generate: async () => { calls++; throw new LlmRateLimitError('LLM HTTP 429: rate limit', 60_000); } },
      { limits: true },
    );
    const balls = await bowl(4);
    await waitUntil(async () => (await prisma.commentary.count()) === 4);
    expect(calls).toBe(1); // no retry into the limit, no calls while cooling down
    const rows = await prisma.commentary.findMany({ orderBy: { seq: 'asc' } });
    expect(rows[0]).toMatchObject({ source: 'FALLBACK' });
    expect(rows[0].error).toMatch(/429/);
    expect(rows.slice(1).every((r) => r.source === 'TEMPLATE' && r.error === null)).toBe(true);
    expect(balls).toHaveLength(4);
  });

  it('daily budget: commentary uses at most 60%, leaving room for fan questions', async () => {
    config.AI_DAILY_REQUEST_BUDGET = 5; // commentary cap = 3
    let calls = 0;
    setLlmProviderOverride({ name: 'counted', generate: async () => { calls++; return 'Cracking delivery, the crowd roars in approval!'; } }, { limits: true });
    await bowl(6);
    await waitUntil(async () => (await prisma.commentary.count()) === 6);
    expect(calls).toBe(3);
    expect(await prisma.commentary.count({ where: { source: 'AI' } })).toBe(3);
    expect(await prisma.commentary.count({ where: { source: 'TEMPLATE', error: null } })).toBe(3);
    // the remaining budget still serves Ask the Match
    const res = await ask('Who is the top scorer?');
    expect(res.status).toBe(200);
    expect(calls).toBeGreaterThan(3);
  });

  it('highlights mode sends only wickets, fours and sixes to the LLM', async () => {
    config.AI_COMMENTARY = 'highlights';
    setLlmProviderOverride({ name: 'hl', generate: async () => 'A big moment out in the middle right now!' });
    await bowl(40);
    await waitUntil(async () => (await prisma.commentary.count()) === 40);
    const rows = await prisma.commentary.findMany({ include: { ball: true } });
    for (const r of rows) {
      const highlight = r.ball.isWicket || (r.ball.isBoundary && r.ball.extraType === 'NONE');
      expect(r.source).toBe(highlight ? 'AI' : 'TEMPLATE');
    }
    expect(rows.some((r) => r.source === 'AI')).toBe(true);
  });
});
