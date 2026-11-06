/**
 * Production Sliding Window Rate Limiter
 * Enforces strict per-user/per-IP limits:
 * Maximum 30 queries per 10-second window. Any attempt exceeding 30 requests within 10 seconds is rejected immediately (HTTP 429).
 */

interface RateLimitRecord {
  timestamps: number[];
}

const memoryStore = new Map<string, RateLimitRecord>();

// Clean up stale entries every 30 seconds
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    memoryStore.forEach((record: RateLimitRecord, key: string) => {
      record.timestamps = record.timestamps.filter((t: number) => now - t < 10000);
      if (record.timestamps.length === 0) {
        memoryStore.delete(key);
      }
    });
  }, 30000);
}

export interface RateLimitOptions {
  windowMs?: number; // Time window in milliseconds (default: 10,000ms = 10 seconds)
  maxRequests?: number; // Max requests allowed per window (default: 30)
}

export function checkRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): { allowed: boolean; count: number; max: number; resetInMs: number } {
  const windowMs = options.windowMs || 10000; // Exactly 10 seconds
  const maxRequests = options.maxRequests || 30; // Max 30 queries per 10 seconds
  const now = Date.now();

  let record = memoryStore.get(identifier);
  if (!record) {
    record = { timestamps: [] };
    memoryStore.set(identifier, record);
  }

  // Purge timestamps older than 10 seconds
  record.timestamps = record.timestamps.filter((time: number) => now - time < windowMs);

  // If already at or above 30, strictly block the 31st request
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

  // Record timestamp for accepted request
  record.timestamps.push(now);

  return {
    allowed: true,
    count: record.timestamps.length,
    max: maxRequests,
    resetInMs: windowMs,
  };
}
