/**
 * Fan chat: validate → rate-limit (Redis sliding window) → moderate →
 * persist → broadcast. Blocked messages are stored (for the admin moderation
 * log) but never broadcast.
 */
import { z } from 'zod';
import { moderate } from '../ai/moderation';
import { config } from '../config';
import { AppError, notFound } from '../lib/errors';
import { metrics } from '../lib/metrics';
import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { bus } from '../realtime/bus';

export const chatSchema = z.object({
  text: z
    .string({ required_error: 'text is required' })
    .transform((s) => s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim())
    .pipe(z.string().min(1, 'Message cannot be empty').max(280, 'Message must be 280 characters or fewer')),
});

// Atomic sliding-window limiter: ZSET of timestamps per user.
const LIMITER = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return {0, tonumber(oldest[2]) + window - now}
end
redis.call('ZADD', key, now, ARGV[4])
redis.call('PEXPIRE', key, window)
return {1, 0}`;

export async function checkRateLimit(userId: string): Promise<{ allowed: boolean; retryAfterMs: number }> {
  const now = Date.now();
  const [ok, retry] = (await redis.eval(
    LIMITER,
    1,
    `${config.REDIS_PREFIX}:rl:chat:${userId}`,
    String(now),
    String(config.CHAT_RATE_WINDOW_MS),
    String(config.CHAT_RATE_LIMIT),
    `${now}-${Math.random().toString(36).slice(2)}`,
  )) as [number, number];
  return { allowed: ok === 1, retryAfterMs: Math.max(0, retry) };
}

export function chatView(m: { id: string; matchId: string; text: string; createdAt: Date; user: { id: string; name: string; role: string } }) {
  return { id: m.id, matchId: m.matchId, text: m.text, createdAt: m.createdAt.toISOString(), user: { id: m.user.id, name: m.user.name, role: m.user.role } };
}

export async function postChat(user: { id: string }, matchId: string, text: string) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw notFound('Match not found');
  const rl = await checkRateLimit(user.id);
  if (!rl.allowed) {
    const secs = Math.ceil(rl.retryAfterMs / 1000);
    throw new AppError(429, 'RATE_LIMITED', `Slow down! You can send ${config.CHAT_RATE_LIMIT} messages every ${config.CHAT_RATE_WINDOW_MS / 1000} seconds. Try again in ${secs}s.`, { retryAfterMs: rl.retryAfterMs }, { 'Retry-After': String(secs) });
  }
  const verdict = await moderate(text);
  if (!verdict.allowed) {
    metrics.ai.moderationBlocks++;
    await prisma.chatMessage.create({
      data: { matchId, userId: user.id, text, status: 'BLOCKED', moderationReason: verdict.reason, moderationSource: verdict.source },
    });
    throw new AppError(422, 'MESSAGE_REJECTED', `Message rejected by moderation: ${verdict.reason}`, { reason: verdict.reason });
  }
  const msg = await prisma.chatMessage.create({
    data: { matchId, userId: user.id, text, status: 'APPROVED', moderationSource: verdict.source },
    include: { user: { select: { id: true, name: true, role: true } } },
  });
  const view = chatView(msg);
  await bus.broadcast(matchId, { type: 'chat_message', ...view, message: view });
  return view;
}

export async function listChat(matchId: string, opts: { before?: Date; limit: number }) {
  const rows = await prisma.chatMessage.findMany({
    where: { matchId, status: 'APPROVED', ...(opts.before ? { createdAt: { lt: opts.before } } : {}) },
    orderBy: { createdAt: 'desc' },
    take: opts.limit,
    include: { user: { select: { id: true, name: true, role: true } } },
  });
  return rows.reverse().map(chatView);
}
