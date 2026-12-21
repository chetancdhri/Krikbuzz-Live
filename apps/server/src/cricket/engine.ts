/**
 * Pure cricket scoring engine.
 *
 * The match state is a left-fold of persisted deliveries:
 *     state = deliveries.reduce(applyDelivery, createInitialState(config))
 * Nothing here touches I/O, so the same code powers the simulator, the
 * scoreboard, the REST API and the unit tests.
 *
 * Laws implemented:
 *  - Wides and no-balls are NOT legal deliveries: they never advance the over.
 *  - A wide/no-ball carries a 1-run penalty; further runs are added on top.
 *  - Byes / leg-byes are legal deliveries; runs go to extras, not the batter,
 *    and are not charged to the bowler. The batter is credited a ball faced.
 *  - No-ball: the batter faces the ball and is credited with runs off the bat.
 *  - Strike rotates on an odd number of runs physically completed.
 *  - Strike rotates at the end of every over (6 legal deliveries).
 *  - A bowler cannot bowl consecutive overs (enforced by the generator).
 *  - Innings ends: all out, overs exhausted, or target reached.
 */
import type {
  BallChip,
  BatterCard,
  BowlerCard,
  DismissalType,
  InningsState,
  MatchConfig,
  MatchState,
  SequencedDelivery,
} from './types';

export const BALLS_PER_OVER = 6;

export function oversString(legalBalls: number): string {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  return round2((runs * BALLS_PER_OVER) / legalBalls);
}

