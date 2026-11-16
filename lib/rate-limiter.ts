/**
 * HappyTraveler — Production Sliding Window & Shared Atomic Rate Limiter (APP-01)
 *
 * Enforces strict per-user/per-IP limits:
 * Maximum 30 queries per 10-second window. Any attempt exceeding 30 requests within 10 seconds is rejected immediately (HTTP 429).
 *
 * Supports both:
 * 1. Process-local atomic sliding window memory store with periodic stale timestamp pruning.
 * 2. Pluggable shared distributed store interface (PostgreSQL / Redis / Cluster memory)
 *    ensuring atomic synchronization across multiple application instances.
 */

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

// Clean up stale entries every 30 seconds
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
 * Configure a shared atomic store for multi-instance deployments.
 */
export function setDistributedRateLimitStore(store: DistributedRateLimitStore | null): void {
  activeDistributedStore = store;
}

export function getDistributedRateLimitStore(): DistributedRateLimitStore | null {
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
 * Shared rate limiter: delegates to distributed store if configured, otherwise falls back to local.
 */
export async function checkSharedRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const windowMs = options.windowMs || 10000;
  const maxRequests = options.maxRequests || 30;

  if (activeDistributedStore) {
    return await activeDistributedStore.consume(identifier, maxRequests, windowMs);
  }

  return evaluateLocalRateLimit(identifier, options);
}

/**
 * Backward-compatible synchronous checkRateLimit.
 */
export function checkRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): RateLimitResult {
  if (activeDistributedStore) {
    const res = activeDistributedStore.consume(
      identifier,
      options.maxRequests || 30,
      options.windowMs || 10000
    );
    if (res && typeof (res as any).then === 'function') {
      // Async store attached: fallback to local evaluation synchronously for non-async callers
      return evaluateLocalRateLimit(identifier, options);
    }
    return res as RateLimitResult;
  }
  return evaluateLocalRateLimit(identifier, options);
}
