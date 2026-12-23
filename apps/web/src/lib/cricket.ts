/**
 * Client-side cricket maths for visuals: field geometry for shot maps, and a
 * transparent statistical win estimate. Everything here is derived from the
 * scoreboard and ball records; nothing comes from an AI model.
 */
import type { BallEvent, Scoreboard } from './types';

// ---------------------------------------------------------------- geometry
/** Field drawing space: a 200×200 viewBox, ground centred at (100,100). */
export const FIELD = { cx: 100, cy: 100, rope: 84, ring: 46, batter: { x: 100, y: 111 } } as const;

/**
 * Landing point of a shot. Angle is degrees clockwise from straight down the
 * ground (top of the picture), distance is % of the way to the rope along
 * that line (the batter is off-centre, so each direction has its own length).
 */
export function shotPoint(angle: number, distance: number) {
  const rad = (angle * Math.PI) / 180;
  const ux = Math.sin(rad);
  const uy = -Math.cos(rad);
  const px = FIELD.batter.x - FIELD.cx;
  const py = FIELD.batter.y - FIELD.cy;
  const b = px * ux + py * uy;
  const toRope = -b + Math.sqrt(b * b - (px * px + py * py) + FIELD.rope * FIELD.rope);
  const r = (Math.min(distance, 128) / 100) * toRope;
  let x = FIELD.batter.x + ux * r;
  let y = FIELD.batter.y + uy * r;
  // keep landings in the stands inside the drawing
  const fromCentre = Math.hypot(x - FIELD.cx, y - FIELD.cy);
  if (fromCentre > 95) {
    x = FIELD.cx + ((x - FIELD.cx) / fromCentre) * 95;
    y = FIELD.cy + ((y - FIELD.cy) / fromCentre) * 95;
  }
  return { x, y };
}

export type ShotKind = 'dot' | 'run' | 'four' | 'six' | 'wicket';
export const SHOT_COLORS: Record<ShotKind, string> = {
  dot: '#64748B',
  run: '#35A7FF',
  four: '#00E5A8',
  six: '#FFC857',
  wicket: '#FF5C7A',
};
export function shotKind(b: Pick<BallEvent, 'wicket' | 'isSix' | 'isBoundary' | 'batRuns' | 'extraType'>): ShotKind {
  if (b.wicket) return 'wicket';
  if (b.isSix && b.extraType !== 'BYE' && b.extraType !== 'LEG_BYE') return 'six';
  if (b.isBoundary && b.extraType !== 'BYE' && b.extraType !== 'LEG_BYE') return 'four';
  return b.batRuns > 0 ? 'run' : 'dot';
}

export function hasShot(b: BallEvent): b is BallEvent & { shotAngle: number; shotDistance: number } {
  return b.shotAngle != null && b.shotDistance != null;
}

export function regionName(angle: number): string {
  const a = ((angle % 360) + 360) % 360;
  if (a < 14 || a >= 346) return 'Straight';
  if (a < 44) return 'Long-off';
  if (a < 80) return 'Cover';
  if (a < 118) return 'Point';
  if (a < 170) return 'Third man';
  if (a < 235) return 'Fine leg';
  if (a < 280) return 'Square leg';
  if (a < 318) return 'Midwicket';
  return 'Long-on';
}
export const isOffSide = (angle: number) => {
  const a = ((angle % 360) + 360) % 360;
  return a > 0 && a < 180;
};

/** Rough metres for a six, assuming a 70 m boundary (display only, marked "est."). */
export const sixMetres = (distance: number) => Math.round(distance * 0.7);

// ---------------------------------------------------------------- win estimate
function erf(x: number) {
  // Abramowitz–Stegun 7.1.26
  const s = Math.sign(x);
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}
const phi = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));

/** Share of a T20 innings' scoring power left with w wickets down. */
const WICKET_FACTOR = [1, 0.96, 0.92, 0.86, 0.79, 0.7, 0.6, 0.48, 0.35, 0.2, 0];
const PAR_RATE = 8.9; // runs per over a set side scores with all wickets in hand

/** Probability the chasing side gets `need` runs from `ballsLeft` balls with `wicketsDown` lost. */
export function chaseProbability(need: number, ballsLeft: number, wicketsDown: number): number {
  if (need <= 0) return 1;
  if (wicketsDown >= 10 || ballsLeft <= 0) return 0;
  const expected = (ballsLeft / 6) * PAR_RATE * WICKET_FACTOR[wicketsDown];
  const sd = 4 + Math.sqrt(ballsLeft) * 1.7;
  return Math.min(0.995, Math.max(0.005, phi((expected - need + 0.5) / sd)));
}

