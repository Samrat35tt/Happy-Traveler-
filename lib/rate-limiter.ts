/**
 * HappyTraveler — Production Sliding Window & Shared Atomic Rate Limiter (APP-01)
 *
 * Enforces strict per-user/per-IP limits:
 * Maximum 30 queries per 10-second window. Any attempt exceeding 30 requests within 10 seconds is rejected immediately (HTTP 429).
 *
 * Architecture:
 * 1. Primary: Shared atomic backend (Render Key Value / Redis) using atomic Lua scripts.
 * 2. Secondary/Development: Process-local sliding window memory store.
 * 3. Production Failure Policy: Fails closed in production if shared store is unconfigured.
 */

import Redis from 'ioredis';
import crypto from 'crypto';
import { getRedisClient, isRedisConfigured } from './security/redis-client';

export interface RateLimitRecord {
  timestamps: number[];
}

export interface RateLimitOptions {
  windowMs?: number; // Time window in milliseconds (default: 10,000ms = 10 seconds)
  maxRequests?: number; // Max requests allowed per window (default: 30)
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  max: number;
  resetInMs: number;
}

export interface DistributedRateLimitStore {
  consume(
    key: string,
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitResult> | RateLimitResult;
}

const memoryStore = new Map<string, RateLimitRecord>();
let activeDistributedStore: DistributedRateLimitStore | null = null;

// Clean up stale entries every 30 seconds in process memory
if (typeof setInterval !== 'undefined') {
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    memoryStore.forEach((record: RateLimitRecord, key: string) => {
      record.timestamps = record.timestamps.filter((t: number) => now - t < 60000);
      if (record.timestamps.length === 0) {
        memoryStore.delete(key);
      }
    });
  }, 30000);
  if (cleanupTimer && typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }
}

/**
 * Validates production rate limiter configuration.
 * Fails closed in production if no shared atomic backend (Redis / Render Key Value) is configured.
 */
export function validateRateLimiterConfig(): { valid: boolean; error?: string } {
  const isProduction =
    process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  const hasRedis = isRedisConfigured();

  if (isProduction && !hasRedis && process.env.ALLOW_LOCAL_RATE_LIMIT_IN_PROD !== 'true') {
    return {
      valid: false,
      error:
        'CRITICAL: REDIS_URL (or KEYVALUE_URL) is required in production for shared atomic rate limiting and blacklist synchronization across instances.',
    };
  }

  return { valid: true };
}

/**
 * Redis-backed atomic sliding window rate limiter.
 * Uses atomic Lua script to evaluate and record requests within the window.
 *
 * Requirements (Gate 1 Accuracy Remediation):
 * 1. Redis Server Time: Obtains current time via redis.call('TIME') inside the script,
 *    eliminating dependence on application-instance wall clocks or clock skew.
 * 2. CSPRNG Member Generation: Each request is inserted with a crypto.randomUUID() member
 *    supplied as an argument, preventing member collisions when multiple requests occur
 *    within the exact same millisecond.
 * 3. Atomic Single-Key Execution: Operates strictly on KEYS[1], guaranteeing 100% atomicity
 *    and avoiding cross-slot key access.
 * 4. Sliding-Window Cleanup & TTL: Automatically purges elements older than nowMs - windowMs
 *    and refreshes the key expiration to windowMs * 2.
 */
const ATOMIC_SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local windowMs = tonumber(ARGV[1])
local maxRequests = tonumber(ARGV[2])
local member = ARGV[3]

-- 1. Authoritative time from Redis server clock (eliminates client wall-clock drift)
local timeArray = redis.call('TIME')
local nowSec = tonumber(timeArray[1])
local nowMicro = tonumber(timeArray[2])
local nowMs = (nowSec * 1000) + math.floor(nowMicro / 1000)

local ttlSec = math.ceil(windowMs / 1000)
local clearBefore = nowMs - windowMs

-- 2. Atomic sliding-window cleanup
redis.call('ZREMRANGEBYSCORE', key, 0, clearBefore)
local currentCount = redis.call('ZCARD', key)

-- 3. Atomic threshold evaluation and member insertion
if currentCount < maxRequests then
  redis.call('ZADD', key, nowMs, member)
  redis.call('EXPIRE', key, ttlSec * 2)
  return {1, currentCount + 1, maxRequests, windowMs, nowMs}
