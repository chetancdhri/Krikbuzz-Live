/**
 * Chat moderation. A decision is always made BEFORE a message is persisted as
 * approved or broadcast:
 *   1. deterministic local rules (always on; blocks abuse, threats, spam, links)
 *   2. LLM classifier (when configured) for subtler abuse; on LLM error or
 *      timeout we keep the local decision (the message already passed it).
 */
import { getLlmProvider } from './llm';

export interface ModerationResult {
  allowed: boolean;
  reason: string | null;
  source: 'rules' | 'ai';
}

// Normalise common obfuscations: leetspeak, repeated letters, separators.
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/3/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/7/g, 't')
    .replace(/[*_.\-]/g, '')
    .replace(/(.)\1{2,}/g, '$1$1');
}

const ABUSIVE = [
  /\bf+u+c*k+/, /\bfck\b/, /\bfuk\b/, /\bsh+i+t+\b/, /\bbitch/, /\bbastard/, /\basshole/, /\bdickhead/, /\bcunt/,
  /\bmotherf/, /\bidiot/, /\bmoron/, /\bstupid\b/, /\bdumb\s?(ass|fuck)?\b/, /\bloser\b/, /\bscum\b/, /\btrash human/,
  /\bretard/, /\bwhore/, /\bslut/, /\bmadarchod/, /\bbehenchod/, /\bbhenchod/, /\bchutiya/, /\bgandu/,
];
const THREATS = [/\bkill (yo)?u\b/, /\bkill yourself\b/, /\bkys\b/, /\bi will (find|hurt|kill)/, /\bdie\b.*\byou\b/, /\bhope you die/];
const SPAM = [/https?:\/\//, /www\./, /\b(buy now|free money|click here|crypto giveaway|telegram me)\b/];

export function ruleCheck(text: string): ModerationResult {
  const n = normalize(text);
  if (ABUSIVE.some((r) => r.test(n))) return { allowed: false, reason: 'Abusive language is not allowed', source: 'rules' };
  if (THREATS.some((r) => r.test(n))) return { allowed: false, reason: 'Threats or harassment are not allowed', source: 'rules' };
  if (SPAM.some((r) => r.test(text.toLowerCase()))) return { allowed: false, reason: 'Links and promotions are not allowed', source: 'rules' };
  if (/(.)\1{9,}/.test(text) || /^[^a-z0-9]*$/i.test(text.trim()))
    return { allowed: false, reason: 'Message looks like spam', source: 'rules' };
  const letters = text.replace(/[^a-z]/gi, '');
  if (letters.length > 12 && letters === letters.toUpperCase() && text.length > 40)
    return { allowed: false, reason: 'Please do not shout (all caps)', source: 'rules' };
  return { allowed: true, reason: null, source: 'rules' };
}

export async function moderate(text: string): Promise<ModerationResult> {
  const local = ruleCheck(text);
  if (!local.allowed) return local;
  const provider = getLlmProvider();
  if (!provider) return local;
  try {
    const raw = await provider.generate(
      `Classify this cricket fan chat message. Block only abuse, hate, harassment, threats, sexual content or spam. Friendly banter and criticism of play are allowed.\nMessage: ${JSON.stringify(text)}\nRespond as JSON: {"allowed": boolean, "reason": string}`,
      { json: true, maxTokens: 60, temperature: 0, timeoutMs: 2500, purpose: 'moderation' },
    );
    const parsed = JSON.parse(raw.replace(/^```(json)?|```$/g, '').trim()) as { allowed?: unknown; reason?: unknown };
    if (parsed.allowed === false) {
      return { allowed: false, reason: typeof parsed.reason === 'string' && parsed.reason ? parsed.reason.slice(0, 200) : 'Message violates community guidelines', source: 'ai' };
    }
    return { allowed: true, reason: null, source: 'ai' };
  } catch {
    return local; // already passed deterministic rules
  }
}
