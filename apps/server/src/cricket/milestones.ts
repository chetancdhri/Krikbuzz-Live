/**
 * Key moments of a match, derived purely from the stored deliveries: wickets,
 * batting fifties and hundreds, 50/100 partnerships, team milestones,
 * hat-tricks, big overs and innings ends. Replaying the same balls always
 * gives the same moments, so they are never invented and need no storage.
 */
import { applyInPlace, bowlerCredited, createInitialState, oversString, playerName } from './engine';
import type { MatchConfig, SequencedDelivery } from './types';

export type MomentType = 'WICKET' | 'FIFTY' | 'HUNDRED' | 'PARTNERSHIP' | 'TEAM' | 'HAT_TRICK' | 'BIG_OVER' | 'INNINGS_END';

export interface Moment {
  seq: number;
  innings: number;
  /** Over.ball label of the delivery, e.g. "14.3". */
  label: string;
  /** Innings score after the delivery. */
  score: string;
  type: MomentType;
  title: string;
  text: string;
  playerIds: string[];
  /** Highlight moments get a live celebration in the app. */
  celebrate: boolean;
}

const TEAM_MARKS = [50, 100, 150, 200, 250];
const BIG_OVER = 15;

const crossed = (before: number, after: number, mark: number) => before < mark && after >= mark;

export function keyMoments(config: MatchConfig, deliveries: SequencedDelivery[]): Moment[] {
  const state = createInitialState(config);
  const out: Moment[] = [];
  // consecutive wicket-taking legal deliveries per bowler (per innings)
  const streak = new Map<string, number>();

  for (const d of deliveries) {
    const inningsBefore = state.innings[d.innings - 1];
    const striker = inningsBefore?.batting.find((b) => b.playerId === d.strikerId);
    const strikerRunsBefore = striker?.runs ?? 0;
    const partnershipBefore = inningsBefore?.partnerships.find((p) => p.isActive)?.runs ?? 0;
    const teamBefore = inningsBefore?.runs ?? 0;
    const overBefore = inningsBefore?.overs.find((o) => o.over === d.over);
    const overWasComplete = overBefore?.complete ?? false;
    const wasCompleted = inningsBefore?.completed ?? false;

    applyInPlace(state, config, d);
    const inn = state.innings[d.innings - 1];
    const base = { seq: d.seq, innings: d.innings, label: `${d.over}.${d.ball}`, score: `${inn.runs}/${inn.wickets} (${oversString(inn.legalBalls)})` };
    const name = (id: string | null) => playerName(config, id);
    const team = config.teams[inn.battingTeamId];

    // batting milestones (only bat runs count towards a batter's score)
    const after = inn.batting.find((b) => b.playerId === d.strikerId);
    if (after) {
      for (const [mark, type] of [[50, 'FIFTY'], [100, 'HUNDRED']] as const) {
        if (crossed(strikerRunsBefore, after.runs, mark)) {
          out.push({
            ...base, type, celebrate: true, playerIds: [d.strikerId],
            title: mark === 50 ? `Fifty for ${name(d.strikerId)}` : `Hundred for ${name(d.strikerId)}`,
            text: `${name(d.strikerId)} reaches ${after.runs} off ${after.balls} balls (${after.fours}x4, ${after.sixes}x6).`,
          });
        }
      }
    }

    // partnership milestones (checked before a wicket ends the stand)
    const active = inn.partnerships.find((p) => p.isActive) ?? inn.partnerships[inn.partnerships.length - 1];
    if (active) {
      for (const mark of [50, 100]) {
        if (crossed(partnershipBefore, active.runs, mark)) {
          out.push({
            ...base, type: 'PARTNERSHIP', celebrate: false, playerIds: [active.batter1Id, active.batter2Id],
            title: `${mark}-run partnership`,
            text: `${name(active.batter1Id)} and ${name(active.batter2Id)} put on ${active.runs} off ${active.balls} balls for wicket ${active.wicketNumber}.`,
          });
        }
      }
    }

    // team milestones
    for (const mark of TEAM_MARKS) {
      if (crossed(teamBefore, inn.runs, mark)) {
        out.push({ ...base, type: 'TEAM', celebrate: false, playerIds: [], title: `${team.shortName} ${mark} up`, text: `${team.name} reach ${inn.runs}/${inn.wickets} in ${oversString(inn.legalBalls)} overs.` });
      }
    }

    // wickets and hat-tricks
    if (d.isWicket && d.dismissedPlayerId) {
      const fow = inn.fallOfWickets[inn.fallOfWickets.length - 1];
      const out_ = inn.batting.find((b) => b.playerId === d.dismissedPlayerId);
      out.push({
        ...base, type: 'WICKET', celebrate: false, playerIds: [d.dismissedPlayerId, d.bowlerId],
        title: `${name(d.dismissedPlayerId)} out`,
        text: `${name(d.dismissedPlayerId)} ${out_?.dismissal ?? 'out'} for ${out_?.runs ?? 0} (${out_?.balls ?? 0}). Fall of wicket ${fow?.wicketNumber ?? inn.wickets}: ${inn.runs}.`,
      });
    }
    if (d.legalDelivery) {
      const key = `${d.innings}:${d.bowlerId}`;
      const credited = d.isWicket && d.dismissalType != null && bowlerCredited(d.dismissalType);
      const n = credited ? (streak.get(key) ?? 0) + 1 : 0;
      streak.set(key, n);
      if (n === 3) {
        out.push({ ...base, type: 'HAT_TRICK', celebrate: true, playerIds: [d.bowlerId], title: `Hat-trick for ${name(d.bowlerId)}`, text: `${name(d.bowlerId)} takes wickets with three consecutive deliveries.` });
      }
    }

    // a big over, reported when the over completes
    const ov = inn.overs.find((o) => o.over === d.over);
    if (ov && ov.complete && !overWasComplete && ov.runs >= BIG_OVER) {
      out.push({ ...base, type: 'BIG_OVER', celebrate: false, playerIds: [ov.bowlerId], title: `${ov.runs} off the over`, text: `Over ${d.over + 1} from ${name(ov.bowlerId)} went for ${ov.runs} runs.` });
    }

    if (inn.completed && !wasCompleted) {
      out.push({
        ...base, type: 'INNINGS_END', celebrate: false, playerIds: [],
        title: `${team.shortName} ${inn.runs}/${inn.wickets}`,
        text: `${team.name} innings closes on ${inn.runs}/${inn.wickets} in ${oversString(inn.legalBalls)} overs.${state.completed && state.result ? ` ${state.result}.` : ''}`,
      });
    }
  }
  return out;
}
