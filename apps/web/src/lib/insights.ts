/**
 * Derived match insights for the Highlights, Matchups and Match Info tabs.
 * Pure functions over stored ball records: nothing is estimated or invented.
 */
import type { BallEvent } from './types';

/** Balls a batter faced: everything except wides. */
export const facedBall = (b: BallEvent) => b.extraType !== 'WIDE';
/** Runs charged to the bowler: bat runs plus wides and no-balls (not byes or leg byes). */
export const bowlerRuns = (b: BallEvent) => b.batRuns + (b.extraType === 'WIDE' || b.extraType === 'NO_BALL' ? b.extras : 0);
/** Wickets credited to the bowler (run outs are not). */
export const bowlerWicket = (b: BallEvent) => b.wicket && b.dismissalType !== 'RUN_OUT' && b.dismissalType !== 'RETIRED';

// ---------------------------------------------------------------- highlights
export type HighlightFilter = 'all' | 'six' | 'four' | 'wicket';
export function highlightKind(b: BallEvent): Exclude<HighlightFilter, 'all'> | null {
  if (b.wicket) return 'wicket';
  if (b.extraType === 'BYE' || b.extraType === 'LEG_BYE') return null;
  if (b.isSix) return 'six';
  if (b.isBoundary) return 'four';
  return null;
}
export function highlights(balls: BallEvent[], filter: HighlightFilter, innings?: number) {
  return balls.filter((b) => {
    if (innings && b.innings !== innings) return false;
    const k = highlightKind(b);
    return k !== null && (filter === 'all' || filter === k);
  });
}

// ---------------------------------------------------------------- matchups
export interface Matchup { batterId: string; bowlerId: string; runs: number; balls: number; dots: number; fours: number; sixes: number; out: boolean; dismissal: string | null }

export function matchups(balls: BallEvent[], innings: number) {
  const map = new Map<string, Matchup>();
  const batters: string[] = [];
  const bowlers: string[] = [];
  for (const b of balls) {
    if (b.innings !== innings) continue;
    if (!batters.includes(b.strikerId)) batters.push(b.strikerId);
    if (!bowlers.includes(b.bowlerId)) bowlers.push(b.bowlerId);
    const key = `${b.strikerId}|${b.bowlerId}`;
    const m = map.get(key) ?? { batterId: b.strikerId, bowlerId: b.bowlerId, runs: 0, balls: 0, dots: 0, fours: 0, sixes: 0, out: false, dismissal: null };
    m.runs += b.batRuns;
    if (facedBall(b)) {
      m.balls += 1;
      if (b.batRuns === 0 && !b.wicket) m.dots += 1;
    }
    if (highlightKind(b) === 'four') m.fours += 1;
    if (highlightKind(b) === 'six') m.sixes += 1;
    if (bowlerWicket(b) && b.dismissedPlayerId === b.strikerId) {
      m.out = true;
      m.dismissal = b.dismissalType;
    }
    map.set(key, m);
  }
  const all = [...map.values()];
  const strikeRate = (m: Matchup) => (m.balls ? (m.runs * 100) / m.balls : 0);
  const winning = all.filter((m) => m.balls >= 4).sort((a, b) => strikeRate(b) - strikeRate(a) || b.runs - a.runs)[0] ?? null;
  const bowling = [...all].filter((m) => m.balls >= 4 || m.out).sort((a, b) => Number(b.out) - Number(a.out) || strikeRate(a) - strikeRate(b) || b.dots - a.dots)[0] ?? null;
  return { batters, bowlers, get: (bat: string, bowl: string) => map.get(`${bat}|${bowl}`) ?? null, all, best: { batter: winning, bowler: bowling } };
}
export const strikeRate = (runs: number, balls: number) => (balls ? Math.round((runs * 1000) / balls) / 10 : 0);

// ---------------------------------------------------------------- phases
export const PHASES = [
  { id: 'powerplay', label: 'Powerplay', from: 0, to: 5 },
  { id: 'middle', label: 'Middle overs', from: 6, to: 14 },
  { id: 'death', label: 'Death overs', from: 15, to: 19 },
] as const;

/** Phase splits for a T20 innings (over numbers are 0-based, like the ball feed). Scaled for shorter formats. */
export function phaseSplits(balls: BallEvent[], innings: number, oversPerInnings: number) {
  const scale = oversPerInnings / 20;
  return PHASES.map((p) => {
    const from = Math.round(p.from * scale);
    const to = p.id === 'death' ? oversPerInnings - 1 : Math.round((p.to + 1) * scale) - 1;
    const inPhase = balls.filter((b) => b.innings === innings && b.over >= from && b.over <= to);
    const legal = inPhase.filter((b) => b.legalDelivery).length;
    const runs = inPhase.reduce((s, b) => s + b.runs, 0);
    return {
      ...p,
      overs: `${from + 1}–${to + 1}`,
      runs,
      wickets: inPhase.filter((b) => b.wicket).length,
      legal,
      boundaries: inPhase.filter((b) => highlightKind(b) === 'four' || highlightKind(b) === 'six').length,
      dots: inPhase.filter((b) => b.legalDelivery && b.runs === 0 && !b.wicket).length,
      runRate: legal ? Math.round((runs * 60) / legal) / 10 : 0,
      started: inPhase.length > 0,
      complete: legal >= (to - from + 1) * 6,
    };
  });
}
