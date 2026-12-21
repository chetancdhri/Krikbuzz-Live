/**
 * Realistic delivery generator. Given the current state it picks a bowler
 * (respecting "no consecutive overs" and the per-bowler over quota) and an
 * outcome drawn from phase-dependent T20 distributions.
 *
 * Randomness comes from a seeded PRNG (mulberry32) keyed on the match seed and
 * the next seq, so a given match is fully reproducible.
 */
import { BALLS_PER_OVER, currentInnings } from './engine';
import type { DeliveryRecord, DismissalType, ExtraType, MatchConfig, MatchState } from './types';

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngFor(matchSeed: number, seq: number): Rng {
  return mulberry32((matchSeed * 100003 + seq * 7919) >>> 0);
}

function pick<T>(rng: Rng, weighted: Array<[T, number]>): T {
  const total = weighted.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [v, w] of weighted) {
    if ((r -= w) < 0) return v;
  }
  return weighted[weighted.length - 1][0];
}

export function maxOversPerBowler(oversPerInnings: number): number {
  return Math.max(1, Math.ceil(oversPerInnings / 5));
}

export function chooseBowler(state: MatchState, config: MatchConfig, rng: Rng): string {
  const inn = currentInnings(state);
  if (inn.currentBowlerId) return inn.currentBowlerId;
  const team = config.teams[inn.bowlingTeamId];
  const quota = maxOversPerBowler(config.oversPerInnings);
  const oversBy = (id: string) => inn.overs.filter((o) => o.bowlerId === id).length;
  const bowlers = team.players.filter((p) => p.bowlingRank != null);
  let eligible = bowlers.filter((p) => p.id !== inn.lastOverBowlerId && oversBy(p.id) < quota);
  if (eligible.length === 0) eligible = team.players.filter((p) => p.id !== inn.lastOverBowlerId);
  return pick(
    rng,
    eligible.map((p) => [p.id, (10 - Math.min(9, p.bowlingRank ?? 9)) * (quota - Math.min(quota - 0.5, oversBy(p.id)))]),
  );
}

type Phase = 'powerplay' | 'middle' | 'death';

function phaseFor(over: number, overs: number): Phase {
  if (over < Math.min(6, Math.ceil(overs * 0.3))) return 'powerplay';
  if (over >= overs - Math.max(1, Math.floor(overs * 0.2))) return 'death';
  return 'middle';
}

const RUNS: Record<Phase, Array<[number, number]>> = {
  powerplay: [[0, 38], [1, 30], [2, 8], [3, 1], [4, 17], [6, 6]],
  middle: [[0, 34], [1, 39], [2, 10], [3, 1], [4, 11], [6, 5]],
  death: [[0, 28], [1, 33], [2, 10], [3, 1], [4, 17], [6, 11]],
};

const WICKET_RATE: Record<Phase, number> = { powerplay: 0.045, middle: 0.042, death: 0.065 };

export function generateDelivery(state: MatchState, config: MatchConfig, rng: Rng): DeliveryRecord {
  const inn = currentInnings(state);
  if (inn.completed || state.completed) throw new Error('cannot bowl: innings/match complete');
  const bowlerId = chooseBowler(state, config, rng);
  const over = Math.floor(inn.legalBalls / BALLS_PER_OVER);
  const phase = phaseFor(over, config.oversPerInnings);
  const base: DeliveryRecord = {
    innings: inn.number,
    over,
    ball: inn.ballsInCurrentOver + 1,
    legalDelivery: true,
    strikerId: inn.strikerId!,
    nonStrikerId: inn.nonStrikerId!,
    bowlerId,
    batRuns: 0,
    extraType: 'NONE',
    extraRuns: 0,
    totalRuns: 0,
    isBoundary: false,
    isSix: false,
    isWicket: false,
    dismissalType: null,
    dismissedPlayerId: null,
    fielderId: null,
  };

  const bowlingTeam = config.teams[inn.bowlingTeamId].players;
  const fielders = bowlingTeam.filter((p) => p.id !== bowlerId);
  const keeper = bowlingTeam.find((p) => p.role === 'WK') ?? fielders[0];

  const kind = pick<ExtraType | 'WICKET' | 'BAT'>(rng, [
    ['WIDE', 0.03],
    ['NO_BALL', 0.01],
    ['BYE', 0.01],
    ['LEG_BYE', 0.02],
    ['WICKET', WICKET_RATE[phase]],
    ['BAT', 1 - 0.07 - WICKET_RATE[phase]],
  ]);

  const finish = (d: DeliveryRecord): DeliveryRecord => {
    d.totalRuns = d.batRuns + d.extraRuns;
    d.legalDelivery = d.extraType !== 'WIDE' && d.extraType !== 'NO_BALL';
    return d;
  };

  switch (kind) {
    case 'WIDE': {
      const extra = pick(rng, [[0, 85], [1, 10], [4, 5]]);
      return finish({ ...base, extraType: 'WIDE', extraRuns: 1 + extra, isBoundary: extra === 4 });
    }
    case 'NO_BALL': {
      const bat = pick(rng, RUNS[phase]);
      return finish({ ...base, extraType: 'NO_BALL', extraRuns: 1, batRuns: bat, isBoundary: bat >= 4, isSix: bat === 6 });
    }
    case 'BYE':
    case 'LEG_BYE': {
      const r = pick(rng, [[1, 72], [2, 10], [4, 18]]);
      return finish({ ...base, extraType: kind, extraRuns: r, isBoundary: r === 4 });
    }
    case 'WICKET': {
      const type = pick<DismissalType>(rng, [
        ['CAUGHT', 55],
        ['BOWLED', 18],
        ['LBW', 14],
        ['RUN_OUT', 8],
        ['STUMPED', 4],
        ['HIT_WICKET', 1],
      ]);
      const d: DeliveryRecord = { ...base, isWicket: true, dismissalType: type, dismissedPlayerId: base.strikerId };
      if (type === 'CAUGHT') d.fielderId = rng() < 0.08 ? bowlerId : fielders[Math.floor(rng() * fielders.length)].id;
      if (type === 'STUMPED') d.fielderId = keeper.id;
      if (type === 'RUN_OUT') {
        d.fielderId = fielders[Math.floor(rng() * fielders.length)].id;
        d.batRuns = rng() < 0.5 ? 1 : 0;
        // after an odd number of completed runs the batters have crossed;
        // either batter can be run out
        d.dismissedPlayerId = rng() < 0.6 ? base.strikerId : base.nonStrikerId;
      }
      return finish(d);
    }
    default: {
      const runs = pick(rng, RUNS[phase]);
      return finish({ ...base, batRuns: runs, isBoundary: runs === 4 || runs === 6, isSix: runs === 6 });
    }
  }
}

