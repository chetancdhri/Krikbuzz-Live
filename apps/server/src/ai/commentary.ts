/**
 * One line of AI commentary per ball, generated from ball data only.
 * Fallback order: LLM (validated) → deterministic description.
 */
import { config } from '../config';
import { getLlmProvider, LlmRateLimitError, LlmSkippedError } from './llm';
import { allowedNumbers, cleanOneLine, isGrounded } from './grounding';

export interface CommentaryFacts {
  battingTeam: string;
  bowlingTeam: string;
  overBall: string;
  batter: string;
  bowler: string;
  event: string;
  runsThisBall: number;
  scoreAfter: string; // "MUM 156/4"
  oversAfter: string;
  dismissal?: string | null;
  fielder?: string | null;
  target?: number | null;
}

export interface CommentaryResult {
  text: string;
  source: 'AI' | 'TEMPLATE' | 'FALLBACK';
  provider: string | null;
  error: string | null;
  latencyMs: number;
}

const SYSTEM =
  'You are a live T20 cricket commentator. Write exactly ONE vivid line (max 25 words) about the delivery described. ' +
  'Use ONLY the facts provided. Never invent statistics, records, milestones, career numbers or any number not present in the facts. ' +
  'Do not change the score. No emojis, no hashtags, no quotes.';

/**
 * @param highlight wicket / four / six. With AI_COMMENTARY=highlights only these use the LLM,
 *                  which keeps free-tier providers (e.g. Groq: 100 requests/day) usable.
 */
export async function generateCommentary(facts: CommentaryFacts, fallback: string, highlight = true): Promise<CommentaryResult> {
  const started = Date.now();
  const provider = getLlmProvider();
  if (!provider) return { text: fallback, source: 'TEMPLATE', provider: null, error: null, latencyMs: 0 };
  if (config.AI_COMMENTARY === 'off' || (config.AI_COMMENTARY === 'highlights' && !highlight)) {
    return { text: fallback, source: 'TEMPLATE', provider: null, error: null, latencyMs: 0 };
  }
  const prompt = `Facts:\n${Object.entries(facts)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `- ${k}: ${v}`)
    .join('\n')}\n\nCommentary line:`;
  const allowed = allowedNumbers(facts);
  let lastError = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw = await provider.generate(prompt, { system: SYSTEM, maxTokens: 80, temperature: 0.8, purpose: 'commentary' });
      const text = cleanOneLine(raw.split('\n')[0] ?? '', 220);
      if (text.length < 8) throw new Error('commentary too short');
      if (!isGrounded(text, allowed)) throw new Error(`ungrounded number in: ${text}`);
      return { text, source: 'AI', provider: provider.name, error: null, latencyMs: Date.now() - started };
    } catch (err) {
      // budget used / cooling down: no call was made, so this is a template line, not a failure
      if (err instanceof LlmSkippedError) return { text: fallback, source: 'TEMPLATE', provider: provider.name, error: null, latencyMs: Date.now() - started };
      lastError = err instanceof Error ? err.message : String(err);
      if (err instanceof LlmRateLimitError) break; // retrying would only hit the limit again
    }
  }
  return { text: fallback, source: 'FALLBACK', provider: provider.name, error: lastError.slice(0, 500), latencyMs: Date.now() - started };
}
