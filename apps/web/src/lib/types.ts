export type Role = 'fan' | 'admin';
export interface User { id: string; name: string; email: string; role: Role }
export interface TeamRef { id: string; name: string; shortName: string; color: string }
export interface Player { id: string; name: string; role: string; battingOrder: number; bowlingRank: number | null }
export interface Team extends TeamRef { players: Player[] }

export interface MatchListItem {
  id: string; title: string; venue: string; format: string;
  status: 'UPCOMING' | 'LIVE' | 'PAUSED' | 'COMPLETED';
  simStatus: 'RUNNING' | 'PAUSED' | 'STOPPED';
  isDemo: boolean; edition: number; oversPerInnings: number; startTime: string;
  result: string | null; winnerTeamId: string | null; lastSeq: number;
  homeTeam: TeamRef; awayTeam: TeamRef;
  toss: { winnerId: string; decision: string };
  innings: Array<{ number: number; battingTeamId: string; runs: number; wickets: number; overs: string; target: number | null; status: string }>;
}

export interface BallChip { seq: number; label: string; kind: 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra' }
export interface BatterLine { id: string; name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number }
export interface InningsSummaryLine {
  number: number; battingTeam: TeamRef; bowlingTeam: TeamRef; runs: number; wickets: number; legalBalls: number;
  overs: string; runRate: number; target: number | null;
  extras: { wides: number; noBalls: number; byes: number; legByes: number; total: number };
  completed: boolean; endReason: string | null;
}
export interface Scoreboard {
  matchId: string; status: MatchListItem['status']; simStatus: MatchListItem['simStatus']; edition: number; lastSeq: number;
  oversPerInnings: number; statusText: string; result: string | null; winnerTeamId: string | null; currentInnings: number;
  innings: InningsSummaryLine[]; battingTeam: TeamRef; bowlingTeam: TeamRef;
  runs: number; wickets: number; legalBalls: number; overs: string; runRate: number; requiredRunRate: number | null;
  target: number | null; runsNeeded: number | null; ballsRemaining: number;
  striker: BatterLine | null; nonStriker: BatterLine | null;
  bowler: { id: string; name: string; overs: string; runs: number; wickets: number; maidens: number; economy: number } | null;
  partnership: { runs: number; balls: number } | null;
  lastSix: BallChip[];
  thisOver: { over: number; legalBalls: number; runs: number };
}

export interface ScorecardInnings extends InningsSummaryLine {
  batting: Array<BatterLine & { isOut: boolean; dismissal: string; atCrease: boolean; onStrike: boolean }>;
  didNotBat: Array<{ id: string; name: string }>;
  bowling: Array<{ id: string; name: string; overs: string; maidens: number; runs: number; wickets: number; economy: number; wides: number; noBalls: number; dots: number }>;
  fallOfWickets: Array<{ wicketNumber: number; playerId: string; name: string; runs: number; overs: string; seq: number }>;
  partnerships: Array<{ wicketNumber: number; batter1: string; batter2: string; runs: number; balls: number; isActive: boolean }>;
  overHistory: Array<{ over: number; bowlerId: string; runs: number; bowlerRuns: number; wickets: number; complete: boolean }>;
}

export interface InningsSummaryAI {
  innings: number; team: string; total: string; highlights: string[];
  topBatting: { name: string; text: string } | null; bestBowling: { name: string; text: string } | null;
  turningPoint: { over: number; text: string } | null; narrative: string | null; source: string;
}

export interface MatchDetail {
  match: MatchListItem; teams: Team[]; scoreboard: Scoreboard; scorecard: ScorecardInnings[];
  summaries: InningsSummaryAI[]; online: number;
  reactions?: Record<ReactionId, number>;
}

export type MomentType = 'WICKET' | 'FIFTY' | 'HUNDRED' | 'PARTNERSHIP' | 'TEAM' | 'HAT_TRICK' | 'BIG_OVER' | 'INNINGS_END';
export interface Moment { seq: number; innings: number; label: string; score: string; type: MomentType; title: string; text: string; playerIds: string[]; celebrate: boolean }

export type ReactionId = 'fire' | 'clap' | 'six' | 'wicket' | 'wow' | 'heart';

export interface BallEvent {
  type: 'ball'; seq: number; matchId: string; innings: number; over: number; ball: number; label: string;
  runs: number; batRuns: number; wicket: boolean; extras: number; extraType: 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
  legalDelivery: boolean; isBoundary: boolean; isSix: boolean; dismissalType: string | null; dismissedPlayerId: string | null;
  strikerId: string; nonStrikerId: string; bowlerId: string;
  /** Simulated tracking: degrees clockwise from straight (90 = off side), % of boundary distance. */
  shotAngle?: number | null; shotDistance?: number | null;
  score: { runs: number; wickets: number; legalBalls: number; overs: string };
  description: string; commentary: string | null; commentarySource: string | null; timestamp: string;
}

export interface ChatMessage { id: string; matchId: string; text: string; createdAt: string; user: { id: string; name: string; role: Role } }

export interface LeaderboardRow { rank: number; userId: string; name: string; points: number; correct: number; total: number; scored: number; accuracy: number }
export interface LeaderboardResponse { leaderboard: LeaderboardRow[]; page: number; pageSize: number; total: number; totalPages: number; me: LeaderboardRow | null }

export type Bucket = '0-5' | '6-10' | '11+';
export interface PredictionOverview {
  window: { innings: number; firstOpen: number | null; currentOver: number; currentOverStarted: boolean; lastOver: number } | null;
  target: { innings: number; over: number } | null;
  distribution: Record<Bucket, number>;
  community: { scored: number; correct: number; correctRate: number };
  mine: Array<{ id: string; innings: number; over: number; bucket: Bucket; createdAt: string; result: { actualRuns: number; actualBucket: Bucket; points: number; correct: boolean } | null }>;
  myStats: { total: number; scored: number; correct: number; points: number; accuracy: number } | null;
}

export interface AskResponse { answer: string; intent: string; supported: boolean; grounded: boolean; source: string; suggestions?: string[] }

export interface PollOption { id: string; label: string; shortName: string; color: string; votes: number; pct: number }
export interface PollView { id: string; question: string; open: boolean; total: number; options: PollOption[]; mine: string | null; winnerTeamId: string | null }
