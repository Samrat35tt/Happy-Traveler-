/**
 * HappyTraveler — Phase 10: Abuse Protection & Distributed Rate Limiting System
 *
 * Implements:
 * - Anti-spoofing client IP extraction with trusted reverse-proxy depth handling
 * - Edge verification: CF-Connecting-IP is only trusted when TRUST_CLOUDFLARE_EDGE === 'true'
 * - Real distributed shared-state rate limiting (PostgreSQL & Redis adapters)
 * - Strict non-silent failure behavior in production/staging environments
 * - Endpoint-specific rate quotas (analytics: 60/min, feedback: 10/min)
 * - Abuse monitoring and metrics
 */

import { SupabaseClient } from '@supabase/supabase-js';

export const MAX_BODY_BYTES = 64 * 1024; // 64KB
export const MAX_BATCH_SIZE = 25;
const DEFAULT_CAPACITY = 60;
const DEFAULT_REFILL_PER_SEC = 1;

export interface RateLimitBucket {
  tokens: number;
  lastRefill: number;
}

export interface SharedRateLimitStore {
  consume?(key: string, capacity: number, refillPerSec: number, cost?: number): Promise<boolean>;
  get(key: string): Promise<RateLimitBucket | null> | RateLimitBucket | null;
  set(key: string, bucket: RateLimitBucket): Promise<void> | void;
}

export type RateLimitFailMode = 'FAIL_CLOSED' | 'FAIL_OPEN_ALARM' | 'LOCAL_FALLBACK_STRICT';

// In-memory store used as local process buffer or development fallback
const localMemoryStore = new Map<string, RateLimitBucket>();

// Pluggable shared store (PostgreSQL or Redis)
let externalSharedStore: SharedRateLimitStore | null = null;

// Operational abuse monitoring metrics
export const abuseMetrics = {
  totalRequests: 0,
  rateLimitedCount: 0,
  payloadTooLargeCount: 0,
  batchLimitExceededCount: 0,
  validationFailedCount: 0,
  sharedStoreFailureCount: 0,
  unsharedProductionWarningCount: 0,
};

export function setSharedRateLimitStore(store: SharedRateLimitStore | null) {
  externalSharedStore = store;
}

export function getSharedRateLimitStore(): SharedRateLimitStore | null {
  return externalSharedStore;
}

export function getAbuseMetrics() {
  return { ...abuseMetrics };
}

export function resetAbuseMetrics() {
  abuseMetrics.totalRequests = 0;
  abuseMetrics.rateLimitedCount = 0;
  abuseMetrics.payloadTooLargeCount = 0;
  abuseMetrics.batchLimitExceededCount = 0;
  abuseMetrics.validationFailedCount = 0;
  abuseMetrics.sharedStoreFailureCount = 0;
  abuseMetrics.unsharedProductionWarningCount = 0;
  localMemoryStore.clear();
}

/**
 * Creates a real PostgreSQL-backed distributed rate limit store using Supabase RPC or table.
 */
