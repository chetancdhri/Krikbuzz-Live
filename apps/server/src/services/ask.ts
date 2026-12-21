/**
 * Ask the Match — grounded question answering.
 *
 *   question → intent detection (deterministic rules; LLM may only choose
 *   from the fixed intent enum) → predefined, parameterised Prisma query →
 *   verified facts → deterministic answer → optional LLM rephrase that is
 *   rejected if it contains any number not present in the facts.
 *
 * The LLM never writes SQL and never supplies a statistic.
 */
import { z } from 'zod';
import { BALLS_PER_OVER, oversString, runRate, requiredRunRate } from '../cricket/engine';
import type { MatchConfig, MatchState } from '../cricket/types';
import { allowedNumbers, cleanOneLine, isGrounded } from '../ai/grounding';
import { getLlmProvider } from '../ai/llm';
import { config } from '../config';
import { metrics } from '../lib/metrics';
import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { loadMatchState } from './matchData';

const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`);

export const askSchema = z.object({
  question: z.string().trim().min(2, 'Please ask a question').max(300, 'Question is too long'),
  sessionId: z.string().max(64).optional(),
});

export const INTENTS = [
  'top_scorer',
  'best_bowler',
  'most_boundaries',
  'highest_partnership',
  'current_partnership',
  'required_rate',
  'run_rate',
  'current_bowler',
  'current_batters',
  'wickets_fallen',
  'last_wicket',
  'sixes',
  'fours',
  'boundaries',
  'overs_remaining',
  'last_over',
  'target',
  'extras',
  'result',
  'score',
  'player',
] as const;
export type Intent = (typeof INTENTS)[number];

export const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'Who is bowling?',
  'How many sixes have been hit?',
  'What is the highest partnership?',
  'How many overs are remaining?',
  'What happened in the last over?',
  'Who scored the most boundaries?',
  'Who has the best bowling figures?',
];

const UNSUPPORTED =
  /\b(career|average|all[- ]time|records?|history|ranking|icc|weather|pitch report|will win|going to win|predict|forecast|next match|tomorrow|salary|injur|age of|born|net worth|odds|bet)\b/i;

const RULES: Array<[Intent, RegExp]> = [
  ['most_boundaries', /\bmost (boundaries|fours|sixes|4s|6s)\b|who (has )?(hit|scored|struck|smashed) (the )?(most|maximum) (boundaries|fours|sixes)/i],
  ['highest_partnership', /\b(highest|biggest|best|top|largest) (partnership|stand)\b/i],
  ['current_partnership', /\b(current |this )?(partnership|stand)\b/i],
  ['top_scorer', /\btop[- ]?scor|highest (individual )?score|most runs|leading run|scored the most|best batt?(ing|er|sman)/i],
  ['best_bowler', /\bbest bowl|most wickets|top wicket|leading wicket|best figures|pick of the bowlers/i],
  ['required_rate', /\brequired (run )?rate|asking rate|\brrr\b|required rr/i],
  ['run_rate', /\brun ?rate|\brpo\b|\bcrr\b|runs per over|scoring rate/i],
  ['current_bowler', /\bwho('?s| is)? (currently |now )?bowling|current bowler|bowler (now|right now|at the moment)|who has the ball/i],
  ['current_batters', /\bwho('?s| is| are)? (currently |now )?batting|at the crease|current bat(ters?|smen|sman)|who('?s| is) (on strike|in)\b|not out batters/i],
  ['last_wicket', /\blast wicket|who (just )?got out|latest wicket|recent wicket|most recent dismissal|who was dismissed/i],
  ['wickets_fallen', /\bwickets?\b.*\b(fallen|down|lost|gone|taken)\b|how many wickets|wickets in hand/i],
  ['sixes', /\b(how many|number of|count of|total) (sixes|6s|maximums)\b|\bsixes\b/i],
  ['fours', /\b(how many|number of|count of|total) (fours|4s)\b|\bfours\b/i],
  ['boundaries', /\b(how many|number of|total) boundaries\b|\bboundaries\b/i],
  ['overs_remaining', /\b(overs?|balls?|deliveries) (are )?(remaining|left|to go)\b|how many overs/i],
  ['last_over', /\b(last|previous|latest|this) over\b|happened in the (last|previous)/i],
  ['target', /\btarget\b|\bneed(s|ed)?\b|required to win|chas(e|ing)|to win\b/i],
  ['extras', /\bextras\b|\bwides?\b|no[- ]?balls?|\bbyes\b|leg[- ]?byes/i],
  ['result', /\bwho won|\bresult\b|\bwinner\b|who('?s| is) winning|match status|state of (the )?(game|match)|who('?s| is) ahead/i],
  ['score', /\bscore\b|how many runs|\btotal\b|how('?s| is) (the )?(game|match) going/i],
];

interface Detected {
  intent: Intent | null;
  innings: 1 | 2 | null;
  teamId: string | null;
  playerId: string | null;
  unsupported: boolean;
}

export function detectIntent(question: string, cfg: MatchConfig): Detected {
  const q = question.toLowerCase();
  const innings: 1 | 2 | null = /\b(first|1st) innings\b/.test(q) ? 1 : /\b(second|2nd) innings\b|\bthe chase\b/.test(q) ? 2 : null;
  let teamId: string | null = null;
  for (const t of Object.values(cfg.teams)) {
    const first = t.name.toLowerCase().split(' ')[0];
    if (q.includes(t.name.toLowerCase()) || new RegExp(`\\b${t.shortName.toLowerCase()}\\b`).test(q) || new RegExp(`\\b${first}\\b`).test(q)) teamId = t.id;
  }
  let playerId: string | null = null;
  const all = Object.values(cfg.teams).flatMap((t) => t.players);
  const full = all.find((p) => q.includes(p.name.toLowerCase()));
  if (full) playerId = full.id;
  else {
    const byLast = all.filter((p) => {
      const last = p.name.toLowerCase().split(' ').slice(-1)[0];
      return last.length > 2 && new RegExp(`\\b${last}\\b`).test(q);
    });
    if (byLast.length === 1) playerId = byLast[0].id;
  }
  let intent: Intent | null = null;
  for (const [name, re] of RULES) {
    if (re.test(q)) {
      intent = name;
      break;
    }
  }
  if (playerId && (intent == null || ['score', 'sixes', 'fours', 'boundaries', 'run_rate', 'wickets_fallen'].includes(intent))) intent = 'player';
  const unsupported = UNSUPPORTED.test(q);
  return { intent: unsupported ? null : intent, innings, teamId, playerId, unsupported };
}

async function llmIntent(question: string): Promise<Intent | null> {
  const provider = getLlmProvider();
  if (!provider) return null;
  try {
    const raw = await provider.generate(
      `Map the cricket question to exactly one intent from this list, or "unsupported" if it needs data outside a single live match scorecard (career stats, predictions, weather, history).\nIntents: ${INTENTS.join(', ')}\nQuestion: ${JSON.stringify(question)}\nRespond as JSON: {"intent": "<name>"}`,
      { json: true, maxTokens: 30, temperature: 0, timeoutMs: 2500, purpose: 'ask' },
    );
    const parsed = JSON.parse(raw.replace(/^```(json)?|```$/g, '').trim()) as { intent?: string };
    return (INTENTS as readonly string[]).includes(parsed.intent ?? '') ? (parsed.intent as Intent) : null;
  } catch {
    return null;
  }
}

type Facts = Record<string, unknown>;
const NA = 'That information is not available yet for this match.';

const BAT_EXTRAS = { in: ['NONE', 'NO_BALL'] as Array<'NONE' | 'NO_BALL'> };

async function answerIntent(
  intent: Intent,
  d: Detected,
  ctx: { matchId: string; cfg: MatchConfig; state: MatchState },
): Promise<{ answer: string; facts: Facts }> {
  const { matchId, cfg, state } = ctx;
  const name = (id: string | null | undefined) =>
    Object.values(cfg.teams).flatMap((t) => t.players).find((p) => p.id === id)?.name ?? 'Unknown';
  const team = (id: string) => cfg.teams[id];
  const cur = state.innings[state.currentInnings - 1];
  const inningsNo = d.innings ?? (d.teamId ? state.innings.find((i) => i.battingTeamId === d.teamId)?.number ?? null : null);
  const scopeWhere = inningsNo ? { innings: inningsNo } : {};
  const scopeLabel = inningsNo ? ` in innings ${inningsNo}` : ' in this match';
  const inningsRows = await prisma.innings.findMany({ where: { matchId }, orderBy: { number: 'asc' } });
  const selInn = inningsRows.find((i) => i.number === (inningsNo ?? cur.number));

  switch (intent) {
    case 'top_scorer': {
      const top = await prisma.ball.groupBy({
        by: ['strikerId'],
        where: { matchId, extraType: BAT_EXTRAS, ...scopeWhere },
        _sum: { batRuns: true },
        orderBy: { _sum: { batRuns: 'desc' } },
        take: 1,
      });
      if (!top.length || !top[0]._sum.batRuns) return { answer: `No runs have been scored off the bat${scopeLabel} yet.`, facts: {} };
      const pid = top[0].strikerId;
      const balls = await prisma.ball.count({ where: { matchId, strikerId: pid, extraType: { not: 'WIDE' }, ...scopeWhere } });
      const runs = top[0]._sum.batRuns;
      return { answer: `${name(pid)} is the top scorer${scopeLabel} with ${runs} runs off ${balls} balls.`, facts: { player: name(pid), runs, balls } };
    }
    case 'best_bowler': {
      const w = await prisma.wicket.groupBy({
        by: ['bowlerId'],
        where: { matchId, bowlerId: { not: null }, ...(inningsNo && selInn ? { inningsId: selInn.id } : {}) },
        _count: { _all: true },
        orderBy: { _count: { bowlerId: 'desc' } },
      });
      if (!w.length) return { answer: `No bowler has taken a wicket${scopeLabel} yet.`, facts: {} };
      const best = w[0];
      const conceded = await bowlerRuns(matchId, best.bowlerId!, inningsNo);
      const legal = await prisma.ball.count({ where: { matchId, bowlerId: best.bowlerId!, legalDelivery: true, ...scopeWhere } });
      return {
        answer: `${name(best.bowlerId)} has the best figures${scopeLabel}: ${best._count._all}/${conceded} from ${oversString(legal)} overs.`,
        facts: { bowler: name(best.bowlerId), wickets: best._count._all, runs: conceded, overs: oversString(legal) },
      };
    }
    case 'most_boundaries': {
      const rows = await prisma.ball.groupBy({
        by: ['strikerId'],
        where: { matchId, isBoundary: true, extraType: BAT_EXTRAS, ...scopeWhere },
        _count: { _all: true },
        orderBy: { _count: { strikerId: 'desc' } },
        take: 1,
      });
      if (!rows.length) return { answer: `No boundaries have been hit off the bat${scopeLabel} yet.`, facts: {} };
      const pid = rows[0].strikerId;
      const sixes = await prisma.ball.count({ where: { matchId, strikerId: pid, isSix: true, extraType: BAT_EXTRAS, ...scopeWhere } });
      const total = rows[0]._count._all;
      return {
        answer: `${name(pid)} has hit the most boundaries${scopeLabel}: ${total} (${total - sixes} fours and ${sixes} sixes).`,
        facts: { player: name(pid), boundaries: total, fours: total - sixes, sixes },
      };
    }
    case 'highest_partnership': {
      const p = await prisma.partnership.findFirst({
        where: { matchId, ...(inningsNo && selInn ? { inningsId: selInn.id } : {}) },
        orderBy: [{ runs: 'desc' }, { balls: 'asc' }],
        include: { inningsRecord: { select: { number: true, battingTeamId: true } } },
      });
      if (!p || p.runs === 0) return { answer: `There is no partnership of note${scopeLabel} yet.`, facts: {} };
      return {
        answer: `The highest partnership${scopeLabel} is ${p.runs} runs off ${p.balls} balls between ${name(p.batter1Id)} and ${name(p.batter2Id)} for wicket ${p.wicketNumber} (${team(p.inningsRecord.battingTeamId).shortName}, innings ${p.inningsRecord.number})${p.isActive ? ', and it is still going' : ''}.`,
        facts: { runs: p.runs, balls: p.balls, batter1: name(p.batter1Id), batter2: name(p.batter2Id), wicket: p.wicketNumber, innings: p.inningsRecord.number },
      };
    }
    case 'current_partnership': {
      const p = cur.partnerships[cur.partnerships.length - 1];
      if (!p || state.completed) return { answer: 'There is no partnership in progress right now.', facts: {} };
      return { answer: `The current partnership between ${name(p.batter1Id)} and ${name(p.batter2Id)} is ${p.runs} runs off ${p.balls} balls.`, facts: { runs: p.runs, balls: p.balls } };
    }
    case 'run_rate': {
      const i = selInn;
      if (!i || i.legalBalls === 0) return { answer: `No legal deliveries have been bowled${scopeLabel} yet, so there is no run rate.`, facts: {} };
      const rr = runRate(i.runs, i.legalBalls);
      return {
        answer: `${possessive(team(i.battingTeamId).name)} ${state.completed || i.status === 'COMPLETED' ? 'run rate was' : 'current run rate is'} ${rr.toFixed(2)} (${i.runs} runs in ${oversString(i.legalBalls)} overs).`,
        facts: { runRate: rr.toFixed(2), runs: i.runs, overs: oversString(i.legalBalls) },
      };
    }
    case 'required_rate': {
      if (cur.target == null || state.completed) return { answer: state.completed ? 'The match is over, so there is no required run rate.' : 'There is no target yet: the first innings is still in progress.', facts: {} };
      const rrr = requiredRunRate(cur.target, cur.runs, cur.legalBalls, state.oversPerInnings);
      const need = cur.target - cur.runs;
      const left = state.oversPerInnings * BALLS_PER_OVER - cur.legalBalls;
      return { answer: `${team(cur.battingTeamId).name} need ${need} runs from ${left} balls: a required run rate of ${rrr?.toFixed(2)}.`, facts: { need, left, rrr: rrr?.toFixed(2) } };
    }
    case 'current_bowler': {
      const id = cur.currentBowlerId ?? cur.lastOverBowlerId;
      if (!id || state.completed) return { answer: state.completed ? 'The match is over; nobody is bowling.' : 'The innings has not started yet.', facts: {} };
      const b = cur.bowling.find((x) => x.playerId === id)!;
      const verb = cur.currentBowlerId ? 'is bowling' : 'bowled the last over';
      return {
        answer: `${b.name} ${verb} for ${team(cur.bowlingTeamId).name}, with figures of ${b.wickets}/${b.runs} from ${oversString(b.legalBalls)} overs.`,
        facts: { bowler: b.name, wickets: b.wickets, runs: b.runs, overs: oversString(b.legalBalls) },
      };
    }
    case 'current_batters': {
      if (state.completed) return { answer: 'The match is over; nobody is batting.', facts: {} };
      const s = cur.batting.find((b) => b.playerId === cur.strikerId);
      const n = cur.batting.find((b) => b.playerId === cur.nonStrikerId);
      if (!s || !n) return { answer: NA, facts: {} };
      return {
        answer: `${s.name} (${s.runs} off ${s.balls}) is on strike with ${n.name} (${n.runs} off ${n.balls}) at the other end for ${team(cur.battingTeamId).name}.`,
        facts: { striker: s.name, sRuns: s.runs, sBalls: s.balls, nonStriker: n.name, nRuns: n.runs, nBalls: n.balls },
      };
    }
    case 'wickets_fallen': {
      const i = selInn!;
      return {
        answer: `${i.wickets} wicket${i.wickets === 1 ? ' has' : 's have'} fallen in ${possessive(team(i.battingTeamId).name)} innings (${i.runs}/${i.wickets} after ${oversString(i.legalBalls)} overs).`,
        facts: { wickets: i.wickets, runs: i.runs, overs: oversString(i.legalBalls) },
      };
    }
    case 'last_wicket': {
      const w = await prisma.wicket.findFirst({ where: { matchId }, orderBy: { createdAt: 'desc' }, include: { ball: true } });
      if (!w) return { answer: 'No wickets have fallen yet.', facts: {} };
      return { answer: `The last wicket was ${name(w.playerId)} at ${w.ball.over}.${w.ball.ball}: ${w.ball.description}`, facts: { ball: w.ball.description, over: `${w.ball.over}.${w.ball.ball}` } };
    }
    case 'sixes':
    case 'fours':
    case 'boundaries': {
      const where = { matchId, extraType: BAT_EXTRAS, ...scopeWhere, ...(intent === 'sixes' ? { isSix: true } : intent === 'fours' ? { isBoundary: true, isSix: false } : { isBoundary: true }) };
      const total = await prisma.ball.count({ where });
      const word = intent === 'sixes' ? 'six' : intent === 'fours' ? 'four' : 'boundary';
      const label = total === 1 ? word : intent === 'fours' ? 'fours' : intent === 'sixes' ? 'sixes' : 'boundaries';
      return { answer: `${total} ${label} ${total === 1 ? 'has' : 'have'} been hit${scopeLabel}.`, facts: { count: total } };
    }
    case 'overs_remaining': {
      if (state.completed) return { answer: 'The match is over; there are no overs remaining.', facts: {} };
      const left = state.oversPerInnings * BALLS_PER_OVER - cur.legalBalls;
      return {
        answer: `${oversString(left)} overs (${left} balls) remain in innings ${cur.number}; ${oversString(cur.legalBalls)} of ${state.oversPerInnings} overs have been bowled.`,
        facts: { left: oversString(left), balls: left, bowled: oversString(cur.legalBalls), total: state.oversPerInnings },
      };
    }
    case 'last_over': {
      const lastComplete = [...state.innings].reverse().flatMap((i) => [...i.overs].reverse().filter((o) => o.complete).map((o) => ({ i, o })))[0];
      if (!lastComplete) return { answer: 'No over has been completed yet.', facts: {} };
      const balls = await prisma.ball.findMany({ where: { matchId, innings: lastComplete.i.number, over: lastComplete.o.over }, orderBy: { seq: 'asc' } });
      const chips = balls.map((b) => (b.isWicket ? 'W' : b.extraType === 'WIDE' ? `${b.extraRuns}wd` : b.extraType === 'NO_BALL' ? `nb${b.batRuns ? '+' + b.batRuns : ''}` : b.extraType === 'BYE' ? `${b.extraRuns}b` : b.extraType === 'LEG_BYE' ? `${b.extraRuns}lb` : String(b.batRuns)));
      const wk = balls.filter((b) => b.isWicket).length;
      return {
        answer: `Over ${lastComplete.o.over + 1} of innings ${lastComplete.i.number}, bowled by ${name(lastComplete.o.bowlerId)}, went for ${lastComplete.o.runs} run${lastComplete.o.runs === 1 ? '' : 's'}${wk ? ` and ${wk} wicket${wk === 1 ? '' : 's'}` : ''}: ${chips.join(' ')}.`,
        facts: { over: lastComplete.o.over + 1, runs: lastComplete.o.runs, wickets: wk, balls: chips },
      };
    }
    case 'target': {
      const i2 = inningsRows.find((i) => i.number === 2);
      if (!i2?.target) return { answer: 'There is no target yet: the first innings is still in progress.', facts: {} };
      if (state.completed) return { answer: `The target was ${i2.target}. ${state.result}.`, facts: { target: i2.target, result: state.result } };
      const need = i2.target - i2.runs;
      const left = state.oversPerInnings * BALLS_PER_OVER - i2.legalBalls;
      return { answer: `${team(i2.battingTeamId).name} are chasing ${i2.target} and need ${need} more runs from ${left} balls.`, facts: { target: i2.target, need, left } };
    }
    case 'extras': {
      const i = selInn!;
      const st = state.innings[i.number - 1];
      const e = st.extras;
      return {
        answer: `Innings ${i.number} has ${e.total} extras: ${e.wides} wides, ${e.noBalls} no-balls, ${e.byes} byes and ${e.legByes} leg-byes.`,
        facts: { ...e },
      };
    }
    case 'result': {
      if (state.completed) return { answer: `${state.result}.`, facts: { result: state.result } };
      const lines = inningsRows.map((i) => `${team(i.battingTeamId).shortName} ${i.runs}/${i.wickets} (${oversString(i.legalBalls)})`);
      return { answer: `The match is still in progress: ${lines.join(', ')}.`, facts: { lines } };
    }
    case 'score': {
      const lines = inningsRows.map((i) => `${team(i.battingTeamId).name} ${i.runs}/${i.wickets} in ${oversString(i.legalBalls)} overs`);
      const extra = cur.target != null && !state.completed ? ` They need ${cur.target - cur.runs} more to win.` : state.completed ? ` ${state.result}.` : '';
      return { answer: `${lines.join('; ')}.${extra}`, facts: { lines, need: cur.target != null ? cur.target - cur.runs : null } };
    }
    case 'player': {
      const pid = d.playerId!;
      const runsAgg = await prisma.ball.aggregate({ where: { matchId, strikerId: pid, extraType: BAT_EXTRAS }, _sum: { batRuns: true } });
      const faced = await prisma.ball.count({ where: { matchId, strikerId: pid, extraType: { not: 'WIDE' } } });
      const fours = await prisma.ball.count({ where: { matchId, strikerId: pid, isBoundary: true, isSix: false, extraType: BAT_EXTRAS } });
      const sixes = await prisma.ball.count({ where: { matchId, strikerId: pid, isSix: true, extraType: BAT_EXTRAS } });
      const out = await prisma.wicket.findFirst({ where: { matchId, playerId: pid } });
      const bowled = await prisma.ball.count({ where: { matchId, bowlerId: pid, legalDelivery: true } });
      const parts: string[] = [];
      const facts: Facts = {};
      const batted = faced > 0 || state.innings.some((i) => i.batting.some((b) => b.playerId === pid));
      if (batted) {
        const r = runsAgg._sum.batRuns ?? 0;
        parts.push(`${name(pid)} ${out ? 'made' : 'has'} ${r} run${r === 1 ? '' : 's'} off ${faced} ball${faced === 1 ? '' : 's'} (${fours} fours, ${sixes} sixes)${out ? ' before being dismissed' : ', not out'}`);
        Object.assign(facts, { runs: r, faced, fours, sixes });
      }
      if (bowled > 0) {
        const wk = await prisma.wicket.count({ where: { matchId, bowlerId: pid } });
        const conceded = await bowlerRuns(matchId, pid, null);
        parts.push(`${batted ? 'and ' : `${name(pid)} `}has bowling figures of ${wk}/${conceded} from ${oversString(bowled)} overs`);
        Object.assign(facts, { wickets: wk, conceded, overs: oversString(bowled) });
      }
      if (!parts.length) return { answer: `${name(pid)} has not batted or bowled in this match yet.`, facts: {} };
      return { answer: parts.join(' ') + '.', facts };
    }
  }
}

async function bowlerRuns(matchId: string, bowlerId: string, innings: number | null): Promise<number> {
  const where = { matchId, bowlerId, ...(innings ? { innings } : {}) };
  const [bat, ext] = await Promise.all([
    prisma.ball.aggregate({ where: { ...where, extraType: { in: ['NONE', 'NO_BALL'] } }, _sum: { batRuns: true } }),
    prisma.ball.aggregate({ where: { ...where, extraType: { in: ['WIDE', 'NO_BALL'] } }, _sum: { extraRuns: true } }),
  ]);
  return (bat._sum.batRuns ?? 0) + (ext._sum.extraRuns ?? 0);
}

export async function askTheMatch(matchId: string, question: string, sessionKey: string) {
  metrics.ai.askCalls++;
  const { match, config: cfg, state } = await loadMatchState(matchId);
  const ctxKey = `${config.REDIS_PREFIX}:ask:ctx:${matchId}:${sessionKey}`;
  let det = detectIntent(question, cfg);
  let usedContext = false;

  if (det.unsupported) {
    return {
      answer: "Sorry, I can only answer questions about this match from its recorded ball-by-ball data (scores, batting, bowling, partnerships, overs). That information is not available.",
      intent: 'unsupported',
      supported: false,
      grounded: true,
      source: 'template',
      facts: {},
      suggestions: SUGGESTED_QUESTIONS.slice(0, 4),
    };
  }

  if (!det.intent) {
    // context-aware follow-up: "what about the first innings?" / "and Mumbai?"
    const prev = await redis.get(ctxKey).catch(() => null);
    if (prev && (det.innings || det.teamId || /^(and|what about|how about)\b/i.test(question.trim()))) {
      const p = JSON.parse(prev) as { intent: Intent; playerId: string | null };
      det = { ...det, intent: p.intent === 'player' && !det.playerId ? null : p.intent, playerId: det.playerId ?? p.playerId };
      usedContext = det.intent != null;
    }
  }
  if (!det.intent) det.intent = await llmIntent(question);
  if (det.intent === 'player' && !det.playerId) det.intent = null;

  if (!det.intent) {
    return {
      answer: "I couldn't match that to the data I have for this match. Try asking about scores, top scorers, wickets, run rate, partnerships, sixes, extras or the last over.",
      intent: 'unsupported',
      supported: false,
      grounded: true,
      source: 'template',
      facts: {},
      suggestions: SUGGESTED_QUESTIONS.slice(0, 4),
    };
  }

  const { answer: base, facts } = await answerIntent(det.intent, det, { matchId: match.id, cfg, state });
  await redis.set(ctxKey, JSON.stringify({ intent: det.intent, playerId: det.playerId }), 'EX', 600).catch(() => {});

  let answer = base;
  let source: 'template' | 'ai' = 'template';
  const provider = getLlmProvider();
  if (provider && Object.keys(facts).length) {
    try {
      const raw = await provider.generate(
        `Question: ${JSON.stringify(question)}\nVerified answer: ${JSON.stringify(base)}\nVerified facts: ${JSON.stringify(facts)}\n\nRewrite the verified answer as one friendly, natural sentence for a cricket fan. Use ONLY the verified facts. Do not add, round or change any number.`,
        { system: 'You rephrase verified cricket facts. You never add information.', maxTokens: 120, temperature: 0.4, purpose: 'ask' },
      );
      const text = cleanOneLine(raw, 400);
      if (text.length > 10 && isGrounded(text, allowedNumbers(facts, base))) {
        answer = text;
        source = 'ai';
      }
    } catch {
      /* keep deterministic answer */
    }
  }
  return { answer, intent: det.intent, supported: true, grounded: true, source, facts, usedContext, suggestions: SUGGESTED_QUESTIONS.slice(0, 4) };
}
