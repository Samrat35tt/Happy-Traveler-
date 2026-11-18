/**
 * Automated IP Blacklist & Threat Jail System (APP-01)
 * Automatically bans abusive IPs that exceed rate limits repeatedly,
 * or attempt SQL injection / Prompt Injection attacks.
 *
 * Supports both:
 * 1. Process-local memory store with escalating ban multipliers.
 * 2. Shared Redis / Render Key Value store for multi-instance deployments.
 */

import Redis from 'ioredis';
import { getRedisClient } from './redis-client';

export interface BlacklistRecord {
  bannedUntil: number;
  reason: string;
  violationCount: number;
}

export interface SharedBlacklistStore {
  isBlacklisted(
    ip: string
  ): Promise<{ blacklisted: boolean; reason?: string; remainingMinutes?: number }> |
    { blacklisted: boolean; reason?: string; remainingMinutes?: number };
  blacklist(
    ip: string,
    reason: string,
    durationMinutes: number
  ): Promise<{ bannedUntil: Date; reason: string; distributed?: boolean }> | { bannedUntil: Date; reason: string; distributed?: boolean };
  unban(ip: string): Promise<boolean> | boolean;
}

// In-memory threat jail store
const blacklistedIps = new Map<string, BlacklistRecord>();
let activeSharedBlacklistStore: SharedBlacklistStore | null = null;

// Pre-seeded list of known malicious test IPs/ranges if needed
const PERMANENT_BLACKLIST = new Set<string>([]);

/**
 * Redis-backed shared threat jail / blacklist store.
 */
export class RedisBlacklistStore implements SharedBlacklistStore {
  private redis: Redis;

  constructor(redis: Redis) {
    this.redis = redis;
  }

  async isBlacklisted(
    ip: string
  ): Promise<{ blacklisted: boolean; reason?: string; remainingMinutes?: number }> {
    const cleanIp = ip.trim();
    if (PERMANENT_BLACKLIST.has(cleanIp)) {
      return {
        blacklisted: true,
        reason: 'IP permanently blocked due to severe security violations.',
        remainingMinutes: 999999,
      };
    }

    try {
      const key = `jail:${cleanIp}`;
      const data = await this.redis.get(key);
      if (!data) {
        return { blacklisted: false };
      }

      const record = JSON.parse(data);
      const now = Date.now();
      if (now > record.bannedUntil) {
        await this.redis.del(key);
        return { blacklisted: false };
      }

      const remainingMinutes = Math.ceil((record.bannedUntil - now) / 60000);
      return {
        blacklisted: true,
        reason: record.reason,
        remainingMinutes,
      };
    } catch (err: any) {
      console.error('[REDIS BLACKLIST GET ERROR]', err.message);
      if (process.env.NODE_ENV === 'production' || process.env.RENDER === 'true') {
        return {
          blacklisted: true,
          reason: 'Security Store Unavailable: Fail-closed due to distributed security store connection error.',
          remainingMinutes: 60,
        };
      }
      return isIpBlacklisted(cleanIp);
    }
  }

  async blacklist(
    ip: string,
    reason: string,
    durationMinutes: number = 60
  ): Promise<{ bannedUntil: Date; reason: string; distributed?: boolean }> {
    const cleanIp = ip.trim();
    try {
      const key = `jail:${cleanIp}`;
      const existing = await this.redis.get(key);
      let violationCount = 1;
      if (existing) {
        try {
          const parsed = JSON.parse(existing);
          violationCount = (parsed.violationCount || 1) + 1;
        } catch {}
      }

      const multiplier = violationCount === 1 ? 1 : violationCount === 2 ? 4 : 24;
      const effectiveMinutes = durationMinutes * multiplier;
      const bannedUntilMs = Date.now() + effectiveMinutes * 60000;

      const record: BlacklistRecord = {
        bannedUntil: bannedUntilMs,
        reason: `${reason} (Violation #${violationCount})`,
        violationCount,
      };

      await this.redis.set(key, JSON.stringify(record), 'EX', effectiveMinutes * 60);

      return {
        bannedUntil: new Date(bannedUntilMs),
        reason,
        distributed: true,
      };
    } catch (err: any) {
      console.error('[REDIS BLACKLIST SET ERROR]', err.message);
      const localResult = blacklistIp(cleanIp, reason, durationMinutes);
      if (process.env.NODE_ENV === 'production' || process.env.RENDER === 'true') {
        throw new Error(`REDIS_BLACKLIST_SET_ERROR: Failed to persist blacklist entry to shared Redis: ${err.message}`);
      }
      return {
        ...localResult,
        distributed: false,
      };
    }
  }

  async unban(ip: string): Promise<boolean> {
    const cleanIp = ip.trim();
    try {
      const key = `jail:${cleanIp}`;
      const res = await this.redis.del(key);
      return res > 0;
    } catch (err: any) {
      console.error('[REDIS BLACKLIST DEL ERROR]', err.message);
      if (process.env.NODE_ENV === 'production' || process.env.RENDER === 'true') {
        throw new Error(`REDIS_BLACKLIST_DEL_ERROR: Failed to remove blacklist entry from shared Redis: ${err.message}`);
      }
      return unbanIp(cleanIp);
    }
  }
}