/**
 * Where the ball went, for the field view and wagon wheels. Drawn from its own
 * random stream (so adding it never changes the outcome sequence of a match)
 * and constrained by the outcome: a six clears the rope, a four reaches it, a
 * dot is fielded in the ring. Deliveries the batter did not hit have no shot.
 */
const ZONES: Array<[number, number, number]> = [
  // [centre angle, spread, weight] — weights tuned for a right-hander
  [0, 12, 6], // straight
  [28, 12, 10], // long-off / mid-off
  [62, 14, 14], // cover / extra cover
  [98, 12, 10], // point
  [140, 16, 6], // third man
  [212, 16, 7], // fine leg
  [262, 12, 12], // square leg
  [300, 14, 16], // midwicket
  [334, 12, 12], // long-on / mid-on
];
const SIX_ZONES: Array<[number, number, number]> = [
  [0, 12, 10], [28, 12, 10], [62, 14, 6], [212, 16, 4], [262, 12, 8], [300, 14, 22], [334, 12, 20],
];

export function shotFor(d: DeliveryRecord, rng: Rng): { shotAngle: number | null; shotDistance: number | null } {
  const none = { shotAngle: null, shotDistance: null };
  if (d.extraType === 'WIDE' || d.extraType === 'BYE' || d.extraType === 'LEG_BYE') return none;
  if (d.isWicket && d.dismissalType !== 'CAUGHT' && d.dismissalType !== 'RUN_OUT') return none;
  const zones = d.isSix ? SIX_ZONES : ZONES;
  const [centre, spread] = pick(rng, zones.map((z) => [z, z[2]] as [typeof z, number]));
  const angle = Math.round((centre + (rng() * 2 - 1) * spread + 360) % 360);
  const between = (lo: number, hi: number) => Math.round(lo + rng() * (hi - lo));
  let distance: number;
  if (d.isSix) distance = between(108, 128);
  else if (d.isBoundary) distance = 100;
  else if (d.isWicket && d.dismissalType === 'CAUGHT') distance = rng() < 0.3 ? between(18, 40) : between(70, 96);
  else if (d.batRuns === 0) {
    if (rng() < 0.45) return none; // left alone or beaten
    distance = between(8, 34);
  } else if (d.batRuns === 1) distance = between(22, 58);
  else if (d.batRuns === 2) distance = between(55, 84);
  else distance = between(78, 95);
  return { shotAngle: angle, shotDistance: distance };
}

/** Plain-English fielding region for an angle, used in descriptions. */
export function shotRegion(angle: number): string {
  const a = ((angle % 360) + 360) % 360;
  if (a < 14 || a >= 346) return 'straight down the ground';
  if (a < 44) return 'wide of long-off';
  if (a < 80) return 'through the covers';
  if (a < 118) return 'square on the off side';
  if (a < 170) return 'down to third man';
  if (a < 235) return 'fine on the leg side';
  if (a < 280) return 'behind square on the leg side';
  if (a < 318) return 'through midwicket';
  return 'towards long-on';
}

/** Separate random stream for tracking data. */
export function shotRngFor(matchSeed: number, seq: number): Rng {
  return mulberry32(((matchSeed ^ 0x5bd1e995) * 31337 + seq * 104729) >>> 0);
}
