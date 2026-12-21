export type ExtraType = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export type DismissalType = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED' | 'HIT_WICKET';

export interface PlayerInfo {
  id: string;
  name: string;
  role: string;
  battingOrder: number;
  bowlingRank: number | null;
}

export interface TeamInfo {
  id: string;
  name: string;
  shortName: string;
  color: string;
  players: PlayerInfo[]; // sorted by battingOrder
}

export interface MatchConfig {
  matchId: string;
  oversPerInnings: number;
  /** batting team id for innings 1 and 2 */
  inningsOrder: [string, string];
  teams: Record<string, TeamInfo>;
}

/** A delivery exactly as persisted (minus seq/ids/snapshot). */
export interface DeliveryRecord {
  innings: number;
  over: number;
  ball: number;
  legalDelivery: boolean;
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
  batRuns: number;
  extraType: ExtraType;
  /** Total extras on the delivery INCLUDING the 1-run wide/no-ball penalty. */
  extraRuns: number;
  totalRuns: number;
  isBoundary: boolean;
  isSix: boolean;
  isWicket: boolean;
  dismissalType: DismissalType | null;
  dismissedPlayerId: string | null;
  fielderId: string | null;
  /** Simulated ball-tracking: see Ball.shotAngle / shotDistance in the schema. */
  shotAngle?: number | null;
  shotDistance?: number | null;
}

export interface SequencedDelivery extends DeliveryRecord {
  seq: number;
}

export interface BatterCard {
  playerId: string;
  name: string;
  order: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissal: string | null;
}

export interface BowlerCard {
  playerId: string;
  name: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  wides: number;
  noBalls: number;
  dots: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  playerId: string;
  name: string;
  runs: number;
  legalBalls: number;
  overs: string;
  seq: number;
}

export interface PartnershipState {
  wicketNumber: number;
  batter1Id: string;
  batter2Id: string;
  runs: number;
  balls: number;
  isActive: boolean;
}

export interface BallChip {
  seq: number;
  label: string; // "4", "W", "1wd", "•"
  kind: 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra';
}

export interface OverSummary {
  over: number;
  bowlerId: string;
  runs: number;
  /** Runs charged to the bowler in this over (excludes byes/leg-byes). */
  bowlerRuns: number;
  wickets: number;
  complete: boolean;
}

export interface Extras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  total: number;
}

export interface InningsState {
  number: number;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: Extras;
  target: number | null;
  strikerId: string | null;
  nonStrikerId: string | null;
  /** Bowler of the over in progress (null between overs). */
  currentBowlerId: string | null;
  lastOverBowlerId: string | null;
  /** Legal balls bowled in the current over (0..5); 0 between overs. */
  ballsInCurrentOver: number;
  /** Deliveries (legal or not) in the current over. */
  deliveriesInCurrentOver: number;
  nextBatterIndex: number;
  batting: BatterCard[];
  bowling: BowlerCard[];
  fallOfWickets: FallOfWicket[];
  partnerships: PartnershipState[];
  overs: OverSummary[];
  recentBalls: BallChip[];
  completed: boolean;
  endReason: 'ALL_OUT' | 'OVERS_COMPLETE' | 'TARGET_REACHED' | null;
}

export interface MatchState {
  matchId: string;
  oversPerInnings: number;
  lastSeq: number;
  innings: InningsState[];
  currentInnings: number; // 1-based
  completed: boolean;
  result: string | null;
  winnerTeamId: string | null;
}
