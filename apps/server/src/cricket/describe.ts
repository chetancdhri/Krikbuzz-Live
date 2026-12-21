/**
 * Deterministic, data-only text for a delivery. Used as the event description
 * and as the fallback commentary when the LLM is unavailable. Every fact here
 * comes from the delivery record; nothing is invented.
 */
import { oversString, playerName } from './engine';
import { shotRegion } from './generator';
import type { MatchConfig, SequencedDelivery } from './types';

const variant = <T>(seq: number, list: T[]): T => list[seq % list.length];

export function shortName(full: string): string {
  const parts = full.split(' ');
  return parts.length > 1 ? parts[parts.length - 1] : full;
}

export function describeDelivery(
  config: MatchConfig,
  d: SequencedDelivery,
  after: { runs: number; wickets: number; legalBalls: number; teamShort: string },
): string {
  const bat = playerName(config, d.strikerId);
  const bowl = playerName(config, d.bowlerId);
  const who = `${shortName(bowl)} to ${shortName(bat)}`;
  const score = `${after.teamShort} ${after.runs}/${after.wickets}`;
  const s = d.seq;

  if (d.isWicket && d.dismissalType) {
    const out = playerName(config, d.dismissedPlayerId);
    const f = d.fielderId ? playerName(config, d.fielderId) : null;
    const how: Record<string, string> = {
      BOWLED: `${variant(s, ['Clean bowled!', 'Timber!', 'Through the gate!'])} ${out} is bowled by ${bowl}.`,
      CAUGHT:
        d.fielderId === d.bowlerId
          ? `Caught and bowled! ${bowl} takes a return catch to remove ${out}.`
          : `${variant(s, ['Taken!', 'In the air… and caught!', 'Holed out!'])} ${out} is caught by ${f}.`,
      LBW: `Trapped in front! ${out} is given out LBW to ${bowl}.`,
      RUN_OUT: `Run out! ${out} is short of the crease${f ? ` after work from ${f}` : ''}.`,
      STUMPED: `Stumped! ${out} is beaten and ${f ?? 'the keeper'} whips the bails off.`,
      HIT_WICKET: `Hit wicket! ${out} dislodges the bails.`,
    };
    return `WICKET! ${who}. ${how[d.dismissalType]} ${score}.`;
  }
  switch (d.extraType) {
    case 'WIDE':
      return `${who}, wide${d.extraRuns > 1 ? ` — ${d.extraRuns} wides in total` : ''}. ${score}.`;
    case 'NO_BALL':
      return `${who}, no-ball${d.batRuns ? ` and ${d.batRuns} off the bat` : ''}. Free hit coming. ${score}.`;
    case 'BYE':
      return `${who}, ${d.extraRuns} bye${d.extraRuns > 1 ? 's' : ''}. ${score}.`;
    case 'LEG_BYE':
      return `${who}, ${d.extraRuns} leg bye${d.extraRuns > 1 ? 's' : ''}. ${score}.`;
  }
  const where = d.shotAngle != null ? ` ${shotRegion(d.shotAngle)}` : '';
  if (d.isSix && where) return `SIX! ${who}. ${variant(s, ['Launched', 'Smoked', 'Lofted'])}${where} and into the stands! ${score}.`;
  if (d.isBoundary && where) return `FOUR! ${who}. ${variant(s, ['Races away', 'Timed beautifully', 'Cracked'])}${where} to the fence. ${score}.`;
  if (d.isSix)
    return `SIX! ${who}. ${variant(s, ['Launched into the stands!', 'That is huge, all the way!', 'Clears the rope with ease!'])} ${score}.`;
  if (d.isBoundary)
    return `FOUR! ${who}. ${variant(s, ['Pierces the gap and races away.', 'Beautifully timed to the fence.', 'Cracking shot, no stopping that.'])} ${score}.`;
  const runs = d.batRuns;
  if (runs === 0) return `${who}, ${variant(s, ['dot ball, defended solidly.', 'no run, beaten outside off.', 'dot ball, straight to the fielder.'])} ${score}.`;
  if (runs >= 1 && where) return `${who}, ${runs === 1 ? 'single' : runs === 2 ? 'two runs' : `${runs} runs`}, worked${where}. ${score}.`;
  if (runs === 1) return `${who}, ${variant(s, ['single taken.', 'pushed into the gap for one.', 'worked away for a single.'])} ${score}.`;
  if (runs === 2) return `${who}, two runs, good running between the wickets. ${score}.`;
  return `${who}, ${runs} runs, they hare back for the third. ${score}.`;
}

export function overBallLabel(d: { over: number; ball: number; legalDelivery: boolean }): string {
  return `${d.over}.${d.ball}`;
}

export { oversString };