export interface WinEstimate {
  battingPct: number;
  bowlingPct: number;
  mode: 'chase' | 'first' | 'done';
  projected?: Array<{ label: string; runs: number }>;
}

export function winEstimate(sb: Scoreboard): WinEstimate | null {
  const total = sb.oversPerInnings * 6;
  if (sb.status === 'COMPLETED') {
    if (!sb.winnerTeamId) return { battingPct: 50, bowlingPct: 50, mode: 'done' };
    const bat = sb.winnerTeamId === sb.battingTeam.id ? 100 : 0;
    return { battingPct: bat, bowlingPct: 100 - bat, mode: 'done' };
  }
  const ballsLeft = Math.max(0, total - sb.legalBalls);
  if (sb.target != null && sb.runsNeeded != null) {
    const p = chaseProbability(sb.runsNeeded, ballsLeft, sb.wickets);
    return { battingPct: Math.round(p * 100), bowlingPct: 100 - Math.round(p * 100), mode: 'chase' };
  }
  const p = firstInningsProbability(sb.runs, sb.legalBalls, sb.wickets, total);
  const crr = sb.legalBalls ? (sb.runs / sb.legalBalls) * 6 : PAR_RATE;
  const rates = [Math.max(0, Number(crr.toFixed(1))), 8, 10, 12];
  const projected = rates.map((r, i) => ({ label: i === 0 ? `CRR ${r.toFixed(1)}` : `${r} rpo`, runs: Math.round(sb.runs + (ballsLeft / 6) * r) }));
  return { battingPct: Math.round(p * 100), bowlingPct: 100 - Math.round(p * 100), mode: 'first', projected };
}

/** Projected first-innings total: the current rate counts for more as the innings goes on. */
export function projectedTotal(runs: number, legalBalls: number, wicketsDown: number, totalBalls: number): number {
  const ballsLeft = Math.max(0, totalBalls - legalBalls);
  const crr = legalBalls ? (runs / legalBalls) * 6 : PAR_RATE;
  const progress = totalBalls ? legalBalls / totalBalls : 0;
  const rate = (crr * progress + PAR_RATE * (1 - progress)) * WICKET_FACTOR[Math.min(10, wicketsDown)];
  return runs + (ballsLeft / 6) * rate;
}

/**
 * Batting-first side's win probability: projected total against par. The
 * spread covers both the rest of this innings and the whole chase, so early
 * in the match the estimate stays close to even.
 */
export function firstInningsProbability(runs: number, legalBalls: number, wicketsDown: number, totalBalls: number): number {
  const ballsLeft = Math.max(0, totalBalls - legalBalls);
  const par = (totalBalls / 6) * PAR_RATE * 0.93;
  const sd = 24 + Math.sqrt(ballsLeft) * 2.2;
  const z = (projectedTotal(runs, legalBalls, wicketsDown, totalBalls) - par) / sd;
  return Math.min(0.9, Math.max(0.1, phi(z)));
}

/** Batting-first side's win % after every delivery of the first innings (for the worm). */
export function firstInningsWorm(balls: BallEvent[], oversPerInnings: number): Array<{ seq: number; legalBalls: number; pct: number; wicket: boolean }> {
  const total = oversPerInnings * 6;
  const out = [{ seq: 0, legalBalls: 0, pct: Math.round(firstInningsProbability(0, 0, 0, total) * 100), wicket: false }];
  for (const b of balls) {
    if (b.innings !== 1) continue;
    out.push({ seq: b.seq, legalBalls: b.score.legalBalls, pct: Math.round(firstInningsProbability(b.score.runs, b.score.legalBalls, b.score.wickets, total) * 100), wicket: b.wicket });
  }
  return out;
}

/** Chasing side's win % after every delivery of the chase (for the worm). */
export function chaseWorm(balls: BallEvent[], target: number, oversPerInnings: number): Array<{ seq: number; legalBalls: number; pct: number; wicket: boolean }> {
  const total = oversPerInnings * 6;
  const out = [{ seq: 0, legalBalls: 0, pct: Math.round(chaseProbability(target, total, 0) * 100), wicket: false }];
  for (const b of balls) {
    if (b.innings !== 2) continue;
    const p = chaseProbability(target - b.score.runs, total - b.score.legalBalls, b.score.wickets);
    out.push({ seq: b.seq, legalBalls: b.score.legalBalls, pct: Math.round(p * 100), wicket: b.wicket });
  }
  return out;
}