export function setSharedBlacklistStore(store: SharedBlacklistStore | null): void {
  activeSharedBlacklistStore = store;
}

export function getSharedBlacklistStore(): SharedBlacklistStore | null {
  if (!activeSharedBlacklistStore) {
    const redis = getRedisClient();
    if (redis) {
      activeSharedBlacklistStore = new RedisBlacklistStore(redis);
    }
  }
  return activeSharedBlacklistStore;
}

export function clearBlacklistMemoryStore(): void {
  blacklistedIps.clear();
}

/**
 * Checks whether an IP is currently blacklisted (sync).
 */
export function isIpBlacklisted(ip: string): { blacklisted: boolean; reason?: string; remainingMinutes?: number } {
  const cleanIp = ip.trim();

  const store = getSharedBlacklistStore();
  if (store) {
    const res = store.isBlacklisted(cleanIp);
    if (res && !(res as any).then) {
      return res as { blacklisted: boolean; reason?: string; remainingMinutes?: number };
    }
  }

  if (PERMANENT_BLACKLIST.has(cleanIp)) {
    return {
      blacklisted: true,
      reason: 'IP permanently blocked due to severe security violations.',
      remainingMinutes: 999999,
    };
  }

  const record = blacklistedIps.get(cleanIp);
  if (!record) {
    return { blacklisted: false };
  }

  const now = Date.now();
  if (now > record.bannedUntil) {
    blacklistedIps.delete(cleanIp);
    return { blacklisted: false };
  }

  const remainingMinutes = Math.ceil((record.bannedUntil - now) / 60000);
  return {
    blacklisted: true,
    reason: record.reason,
    remainingMinutes,
  };
}

/**
 * Async version for shared multi-instance store checking.
 */
export async function isIpBlacklistedShared(ip: string): Promise<{ blacklisted: boolean; reason?: string; remainingMinutes?: number }> {
  const cleanIp = ip.trim();

  const store = getSharedBlacklistStore();
  if (store) {
    return await store.isBlacklisted(cleanIp);
  }

  return isIpBlacklisted(cleanIp);
}

/**
 * Blacklists an IP address for a specified duration (default: 60 minutes) (sync).
 */
export function blacklistIp(
  ip: string,
  reason: string,
  durationMinutes: number = 60
): { bannedUntil: Date; reason: string } {
  const cleanIp = ip.trim();

  const store = getSharedBlacklistStore();
  if (store) {
    const res = store.blacklist(cleanIp, reason, durationMinutes);
    if (res && !(res as any).then) {
      return res as { bannedUntil: Date; reason: string };
    }
  }

  const existing = blacklistedIps.get(cleanIp);
  const violationCount = (existing?.violationCount || 0) + 1;

  // Escalating ban: 1st time = duration, 2nd time = 4x duration, 3rd time = 24 hours
  const multiplier = violationCount === 1 ? 1 : violationCount === 2 ? 4 : 24;
  const effectiveMinutes = durationMinutes * multiplier;
  const bannedUntilMs = Date.now() + effectiveMinutes * 60000;

  blacklistedIps.set(cleanIp, {
    bannedUntil: bannedUntilMs,
    reason: `${reason} (Violation #${violationCount})`,
    violationCount,
  });

  return {
    bannedUntil: new Date(bannedUntilMs),
    reason,
  };
}

/**
 * Async version for shared multi-instance blacklisting.
 */
export async function blacklistIpShared(
  ip: string,
  reason: string,
  durationMinutes: number = 60
): Promise<{ bannedUntil: Date; reason: string; distributed?: boolean }> {
  const cleanIp = ip.trim();

  const store = getSharedBlacklistStore();
  if (store) {
    return await store.blacklist(cleanIp, reason, durationMinutes);
  }

  const local = blacklistIp(cleanIp, reason, durationMinutes);
  if ((process.env.NODE_ENV === 'production' || process.env.RENDER === 'true') && process.env.ALLOW_LOCAL_RATE_LIMIT_IN_PROD !== 'true') {
    throw new Error('REDIS_BLACKLIST_STORE_UNCONFIGURED: Shared Redis store is required in production.');
  }

  return {
    ...local,
    distributed: false,
  };
}

/**
 * Manually unbans an IP (Admin action)
 */
export async function unbanIpShared(ip: string): Promise<boolean> {
  const cleanIp = ip.trim();
  const store = getSharedBlacklistStore();
  if (store) {
    await store.unban(cleanIp);
  }
  return blacklistedIps.delete(cleanIp);
}

export function unbanIp(ip: string): boolean {
  const cleanIp = ip.trim();
  const store = getSharedBlacklistStore();
  if (store) {
    store.unban(cleanIp);
  }
  return blacklistedIps.delete(cleanIp);
}

/**
 * Get all currently blacklisted IPs in memory (for Admin Portal view)
 */
export function getActiveBlacklist() {
  const now = Date.now();
  const list: Array<{ ip: string; reason: string; remainingMinutes: number; violationCount: number }> = [];

  blacklistedIps.forEach((record, ip) => {
    if (now <= record.bannedUntil) {
      list.push({
        ip,
        reason: record.reason,
        remainingMinutes: Math.ceil((record.bannedUntil - now) / 60000),
        violationCount: record.violationCount,
      });
    }
  });

  return list;
}
