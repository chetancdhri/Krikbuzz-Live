/**
 * AI innings summary built strictly from stored statistics. The structured
 * part is computed deterministically; the LLM may only add a short narrative,
 * which is discarded if it contains a number not present in the facts.
 */
import { oversString, strikeRate } from '../cricket/engine';
import type { InningsState, MatchConfig } from '../cricket/types';
import { allowedNumbers, cleanOneLine, isGrounded } from './grounding';
import { getLlmProvider } from './llm';

export interface InningsSummary {
  innings: number;
  team: string;
  total: string;
  highlights: string[];
  topBatting: { name: string; runs: number; balls: number; fours: number; sixes: number; text: string } | null;
  bestBowling: { name: string; wickets: number; runs: number; overs: string; text: string } | null;
  turningPoint: { over: number; text: string } | null;
  narrative: string | null;
  source: 'AI' | 'TEMPLATE';
}

export async function buildInningsSummary(cfg: MatchConfig, inn: InningsState): Promise<InningsSummary> {
  const team = cfg.teams[inn.battingTeamId];
  const total = `${inn.runs}/${inn.wickets} (${oversString(inn.legalBalls)} ov)`;
  const bat = [...inn.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bowl = [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const topBatting = bat
    ? { name: bat.name, runs: bat.runs, balls: bat.balls, fours: bat.fours, sixes: bat.sixes, text: `${bat.name} top-scored with ${bat.runs} off ${bat.balls} balls (${bat.fours}x4, ${bat.sixes}x6, SR ${strikeRate(bat)})` }
    : null;
  const bestBowling = bowl
    ? { name: bowl.name, wickets: bowl.wickets, runs: bowl.runs, overs: oversString(bowl.legalBalls), text: `${bowl.name} returned ${bowl.wickets}/${bowl.runs} from ${oversString(bowl.legalBalls)} overs` }
    : null;
  const completeOvers = inn.overs.filter((o) => o.complete || o.runs > 0);
  const biggestOver = [...completeOvers].sort((a, b) => b.runs - a.runs)[0];
  const wicketOver = [...completeOvers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bestPart = [...inn.partnerships].sort((a, b) => b.runs - a.runs)[0];
  const name = (id: string) => cfg.teams[inn.battingTeamId].players.find((p) => p.id === id)?.name ?? 'Unknown';
  const bowlerName = (id: string) => cfg.teams[inn.bowlingTeamId].players.find((p) => p.id === id)?.name ?? 'Unknown';

  const highlights: string[] = [];
  if (topBatting) highlights.push(topBatting.text);
  if (bestPart && bestPart.runs > 0) highlights.push(`Best stand: ${bestPart.runs} runs for wicket ${bestPart.wicketNumber} between ${name(bestPart.batter1Id)} and ${name(bestPart.batter2Id)}`);
  if (biggestOver) highlights.push(`Biggest over: ${biggestOver.runs} runs off ${bowlerName(biggestOver.bowlerId)} in over ${biggestOver.over + 1}`);
  if (highlights.length < 3 && bestBowling) highlights.push(bestBowling.text);
  const sixes = inn.batting.reduce((s, b) => s + b.sixes, 0);
  const fours = inn.batting.reduce((s, b) => s + b.fours, 0);
  if (highlights.length < 3) highlights.push(`${team.shortName} struck ${fours} fours and ${sixes} sixes`);

  const turningPoint =
    wicketOver && wicketOver.wickets >= 2
      ? { over: wicketOver.over + 1, text: `Over ${wicketOver.over + 1}: ${bowlerName(wicketOver.bowlerId)} took ${wicketOver.wickets} wickets for ${wicketOver.runs} runs` }
      : biggestOver
        ? { over: biggestOver.over + 1, text: `Over ${biggestOver.over + 1} went for ${biggestOver.runs} runs off ${bowlerName(biggestOver.bowlerId)}` }
        : null;

  const summary: InningsSummary = {
    innings: inn.number,
    team: team.name,
    total,
    highlights: highlights.slice(0, 3),
    topBatting,
    bestBowling,
    turningPoint,
    narrative: null,
    source: 'TEMPLATE',
  };

  const provider = getLlmProvider();
  if (provider) {
    try {
      const facts = { team: team.name, total, highlights: summary.highlights, topBatting: topBatting?.text, bestBowling: bestBowling?.text, turningPoint: turningPoint?.text, fours, sixes };
      const raw = await provider.generate(
        `Write a 2-sentence innings recap using ONLY these facts. Do not add any number that is not listed.\n${JSON.stringify(facts, null, 1)}`,
        { maxTokens: 120, temperature: 0.6, purpose: 'summary' },
      );
      const text = cleanOneLine(raw, 400);
      if (text.length > 20 && isGrounded(text, allowedNumbers(facts))) {
        summary.narrative = text;
        summary.source = 'AI';
      }
    } catch {
      /* keep template */
    }
  }
  if (!summary.narrative) {
    summary.narrative = `${team.name} finished on ${total}. ${topBatting ? topBatting.text + '.' : ''}`.trim();
  }
  return summary;
}
