import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  bucketFor,
  createInitialState,
  currentInnings,
  EngineError,
  foldDeliveries,
  oversString,
  predictionPoints,
  requiredRunRate,
  runRate,
} from '../src/cricket/engine';
import { generateDelivery, rngFor } from '../src/cricket/generator';
import type { DeliveryRecord, MatchConfig, MatchState, SequencedDelivery } from '../src/cricket/types';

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

const cfg = (overs = 20): MatchConfig => ({ matchId: 't', oversPerInnings: overs, inningsOrder: ['a', 'b'], teams: { a: team('a'), b: team('b') } });

/** Build the next delivery from state with overrides (keeps batters/over consistent). */
function next(state: MatchState, over: Partial<DeliveryRecord>, bowler = 'b11'): SequencedDelivery {
  const inn = currentInnings(state);
  const base = {
    innings: inn.number,
    over: Math.floor(inn.legalBalls / 6),
    ball: inn.ballsInCurrentOver + 1,
    strikerId: inn.strikerId!,
    nonStrikerId: inn.nonStrikerId!,
    bowlerId: inn.currentBowlerId ?? (inn.lastOverBowlerId === bowler ? 'b10' : bowler),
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
  const legal = base.extraType !== 'WIDE' && base.extraType !== 'NO_BALL';
  return { ...base, legalDelivery: legal, totalRuns: base.batRuns + base.extraRuns, seq: state.lastSeq + 1 };
}

function play(state: MatchState, c: MatchConfig, d: Partial<DeliveryRecord>) {
  return applyDelivery(state, c, next(state, d));
}

describe('cricket engine', () => {
  const c = cfg();

  it('legal delivery increments legal balls and batter balls', () => {
    const s = play(createInitialState(c), c, { batRuns: 2 });
    const inn = currentInnings(s);
    expect(inn.legalBalls).toBe(1);
    expect(inn.runs).toBe(2);
    expect(inn.batting[0].balls).toBe(1);
    expect(inn.batting[0].runs).toBe(2);
    expect(inn.bowling[0].legalBalls).toBe(1);
  });

  it('wide is not a legal delivery and adds one run to extras', () => {
    const s = play(createInitialState(c), c, { extraType: 'WIDE', extraRuns: 1 });
    const inn = currentInnings(s);
    expect(inn.legalBalls).toBe(0);
    expect(inn.runs).toBe(1);
    expect(inn.extras.wides).toBe(1);
    expect(inn.batting[0].balls).toBe(0); // a wide is not a ball faced
    expect(inn.bowling[0].runs).toBe(1);
    expect(oversString(inn.legalBalls)).toBe('0.0');
  });

  it('no-ball is not legal; batter is credited runs off the bat and the ball faced', () => {
    const s = play(createInitialState(c), c, { extraType: 'NO_BALL', extraRuns: 1, batRuns: 4, isBoundary: true });
    const inn = currentInnings(s);
    expect(inn.legalBalls).toBe(0);
    expect(inn.runs).toBe(5);
    expect(inn.extras.noBalls).toBe(1);
    expect(inn.batting[0].runs).toBe(4);
    expect(inn.batting[0].fours).toBe(1);
    expect(inn.batting[0].balls).toBe(1);
    expect(inn.bowling[0].runs).toBe(5);
  });

  it('byes and leg-byes are legal deliveries not charged to the bowler', () => {
    let s = play(createInitialState(c), c, { extraType: 'BYE', extraRuns: 2 });
    s = play(s, c, { extraType: 'LEG_BYE', extraRuns: 4, isBoundary: true });
    const inn = currentInnings(s);
    expect(inn.legalBalls).toBe(2);
    expect(inn.runs).toBe(6);
    expect(inn.extras.byes).toBe(2);
    expect(inn.extras.legByes).toBe(4);
    expect(inn.bowling[0].runs).toBe(0);
    expect(inn.batting[0].runs).toBe(0);
  });

  it('boundary four and six are credited to the batter', () => {
    let s = play(createInitialState(c), c, { batRuns: 4, isBoundary: true });
    s = play(s, c, { batRuns: 6, isBoundary: true, isSix: true });
    const b = currentInnings(s).batting[0];
    expect(b.runs).toBe(10);
    expect(b.fours).toBe(1);
    expect(b.sixes).toBe(1);
    expect(currentInnings(s).strikerId).toBe('a1'); // no rotation on boundaries
  });

  it('wicket: batter out, next batter comes in at the same end, FOW and partnership recorded', () => {
    let s = play(createInitialState(c), c, { batRuns: 1 }); // a2 now on strike
    s = play(s, c, { isWicket: true, dismissalType: 'CAUGHT', dismissedPlayerId: 'a2', fielderId: 'b3' });
    const inn = currentInnings(s);
    expect(inn.wickets).toBe(1);
    expect(inn.strikerId).toBe('a3');
    expect(inn.nonStrikerId).toBe('a1');
    expect(inn.batting.find((b) => b.playerId === 'a2')!.dismissal).toBe('c B Player 3 b B Player 11');
    expect(inn.bowling[0].wickets).toBe(1);
    expect(inn.fallOfWickets[0]).toMatchObject({ wicketNumber: 1, runs: 1, legalBalls: 2 });
    expect(inn.partnerships).toHaveLength(2);
    expect(inn.partnerships[0]).toMatchObject({ runs: 1, balls: 2, isActive: false });
  });

  it('run out is not credited to the bowler', () => {
    const s = play(createInitialState(c), c, { isWicket: true, dismissalType: 'RUN_OUT', dismissedPlayerId: 'a2', fielderId: 'b2', batRuns: 1 });
    const inn = currentInnings(s);
    expect(inn.wickets).toBe(1);
    expect(inn.bowling[0].wickets).toBe(0);
    expect(inn.runs).toBe(1);
  });

  it('strike rotates on odd runs (incl. byes and runs on a wide) and not on even runs', () => {
    let s = play(createInitialState(c), c, { batRuns: 1 });
    expect(currentInnings(s).strikerId).toBe('a2');
    s = play(s, c, { batRuns: 2 });
    expect(currentInnings(s).strikerId).toBe('a2');
    s = play(s, c, { extraType: 'LEG_BYE', extraRuns: 1 });
    expect(currentInnings(s).strikerId).toBe('a1');
    s = play(s, c, { extraType: 'WIDE', extraRuns: 2 }); // wide + 1 run completed
    expect(currentInnings(s).strikerId).toBe('a2');
    s = play(s, c, { extraType: 'WIDE', extraRuns: 1 }); // plain wide: no runs run
    expect(currentInnings(s).strikerId).toBe('a2');
  });

  it('over completes after 6 legal balls only; strike rotates and bowler resets', () => {
    let s = createInitialState(c);
    for (let i = 0; i < 5; i++) s = play(s, c, {});
    s = play(s, c, { extraType: 'WIDE', extraRuns: 1 });
    s = play(s, c, { extraType: 'NO_BALL', extraRuns: 1 });
    expect(currentInnings(s).legalBalls).toBe(5);
    expect(currentInnings(s).currentBowlerId).toBe('b11');
    s = play(s, c, {}); // 6th legal ball
    const inn = currentInnings(s);
    expect(inn.legalBalls).toBe(6);
    expect(oversString(inn.legalBalls)).toBe('1.0');
    expect(inn.currentBowlerId).toBeNull();
    expect(inn.lastOverBowlerId).toBe('b11');
    expect(inn.strikerId).toBe('a2'); // end-of-over rotation
    expect(inn.overs[0]).toMatchObject({ over: 0, complete: true, runs: 2 });
  });

  it('same bowler cannot bowl consecutive overs', () => {
    let s = createInitialState(c);
    for (let i = 0; i < 6; i++) s = play(s, c, {});
    const bad = next(s, { bowlerId: 'b11' });
    expect(() => applyDelivery(s, c, bad)).toThrow(EngineError);
  });

  it('rejects inconsistent records (illegal flagged legal, wrong over, duplicate seq)', () => {
    const s = createInitialState(c);
    expect(() => applyDelivery(s, c, { ...next(s, { extraType: 'WIDE', extraRuns: 1 }), legalDelivery: true })).toThrow(EngineError);
    expect(() => applyDelivery(s, c, { ...next(s, {}), over: 3 })).toThrow(EngineError);
    const s1 = play(s, c, {});
    expect(() => applyDelivery(s1, c, { ...next(s1, {}), seq: 1 })).toThrow(/non-increasing seq/);
  });

  it('run rate and over calculation: 19.5 overs = 119 legal balls', () => {
    expect(oversString(119)).toBe('19.5');
    expect(oversString(120)).toBe('20.0');
    expect(runRate(156, 110)).toBe(8.51);
    expect(runRate(0, 0)).toBe(0);
    expect(requiredRunRate(170, 120, 90, 20)).toBe(10); // 50 off 30
    expect(requiredRunRate(170, 171, 90, 20)).toBe(0);
  });

  it('innings ends at configured overs and never exceeds them; target set for innings 2', () => {
    const c2 = cfg(2);
    let s = createInitialState(c2);
    for (let i = 0; i < 12; i++) s = applyDelivery(s, c2, next(s, { batRuns: 1 }, i < 6 ? 'b11' : 'b10'));
    expect(s.innings[0].completed).toBe(true);
    expect(s.innings[0].endReason).toBe('OVERS_COMPLETE');
    expect(s.innings[0].legalBalls).toBe(12);
    expect(s.currentInnings).toBe(2);
    expect(s.innings[1].target).toBe(13);
    expect(() => applyDelivery(s, c2, { ...next(s, {}), innings: 1 })).toThrow(EngineError);
  });

  it('chase ends the moment the target is reached and the result is computed', () => {
    const c1 = cfg(1);
    let s = createInitialState(c1);
    for (let i = 0; i < 6; i++) s = play(s, c1, {}); // 0/0 in innings 1 → target 1
    s = applyDelivery(s, c1, next(s, { batRuns: 4, isBoundary: true }, 'a11'));
    expect(s.completed).toBe(true);
    expect(s.innings[1].endReason).toBe('TARGET_REACHED');
    expect(s.result).toBe('B XI won by 10 wickets (5 balls left)');
  });

  it('all out ends the innings', () => {
    let s = createInitialState(c);
    for (let w = 0; w < 10; w++) {
      const inn = currentInnings(s);
      s = play(s, c, { isWicket: true, dismissalType: 'BOWLED', dismissedPlayerId: inn.strikerId! });
    }
    expect(s.innings[0].endReason).toBe('ALL_OUT');
    expect(s.innings[0].wickets).toBe(10);
    expect(s.currentInnings).toBe(2);
  });

  it('a full generated match is internally consistent and fold == incremental', () => {
    let s = createInitialState(c);
    const log: SequencedDelivery[] = [];
    while (!s.completed) {
      const d = { ...generateDelivery(s, c, rngFor(7, s.lastSeq + 1)), seq: s.lastSeq + 1 };
      log.push(d);
      s = applyDelivery(s, c, d);
    }
    for (const inn of s.innings) {
      const legal = log.filter((d) => d.innings === inn.number && d.legalDelivery).length;
      expect(inn.legalBalls).toBe(legal);
      expect(inn.legalBalls).toBeLessThanOrEqual(120);
      expect(inn.runs).toBe(log.filter((d) => d.innings === inn.number).reduce((t, d) => t + d.totalRuns, 0));
      const batterRuns = inn.batting.reduce((t, b) => t + b.runs, 0);
      expect(batterRuns + inn.extras.total).toBe(inn.runs);
      const bowlerRuns = inn.bowling.reduce((t, b) => t + b.runs, 0);
      expect(bowlerRuns + inn.extras.byes + inn.extras.legByes).toBe(inn.runs);
      expect(inn.bowling.every((b) => b.legalBalls <= 24)).toBe(true); // 4-over quota
    }
    expect(foldDeliveries(c, log)).toEqual(s);
    expect(s.result).toBeTruthy();
  });

  it('prediction buckets and points: exact 10, adjacent 3, otherwise 0', () => {
    expect(bucketFor(0)).toBe('0-5');
    expect(bucketFor(5)).toBe('0-5');
    expect(bucketFor(6)).toBe('6-10');
    expect(bucketFor(10)).toBe('6-10');
    expect(bucketFor(11)).toBe('11+');
    expect(predictionPoints('6-10', 8)).toEqual({ points: 10, correct: true });
    expect(predictionPoints('6-10', 2)).toEqual({ points: 3, correct: false });
    expect(predictionPoints('6-10', 14)).toEqual({ points: 3, correct: false });
    expect(predictionPoints('0-5', 14)).toEqual({ points: 0, correct: false });
  });
});
