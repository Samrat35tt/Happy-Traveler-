/**
 * HappyTraveler — Render Key Value / Redis Client Singleton (APP-01)
 *
 * Manages connections to Render Key Value or any standard Redis-compatible store.
 * Render automatically sets REDIS_URL (or KEYVALUE_URL) in environment variables.
 */

import Redis from 'ioredis';

let redisInstance: Redis | null = null;

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL || process.env.KEYVALUE_URL);
}

export function getRedisClient(): Redis | null {
  const url = process.env.REDIS_URL || process.env.KEYVALUE_URL;
  if (!url) {
    return null;
  }

  if (!redisInstance) {
    redisInstance = new Redis(url, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy(times) {
        const delay = Math.min(times * 100, 2000);
        return delay;
      },
    });

    redisInstance.on('error', (err) => {
      // Suppress unhandled crash while logging security/operational alert
      console.error('[REDIS CLIENT ERROR]', err.message);
    });
  }

  return redisInstance;
}

export function setCustomRedisClient(client: Redis | null): void {
  redisInstance = client;
}

export async function closeRedisClient(): Promise<void> {
  if (redisInstance) {
    const client = redisInstance;
    redisInstance = null;
    try {
      await client.quit();
    } catch {
      client.disconnect();
    }
  }
}