export function requiredRunRate(
  target: number | null,
  runs: number,
  legalBalls: number,
  oversPerInnings: number,
): number | null {
  if (target == null) return null;
  const need = target - runs;
  const ballsLeft = oversPerInnings * BALLS_PER_OVER - legalBalls;
  if (need <= 0) return 0;
  if (ballsLeft <= 0) return null;
  return round2((need * BALLS_PER_OVER) / ballsLeft);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function maxWickets(config: MatchConfig, teamId: string): number {
  return Math.max(1, config.teams[teamId].players.length - 1);
}

export function playerName(config: MatchConfig, id: string | null | undefined): string {
  if (!id) return 'Unknown';
  for (const t of Object.values(config.teams)) {
    const p = t.players.find((x) => x.id === id);
    if (p) return p.name;
  }
  return 'Unknown';
}

function newInnings(config: MatchConfig, number: number, target: number | null): InningsState {
  const battingTeamId = config.inningsOrder[number - 1];
  const bowlingTeamId = config.inningsOrder[number === 1 ? 1 : 0];
  const order = config.teams[battingTeamId].players;
  const s: InningsState = {
    number,
    battingTeamId,
    bowlingTeamId,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
    target,
    strikerId: order[0].id,
    nonStrikerId: order[1].id,
    currentBowlerId: null,
    lastOverBowlerId: null,
    ballsInCurrentOver: 0,
    deliveriesInCurrentOver: 0,
    nextBatterIndex: 2,
    batting: [],
    bowling: [],
    fallOfWickets: [],
    partnerships: [
      { wicketNumber: 1, batter1Id: order[0].id, batter2Id: order[1].id, runs: 0, balls: 0, isActive: true },
    ],
    overs: [],
    recentBalls: [],
    completed: false,
    endReason: null,
  };
  ensureBatter(s, config, order[0].id);
  ensureBatter(s, config, order[1].id);
  return s;
}

export function createInitialState(config: MatchConfig): MatchState {
  return {
    matchId: config.matchId,
    oversPerInnings: config.oversPerInnings,
    lastSeq: 0,
    innings: [newInnings(config, 1, null)],
    currentInnings: 1,
    completed: false,
    result: null,
    winnerTeamId: null,
  };
}

function ensureBatter(s: InningsState, config: MatchConfig, id: string): BatterCard {
  let b = s.batting.find((x) => x.playerId === id);
  if (!b) {
    b = {
      playerId: id,
      name: playerName(config, id),
      order: s.batting.length + 1,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      dismissal: null,
    };
    s.batting.push(b);
  }
  return b;
}

function ensureBowler(s: InningsState, config: MatchConfig, id: string): BowlerCard {
  let b = s.bowling.find((x) => x.playerId === id);
  if (!b) {
    b = { playerId: id, name: playerName(config, id), legalBalls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0, dots: 0 };
    s.bowling.push(b);
  }
  return b;
}

export function dismissalText(
  config: MatchConfig,
  type: DismissalType,
  bowlerId: string,
  fielderId: string | null,
): string {
  const b = playerName(config, bowlerId);
  const f = fielderId ? playerName(config, fielderId) : null;
  switch (type) {
    case 'BOWLED':
      return `b ${b}`;
    case 'CAUGHT':
      return fielderId === bowlerId ? `c & b ${b}` : `c ${f ?? 'sub'} b ${b}`;
    case 'LBW':
      return `lbw b ${b}`;
    case 'RUN_OUT':
      return `run out (${f ?? 'direct hit'})`;
    case 'STUMPED':
      return `st ${f ?? 'keeper'} b ${b}`;
    case 'HIT_WICKET':
      return `hit wicket b ${b}`;
  }
}

/** Whether the bowler is credited with the wicket. */
export function bowlerCredited(type: DismissalType): boolean {
  return type !== 'RUN_OUT';
}

/** Runs physically completed between the wickets (drives strike rotation). */
export function runsCompleted(d: Pick<SequencedDelivery, 'extraType' | 'batRuns' | 'extraRuns' | 'isBoundary'>): number {
  if (d.isBoundary) return 0; // boundaries are not run
  switch (d.extraType) {
    case 'WIDE':
    case 'NO_BALL':
      // penalty run is not "run"; for no-balls batter runs are what was run
      return d.extraType === 'WIDE' ? d.extraRuns - 1 : d.batRuns;
    case 'BYE':
    case 'LEG_BYE':
      return d.extraRuns;
    default:
      return d.batRuns;
  }
}

export function ballChip(d: SequencedDelivery): BallChip {
  if (d.isWicket) return { seq: d.seq, label: 'W', kind: 'wicket' };
  switch (d.extraType) {
    case 'WIDE':
      return { seq: d.seq, label: `${d.extraRuns > 1 ? d.extraRuns : ''}wd`, kind: 'extra' };
    case 'NO_BALL':
      return { seq: d.seq, label: `nb${d.batRuns ? '+' + d.batRuns : ''}`, kind: 'extra' };
    case 'BYE':
      return { seq: d.seq, label: `${d.extraRuns}b`, kind: 'extra' };
    case 'LEG_BYE':
      return { seq: d.seq, label: `${d.extraRuns}lb`, kind: 'extra' };
  }
  if (d.isSix) return { seq: d.seq, label: '6', kind: 'six' };
  if (d.isBoundary) return { seq: d.seq, label: '4', kind: 'four' };
  if (d.batRuns === 0) return { seq: d.seq, label: '0', kind: 'dot' };
  return { seq: d.seq, label: String(d.batRuns), kind: 'run' };
}

export class EngineError extends Error {}

/**
 * Validate a delivery against the state. Throws EngineError on any
 * inconsistency so corrupt data can never silently change a scoreboard.
 */
export function validateDelivery(state: MatchState, config: MatchConfig, d: SequencedDelivery): void {
  if (state.completed) throw new EngineError('match already completed');
  if (d.seq <= state.lastSeq) throw new EngineError(`non-increasing seq ${d.seq} <= ${state.lastSeq}`);
  const inn = state.innings[state.currentInnings - 1];
  if (d.innings !== inn.number) throw new EngineError(`innings mismatch ${d.innings} != ${inn.number}`);
  const expectedOver = Math.floor(inn.legalBalls / BALLS_PER_OVER);
  if (d.over !== expectedOver) throw new EngineError(`over mismatch ${d.over} != ${expectedOver}`);
  if (d.ball !== inn.ballsInCurrentOver + 1) throw new EngineError(`ball mismatch ${d.ball} != ${inn.ballsInCurrentOver + 1}`);
  if (d.strikerId !== inn.strikerId || d.nonStrikerId !== inn.nonStrikerId)
    throw new EngineError('batters do not match state');
  if (inn.currentBowlerId && d.bowlerId !== inn.currentBowlerId) throw new EngineError('bowler changed mid-over');
  if (!inn.currentBowlerId && d.bowlerId === inn.lastOverBowlerId)
    throw new EngineError('bowler cannot bowl consecutive overs');
  const legal = d.extraType !== 'WIDE' && d.extraType !== 'NO_BALL';
  if (d.legalDelivery !== legal) throw new EngineError('legalDelivery flag inconsistent with extraType');
  if ((d.extraType === 'WIDE' || d.extraType === 'NO_BALL') && d.extraRuns < 1)
    throw new EngineError('wide/no-ball must carry the 1-run penalty');
  if (d.totalRuns !== d.batRuns + d.extraRuns) throw new EngineError('totalRuns != batRuns + extraRuns');
  if (d.isWicket && !d.dismissalType) throw new EngineError('wicket without dismissal type');
  if (d.isWicket && d.dismissedPlayerId !== inn.strikerId && d.dismissedPlayerId !== inn.nonStrikerId)
    throw new EngineError('dismissed player is not at the crease');
}

/** Pure: returns a new state with the delivery applied. */
export function applyDelivery(state: MatchState, config: MatchConfig, d: SequencedDelivery): MatchState {
  const next = structuredClone(state);
  applyInPlace(next, config, d);
  return next;
}

/** Rebuild a full match state from persisted deliveries. */
export function foldDeliveries(config: MatchConfig, deliveries: SequencedDelivery[]): MatchState {
  const s = createInitialState(config);
  for (const d of deliveries) applyInPlace(s, config, d);
  return s;
}

export function applyInPlace(state: MatchState, config: MatchConfig, d: SequencedDelivery): void {
  validateDelivery(state, config, d);
  const inn = state.innings[state.currentInnings - 1];
  state.lastSeq = d.seq;

  if (!inn.currentBowlerId) {
    inn.currentBowlerId = d.bowlerId;
    inn.overs.push({ over: d.over, bowlerId: d.bowlerId, runs: 0, bowlerRuns: 0, wickets: 0, complete: false });
  }
  const over = inn.overs[inn.overs.length - 1];
  const striker = ensureBatter(inn, config, d.strikerId);
  const bowler = ensureBowler(inn, config, d.bowlerId);
  const partnership = inn.partnerships[inn.partnerships.length - 1];

  // ── runs ────────────────────────────────────────────────────────────────
  inn.runs += d.totalRuns;
  over.runs += d.totalRuns;
  partnership.runs += d.totalRuns;
  inn.deliveriesInCurrentOver += 1;

  switch (d.extraType) {
    case 'WIDE':
      inn.extras.wides += d.extraRuns;
      bowler.wides += d.extraRuns;
      bowler.runs += d.extraRuns;
      over.bowlerRuns += d.extraRuns;
      break;
    case 'NO_BALL':
      inn.extras.noBalls += d.extraRuns;
      bowler.noBalls += 1;
      bowler.runs += d.extraRuns + d.batRuns;
      over.bowlerRuns += d.extraRuns + d.batRuns;
      striker.runs += d.batRuns;
      striker.balls += 1; // the batter faced it
      break;
    case 'BYE':
      inn.extras.byes += d.extraRuns;
      striker.balls += 1;
      break;
    case 'LEG_BYE':
      inn.extras.legByes += d.extraRuns;
      striker.balls += 1;
      break;
    default:
      striker.runs += d.batRuns;
      striker.balls += 1;
      bowler.runs += d.batRuns;
      over.bowlerRuns += d.batRuns;
  }
  inn.extras.total = inn.extras.wides + inn.extras.noBalls + inn.extras.byes + inn.extras.legByes;
  if (d.extraType === 'NONE' || d.extraType === 'NO_BALL') {
    if (d.isSix) striker.sixes += 1;
    else if (d.isBoundary) striker.fours += 1;
  }

  // ── legal ball accounting ─────────────────────────────────────────────
  if (d.legalDelivery) {
    inn.legalBalls += 1;
    inn.ballsInCurrentOver += 1;
    bowler.legalBalls += 1;
    partnership.balls += 1;
    // dot ball for the bowler = no runs charged to them
    if (d.extraType !== 'NONE' || d.batRuns === 0) bowler.dots += 1;
  }

  // ── strike rotation on runs completed ─────────────────────────────────
  if (runsCompleted(d) % 2 === 1) {
    [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];
  }

  // ── wicket ────────────────────────────────────────────────────────────
  if (d.isWicket && d.dismissalType && d.dismissedPlayerId) {
    const out = ensureBatter(inn, config, d.dismissedPlayerId);
    out.isOut = true;
    out.dismissal = dismissalText(config, d.dismissalType, d.bowlerId, d.fielderId);
    inn.wickets += 1;
    over.wickets += 1;
    if (bowlerCredited(d.dismissalType)) bowler.wickets += 1;
    inn.fallOfWickets.push({
      wicketNumber: inn.wickets,
      playerId: out.playerId,
      name: out.name,
      runs: inn.runs,
      legalBalls: inn.legalBalls,
      overs: oversString(inn.legalBalls),
      seq: d.seq,
    });
    partnership.isActive = false;
    const order = config.teams[inn.battingTeamId].players;
    if (inn.wickets < maxWickets(config, inn.battingTeamId) && inn.nextBatterIndex < order.length) {
      const incoming = order[inn.nextBatterIndex++].id;
      ensureBatter(inn, config, incoming);
      if (inn.strikerId === d.dismissedPlayerId) inn.strikerId = incoming;
      else inn.nonStrikerId = incoming;
      inn.partnerships.push({
        wicketNumber: inn.wickets + 1,
        batter1Id: inn.strikerId!,
        batter2Id: inn.nonStrikerId!,
        runs: 0,
        balls: 0,
        isActive: true,
      });
    } else {
      if (inn.strikerId === d.dismissedPlayerId) inn.strikerId = null;
      else inn.nonStrikerId = null;
    }
  }

  inn.recentBalls.push(ballChip(d));
  if (inn.recentBalls.length > 12) inn.recentBalls.splice(0, inn.recentBalls.length - 12);

  // ── over completion ───────────────────────────────────────────────────
  if (d.legalDelivery && inn.ballsInCurrentOver === BALLS_PER_OVER) {
    over.complete = true;
    if (over.bowlerRuns === 0) bowler.maidens += 1;
    inn.lastOverBowlerId = inn.currentBowlerId;
    inn.currentBowlerId = null;
    inn.ballsInCurrentOver = 0;
    inn.deliveriesInCurrentOver = 0;
    [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];
  }

  // ── innings / match completion ────────────────────────────────────────
  if (inn.wickets >= maxWickets(config, inn.battingTeamId)) inn.endReason = 'ALL_OUT';
  else if (inn.target != null && inn.runs >= inn.target) inn.endReason = 'TARGET_REACHED';
  else if (inn.legalBalls >= state.oversPerInnings * BALLS_PER_OVER) inn.endReason = 'OVERS_COMPLETE';

  if (inn.endReason) {
    inn.completed = true;
    partnership.isActive = false;
    const lastPart = inn.partnerships[inn.partnerships.length - 1];
    lastPart.isActive = false;
    if (over && !over.complete && inn.endReason !== 'OVERS_COMPLETE') {
      // innings ended mid-over: over is closed for prediction scoring purposes
      over.complete = true;
    }
    if (inn.number === 1) {
      state.innings.push(newInnings(config, 2, inn.runs + 1));
      state.currentInnings = 2;
    } else {
      finishMatch(state, config);
    }
  }
}

function finishMatch(state: MatchState, config: MatchConfig): void {
  const [i1, i2] = state.innings;
  state.completed = true;
  const t1 = config.teams[i1.battingTeamId];
  const t2 = config.teams[i2.battingTeamId];
  if (i2.runs >= (i2.target ?? Infinity)) {
    const wk = maxWickets(config, i2.battingTeamId) - i2.wickets;
    const ballsLeft = state.oversPerInnings * BALLS_PER_OVER - i2.legalBalls;
    state.winnerTeamId = t2.id;
    state.result = `${t2.name} won by ${wk} wicket${wk === 1 ? '' : 's'}${ballsLeft > 0 ? ` (${ballsLeft} ball${ballsLeft === 1 ? '' : 's'} left)` : ''}`;
  } else if (i2.runs === i1.runs) {
    state.result = 'Match tied';
    state.winnerTeamId = null;
  } else {
    const margin = i1.runs - i2.runs;
    state.winnerTeamId = t1.id;
    state.result = `${t1.name} won by ${margin} run${margin === 1 ? '' : 's'}`;
  }
}

export function currentInnings(state: MatchState): InningsState {
  return state.innings[state.currentInnings - 1];
}

export function bowlerOvers(card: BowlerCard): string {
  return oversString(card.legalBalls);
}

export function economy(card: BowlerCard): number {
  return runRate(card.runs, card.legalBalls);
}

export function strikeRate(card: BatterCard): number {
  return card.balls === 0 ? 0 : round2((card.runs * 100) / card.balls);
}

export type PredictionBucket = '0-5' | '6-10' | '11+';
export const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function bucketFor(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** 10 for exact bucket, 3 for adjacent bucket, 0 otherwise. */
export function predictionPoints(predicted: PredictionBucket, actualRuns: number): { points: number; correct: boolean } {
  const a = BUCKETS.indexOf(bucketFor(actualRuns));
  const p = BUCKETS.indexOf(predicted);
  if (a === p) return { points: 10, correct: true };
  if (Math.abs(a - p) === 1) return { points: 3, correct: false };
  return { points: 0, correct: false };
}
