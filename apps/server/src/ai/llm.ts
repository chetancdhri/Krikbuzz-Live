/**
 * LLM provider abstraction: Gemini (primary) and Groq (optional), selected
 * from the environment. Every call has a hard timeout. Callers must treat
 * the LLM as untrusted: outputs are validated (see grounding.ts) and every
 * feature has a deterministic fallback.
 */
import { config } from '../config';
import { logger } from '../lib/logger';
import { redis } from '../lib/redis';

export interface GenerateOptions {
  system?: string;
  maxTokens?: number;
  temperature?: number;
  json?: boolean;
  timeoutMs?: number;
  /** what the call is for: commentary may only use part of the daily budget, so fan-facing calls keep headroom */
  purpose?: 'commentary' | 'ask' | 'moderation' | 'summary';
}

/** The provider said "too many requests" (HTTP 429). All instances pause calls until retryAfterMs passes. */
export class LlmRateLimitError extends Error {
  constructor(message: string, readonly retryAfterMs: number) {
    super(message);
  }
}

/** The call was not made: provider cooling down after a 429, or the daily request budget is used. Not a failure. */
export class LlmSkippedError extends Error {}

/** "Please try again in 14m24.5s" / Retry-After: 30 → milliseconds */
export function parseRetryAfter(header: string | null, body: string): number {
  if (header && /^\d+(\.\d+)?$/.test(header.trim())) return Math.ceil(Number(header) * 1000);
  const m = body.match(/try again in\s+(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?(?:([\d.]+)ms)?/i);
  if (m && (m[1] || m[2] || m[3] || m[4])) {
    return Math.ceil((Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) * 1000 + Number(m[4] ?? 0));
  }
  return 60_000;
}

export interface LlmProvider {
  name: string;
  generate(prompt: string, opts?: GenerateOptions): Promise<string>;
}

async function fetchJson(url: string, init: RequestInit, timeoutMs: number): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      const body = await res.text();
      if (res.status === 429) {
        throw new LlmRateLimitError(`LLM HTTP 429: ${body.slice(0, 200)}`, parseRetryAfter(res.headers.get('retry-after'), body));
      }
      throw new Error(`LLM HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

export function geminiProvider(apiKey: string, model: string): LlmProvider {
  return {
    name: `gemini:${model}`,
    async generate(prompt, opts = {}) {
      const body: Record<string, unknown> = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          maxOutputTokens: opts.maxTokens ?? 200,
          temperature: opts.temperature ?? 0.7,
          ...(opts.json ? { responseMimeType: 'application/json' } : {}),
          thinkingConfig: { thinkingBudget: 0 },
        },
      };
      if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };
      const data = await fetchJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(body) },
        opts.timeoutMs ?? config.AI_TIMEOUT_MS,
      );
      const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('').trim();
      if (!text) throw new Error('empty LLM response');
      return text;
    },
  };
}

/** Groq reasoning models spend hidden tokens before answering; give them room and keep reasoning short. */
export function groqReasoningParams(model: string, maxTokens: number): Record<string, unknown> {
  if (/gpt-oss/i.test(model)) return { max_tokens: maxTokens + 400, reasoning_effort: 'low', include_reasoning: false };
  if (/qwen3|deepseek-r1|reasoning/i.test(model)) return { max_tokens: maxTokens + 800, reasoning_format: 'hidden' };
  return { max_tokens: maxTokens };
}

export function groqProvider(apiKey: string, model: string): LlmProvider {
  return {
    name: `groq:${model}`,
    async generate(prompt, opts = {}) {
      const messages = [
        ...(opts.system ? [{ role: 'system', content: opts.system }] : []),
        { role: 'user', content: prompt },
      ];
      const data = await fetchJson(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            messages,
            ...groqReasoningParams(model, opts.maxTokens ?? 200),
            temperature: opts.temperature ?? 0.7,
            ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
          }),
        },
        opts.timeoutMs ?? config.AI_TIMEOUT_MS,
      );
      const text = String(data?.choices?.[0]?.message?.content ?? '').trim();
      if (!text) throw new Error('empty LLM response');
      return text;
    },
  };
}

let override: LlmProvider | null | undefined;
let overrideLimits = false;

/** Test hook: force a provider (or null = no provider). `limits` applies the shared cooldown and daily budget to it. */
export function setLlmProviderOverride(p: LlmProvider | null | undefined, opts: { limits?: boolean } = {}) {
  override = p;
  overrideLimits = opts.limits ?? false;
}

const COOLDOWN_KEY = `${config.REDIS_PREFIX}:ai:cooldown`;
const budgetKey = () => `${config.REDIS_PREFIX}:ai:budget:${new Date().toISOString().slice(0, 10)}`;
/** share of AI_DAILY_REQUEST_BUDGET that background commentary may use; the rest is kept for fans' questions, chat and summaries */
const COMMENTARY_SHARE = 0.6;

async function checkBeforeCall(purpose: GenerateOptions['purpose']): Promise<void> {
  const until = Number((await redis.get(COOLDOWN_KEY).catch(() => null)) ?? 0);
  if (until > Date.now()) throw new LlmSkippedError(`LLM rate limited; paused until ${new Date(until).toISOString()}`);
  const budget = config.AI_DAILY_REQUEST_BUDGET;
  if (budget > 0) {
    const key = budgetKey();
    const used = await redis.incr(key).catch(() => 0);
    if (used === 1) await redis.expire(key, 2 * 86400).catch(() => {});
    const cap = purpose === 'commentary' ? Math.floor(budget * COMMENTARY_SHARE) : budget;
    if (used > cap) {
      await redis.decr(key).catch(() => {});
      throw new LlmSkippedError(`daily AI budget reached (${cap} ${purpose ?? 'other'} requests)`);
    }
  }
}

async function startCooldown(err: LlmRateLimitError) {
  const until = Date.now() + Math.min(err.retryAfterMs, 24 * 3600_000);
  await redis.set(COOLDOWN_KEY, String(until), 'PX', Math.max(1000, until - Date.now())).catch(() => {});
  logger.warn({ until: new Date(until).toISOString() }, 'LLM provider rate limited; pausing AI calls');
}

/** Hard deadline, shared 429 cooldown and daily budget around any provider (even one that ignores AbortSignal). */
function guarded(p: LlmProvider, limits: boolean): LlmProvider {
  return {
    name: p.name,
    async generate(prompt, opts = {}) {
      if (limits) await checkBeforeCall(opts.purpose);
      const ms = (opts.timeoutMs ?? config.AI_TIMEOUT_MS) + 250;
      let timer: NodeJS.Timeout;
      try {
        return await Promise.race([
          p.generate(prompt, opts),
          new Promise<never>((_, rej) => {
            timer = setTimeout(() => rej(new Error(`LLM timeout after ${ms}ms`)), ms);
          }),
        ]);
      } catch (err) {
        if (err instanceof LlmRateLimitError) await startCooldown(err);
        throw err;
      } finally {
        clearTimeout(timer!);
      }
    },
  };
}

export function getLlmProvider(): LlmProvider | null {
  const p = resolveProvider();
  // test overrides skip the Redis-backed cooldown/budget (but keep the hard timeout)
  return p ? guarded(p, override === undefined || overrideLimits) : null;
}

function resolveProvider(): LlmProvider | null {
  if (override !== undefined) return override;
  const p = config.AI_PROVIDER;
  if (p === 'none') return null;
  if ((p === 'gemini' || p === 'auto') && config.GEMINI_API_KEY) return geminiProvider(config.GEMINI_API_KEY, config.GEMINI_MODEL);
  if ((p === 'groq' || p === 'auto') && config.GROQ_API_KEY) return groqProvider(config.GROQ_API_KEY, config.GROQ_MODEL);
  return null;
}