else
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestScore = nowMs
  if oldest and #oldest >= 2 then
    oldestScore = tonumber(oldest[2])
  end
  local resetInMs = math.max(0, windowMs - (nowMs - oldestScore))
  return {0, currentCount, maxRequests, resetInMs, nowMs}
end
`;

export class RedisRateLimitStore implements DistributedRateLimitStore {
  private redis: Redis;

  constructor(redis: Redis) {
    this.redis = redis;
  }

  async consume(key: string, maxRequests: number, windowMs: number): Promise<RateLimitResult> {
    const rateLimitKey = `ratelimit:${key}`;
    const member = crypto.randomUUID();

    try {
      const res = (await this.redis.eval(
        ATOMIC_SLIDING_WINDOW_LUA,
        1,
        rateLimitKey,
        windowMs,
        maxRequests,
        member
      )) as [number, number, number, number, number];

      const allowed = res[0] === 1;
      const count = Number(res[1]);
      const max = Number(res[2]);
      const resetInMs = Number(res[3]);

      return { allowed, count, max, resetInMs };
    } catch (err: any) {
      console.error('[REDIS RATELIMIT EVAL ERROR]', err.message);
      // In production or Render, failure to communicate with shared store fails closed
      if (process.env.NODE_ENV === 'production' || process.env.RENDER === 'true') {
        return {
          allowed: false,
          count: maxRequests,
          max: maxRequests,
          resetInMs: windowMs,
        };
      }
      return evaluateLocalRateLimit(key, { windowMs, maxRequests });
    }
  }
}

/**
 * Configure or override the shared distributed rate limit store.
 */
export function setDistributedRateLimitStore(store: DistributedRateLimitStore | null): void {
  activeDistributedStore = store;
}

export function getDistributedRateLimitStore(): DistributedRateLimitStore | null {
  if (!activeDistributedStore) {
    const redis = getRedisClient();
    if (redis) {
      activeDistributedStore = new RedisRateLimitStore(redis);
    }
  }
  return activeDistributedStore;
}

export function clearRateLimitMemoryStore(): void {
  memoryStore.clear();
}

/**
 * Synchronous local sliding-window rate limit evaluation (fallback or local process store).
 */
export function evaluateLocalRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): RateLimitResult {
  const windowMs = options.windowMs || 10000;
  const maxRequests = options.maxRequests || 30;
  const now = Date.now();

  let record = memoryStore.get(identifier);
  if (!record) {
    record = { timestamps: [] };
    memoryStore.set(identifier, record);
  }

  // Purge timestamps outside the active window
  record.timestamps = record.timestamps.filter((time: number) => now - time < windowMs);

  if (record.timestamps.length >= maxRequests) {
    const oldest = record.timestamps[0];
    const resetInMs = Math.max(0, windowMs - (now - oldest));
    return {
      allowed: false,
      count: record.timestamps.length,
      max: maxRequests,
      resetInMs,
    };
  }

  // Atomically record timestamp for accepted request
  record.timestamps.push(now);

  return {
    allowed: true,
    count: record.timestamps.length,
    max: maxRequests,
    resetInMs: windowMs,
  };
}

/**
 * Shared atomic rate limiter: checks distributed store (Render Key Value / Redis) if configured.
 * In production without Redis configured, fails closed safely.
 */
export async function checkSharedRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const windowMs = options.windowMs || 10000;
  const maxRequests = options.maxRequests || 30;

  const config = validateRateLimiterConfig();
  if (!config.valid) {
    return {
      allowed: false,
      count: maxRequests,
      max: maxRequests,
      resetInMs: windowMs,
    };
  }

  const store = getDistributedRateLimitStore();
  if (store) {
    return await store.consume(identifier, maxRequests, windowMs);
  }

  return evaluateLocalRateLimit(identifier, options);
}

/**
 * Synchronous checkRateLimit (backward-compatible).
 */
export function checkRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): RateLimitResult {
  const config = validateRateLimiterConfig();
  if (!config.valid) {
    return {
      allowed: false,
      count: options.maxRequests || 30,
      max: options.maxRequests || 30,
      resetInMs: options.windowMs || 10000,
    };
  }

  const store = getDistributedRateLimitStore();
  if (store) {
    const res = store.consume(
      identifier,
      options.maxRequests || 30,
      options.windowMs || 10000
    );
    if (res && typeof (res as any).then === 'function') {
      // For synchronous callers when async store is attached, evaluate local
      return evaluateLocalRateLimit(identifier, options);
    }
    return res as RateLimitResult;
  }

  return evaluateLocalRateLimit(identifier, options);
}
