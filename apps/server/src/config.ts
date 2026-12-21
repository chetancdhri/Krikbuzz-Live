import 'dotenv/config';
import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v == null || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  ADMIN_NAME: z.string().default('Krikbuzz Admin'),
  SIM_AUTOSTART: bool(true),
  SIM_INTERVAL_MS: z.coerce.number().int().min(100).max(3000).default(2500),
  MATCH_OVERS: z.coerce.number().int().min(1).max(50).default(20),
  DEMO_RESTART_DELAY_MS: z.coerce.number().int().min(0).default(30000),
  AI_PROVIDER: z.enum(['auto', 'gemini', 'groq', 'none']).default('auto'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
  AI_TIMEOUT_MS: z.coerce.number().int().min(500).default(4000),
  /** which deliveries get LLM commentary: every ball, only highlights (wickets, fours, sixes), or none (templates) */
  AI_COMMENTARY: z.enum(['all', 'highlights', 'off']).default('highlights'),
  /** max LLM requests per UTC day across all instances (0 = unlimited); commentary may use 60% of it */
  AI_DAILY_REQUEST_BUDGET: z.coerce.number().int().min(0).default(0),
  RUN_WORKERS: bool(true),
  CHAT_RATE_LIMIT: z.coerce.number().int().min(1).default(5),
  CHAT_RATE_WINDOW_MS: z.coerce.number().int().min(1000).default(10000),
  INSTANCE_ID: z.string().optional(),
  /** namespace for every Redis key/channel (isolates environments sharing a Redis) */
  REDIS_PREFIX: z.string().regex(/^[a-z0-9_-]+$/i).default('krik'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const env = parsed.data;

if (env.NODE_ENV === 'production' && /change-me/i.test(env.JWT_SECRET)) {
  // eslint-disable-next-line no-console
  console.error('Refusing to start in production with the example JWT_SECRET.');
  process.exit(1);
}
if (env.NODE_ENV === 'production' && env.ADMIN_PASSWORD && /changeme/i.test(env.ADMIN_PASSWORD)) {
  // eslint-disable-next-line no-console
  console.error('Refusing to start in production with the example ADMIN_PASSWORD.');
  process.exit(1);
}

export const config = {
  ...env,
  corsOrigins: env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  instanceId: env.INSTANCE_ID ?? `${require('os').hostname()}-${process.pid}`,
  demoMatchId: 'demo',
};
export type AppConfig = typeof config;

/**
 * CORS_ORIGINS entries are exact origins, "*" (any), or patterns with "*" standing for
 * letters, digits and dashes, e.g. "https://krikbuzz-live*.vercel.app" for Vercel previews.
 */
const originRules = config.corsOrigins.map((o) =>
  o === '*' ? /.*/ : new RegExp(`^${o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]*')}$`, 'i'),
);
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // same-origin, curl, native WS clients
  return originRules.some((r) => r.test(origin));
}