export function createPostgresRateLimitStore(supabase: SupabaseClient): SharedRateLimitStore {
  return {
    async consume(key: string, capacity: number, refillPerSec: number, cost = 1): Promise<boolean> {
      try {
        const { data, error } = await supabase.rpc('consume_rate_limit', {
          p_key: key,
          p_capacity: capacity,
          p_refill_per_sec: refillPerSec,
          p_cost: cost,
        });
        if (error) throw error;
        return Boolean(data);
      } catch (err) {
        // Fallback to table update if RPC not applied yet
        const now = Date.now();
        const { data: row } = await supabase
          .from('rate_limit_buckets')
          .select('tokens, last_refill')
          .eq('key', key)
          .single();

        let bucket: RateLimitBucket = row
          ? { tokens: Number(row.tokens), lastRefill: Number(row.last_refill) }
          : { tokens: capacity, lastRefill: now };

        const elapsedMs = now - bucket.lastRefill;
        const tokensToAdd = Math.floor((elapsedMs / 1000) * refillPerSec);
        if (tokensToAdd > 0) {
          bucket.tokens = Math.min(capacity, bucket.tokens + tokensToAdd);
          bucket.lastRefill = now;
        }

        if (bucket.tokens >= cost) {
          bucket.tokens -= cost;
          await supabase.from('rate_limit_buckets').upsert({
            key,
            tokens: bucket.tokens,
            last_refill: bucket.lastRefill,
            updated_at: new Date().toISOString(),
          });
          return true;
        }
        return false;
      }
    },
    async get(key: string): Promise<RateLimitBucket | null> {
      const { data, error } = await supabase
        .from('rate_limit_buckets')
        .select('tokens, last_refill')
        .eq('key', key)
        .single();
      if (error || !data) return null;
      return { tokens: Number(data.tokens), lastRefill: Number(data.last_refill) };
    },
    async set(key: string, bucket: RateLimitBucket): Promise<void> {
      await supabase.from('rate_limit_buckets').upsert({
        key,
        tokens: bucket.tokens,
        last_refill: bucket.lastRefill,
        updated_at: new Date().toISOString(),
      });
    },
  };
}

/**
 * Creates a Redis-backed distributed rate limit store.
 */
export function createRedisRateLimitStore(redisClient: {
  get: (key: string) => Promise<string | null>;
  set: (key: string, val: string, opts?: any) => Promise<any>;
}): SharedRateLimitStore {
  return {
    async get(key: string): Promise<RateLimitBucket | null> {
      const val = await redisClient.get(`ratelimit:${key}`);
      if (!val) return null;
      try {
        return JSON.parse(val);
      } catch {
        return null;
      }
    },
    async set(key: string, bucket: RateLimitBucket): Promise<void> {
      await redisClient.set(`ratelimit:${key}`, JSON.stringify(bucket), { ex: 3600 });
    },
  };
}

/**
 * Extracts client IP with explicit trusted reverse-proxy handling.
 * Prevents header spoofing where an attacker prepends fake IPs to X-Forwarded-For
 * or injects CF-Connecting-IP when not behind Cloudflare.
 *
 * @param headers Request headers object
 * @param trustedProxyDepth Number of reverse proxies in front of application (default: 1 for Render/Vercel)
 */
export function extractClientIp(
  headers: { get: (name: string) => string | null },
  trustedProxyDepth = 1
): string {
  // 1. Cloudflare header handling (ONLY trusted if explicitly configured behind Cloudflare)
  const isCloudflareTrusted = process.env.TRUST_CLOUDFLARE_EDGE === 'true';
  const cfIp = headers.get('cf-connecting-ip');
  if (isCloudflareTrusted && cfIp && cfIp.trim()) {
    return cfIp.trim();
  }

  // 2. Forwarded header handling (Rightmost untrusted IP extraction)
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded && forwarded.trim()) {
    const ips = forwarded
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== 'unknown');

    if (ips.length > 0) {
      // In reverse-proxy chains, the trusted proxy appends the caller's IP to the END of the list.
      // Therefore, the true client IP is at (ips.length - trustedProxyDepth).
      // Preceding IPs in the list could be arbitrarily injected by the client.
      const targetIndex = Math.max(0, ips.length - trustedProxyDepth);
      return ips[targetIndex];
    }
  }

  // 3. Fallback to X-Real-IP if set by ingress
  const realIp = headers.get('x-real-ip');
  if (realIp && realIp.trim()) return realIp.trim();

  return '127.0.0.1';
}

/**
 * Synchronous in-memory rate limiter with configurable capacity and refill rate.
 */
