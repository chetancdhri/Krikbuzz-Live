/**
 * Distributed lease on Redis (SET NX PX + compare-and-renew / -release in Lua).
 * Used for simulator leader election: exactly one instance generates balls
 * for a match. The DB row lock + unique(matchId, seq) is the second line of
 * defence if a lease ever expires mid-tick.
 */
import { redis } from './redis';

const RENEW = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end`;
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

export async function acquireOrRenew(key: string, owner: string, ttlMs: number): Promise<boolean> {
  const renewed = (await redis.eval(RENEW, 1, key, owner, String(ttlMs))) as number;
  if (renewed === 1) return true;
  const ok = await redis.set(key, owner, 'PX', ttlMs, 'NX');
  return ok === 'OK';
}

export async function release(key: string, owner: string): Promise<void> {
  await redis.eval(RELEASE, 1, key, owner).catch(() => {});
}