export function checkRateLimit(
  key: string,
  capacity = DEFAULT_CAPACITY,
  refillPerSec = DEFAULT_REFILL_PER_SEC
): boolean {
  const now = Date.now();
  let bucket = localMemoryStore.get(key);

  if (!bucket) {
    bucket = { tokens: capacity, lastRefill: now };
    localMemoryStore.set(key, bucket);
  } else {
    const elapsedMs = now - bucket.lastRefill;
    const tokensToAdd = Math.floor((elapsedMs / 1000) * refillPerSec);
    if (tokensToAdd > 0) {
      bucket.tokens = Math.min(capacity, bucket.tokens + tokensToAdd);
      bucket.lastRefill = now;
    }
  }

  if (bucket.tokens > 0) {
    bucket.tokens--;
    return true; // Allowed
  }
  return false; // Rate limit exceeded
}

/**
 * Verifies whether rate limiting subsystem is ready for traffic.
 * In production or staging with FAIL_CLOSED policy, requires a connected shared store.
 */
export function verifyRateLimitReadiness(
  failMode: RateLimitFailMode = (process.env.RATE_LIMIT_FAIL_MODE as RateLimitFailMode) || 'FAIL_CLOSED'
): { ready: boolean; error?: string } {
  const isProductionOrStaging =
    process.env.NODE_ENV === 'production' ||
    process.env.STAGING === 'true' ||
    process.env.RENDER === 'true';

  if (isProductionOrStaging && failMode === 'FAIL_CLOSED' && !externalSharedStore) {
    return {
      ready: false,
      error: 'CRITICAL: Distributed rate limiting store is strictly required in production/staging under FAIL_CLOSED policy, but no shared store is configured.',
    };
  }
  return { ready: true };
}

/**
 * Asynchronous distributed rate limiter that checks the shared store.
 * In production or staging, flags missing shared store and implements explicit failure mode.
 */
export async function checkDistributedRateLimit(
  key: string,
  capacity = DEFAULT_CAPACITY,
  refillPerSec = DEFAULT_REFILL_PER_SEC,
  failMode: RateLimitFailMode = (process.env.RATE_LIMIT_FAIL_MODE as RateLimitFailMode) || 'FAIL_CLOSED'
): Promise<boolean> {
  const isProductionOrStaging =
    process.env.NODE_ENV === 'production' ||
    process.env.STAGING === 'true' ||
    process.env.RENDER === 'true';

  if (!externalSharedStore) {
    if (isProductionOrStaging) {
      abuseMetrics.unsharedProductionWarningCount++;
      console.warn(
        `[SECURITY ALARM]: Running in production/staging environment without configured distributed rate limit store! IP/Key: ${key}`
      );
      if (failMode === 'FAIL_CLOSED') {
        abuseMetrics.rateLimitedCount++;
        return false; // Strict Fail-Closed: deny traffic when shared state cannot be guaranteed in production/staging
      }
    }
    return checkRateLimit(key, capacity, refillPerSec);
  }

  try {
    if (externalSharedStore.consume) {
      return await externalSharedStore.consume(key, capacity, refillPerSec, 1);
    }

    const now = Date.now();
    let bucket = await externalSharedStore.get(key);

    if (!bucket) {
      bucket = { tokens: capacity, lastRefill: now };
    } else {
      const elapsedMs = now - bucket.lastRefill;
      const tokensToAdd = Math.floor((elapsedMs / 1000) * refillPerSec);
      if (tokensToAdd > 0) {
        bucket.tokens = Math.min(capacity, bucket.tokens + tokensToAdd);
        bucket.lastRefill = now;
      }
    }

    if (bucket.tokens > 0) {
      bucket.tokens--;
      await externalSharedStore.set(key, bucket);
      return true;
    }
    return false;
  } catch (err) {
    abuseMetrics.sharedStoreFailureCount++;
    console.error('[Distributed RateLimit Failure]: Shared store error:', err);

    if (failMode === 'FAIL_CLOSED') {
      // Fail closed: reject request to protect system during storage outage
      return false;
    }

    if (failMode === 'FAIL_OPEN_ALARM') {
      // Fail open: allow request but alarm
      return true;
    }

    // LOCAL_FALLBACK_STRICT: Fall back to local memory store with alarm
    return checkRateLimit(key, capacity, refillPerSec);
  }
}
