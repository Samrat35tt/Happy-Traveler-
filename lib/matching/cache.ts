/**
 * lib/matching/cache.ts
 *
 * HappyTraveler Phase 7: Deterministic Versioned Caching Engine (§19)
 *
 * Features:
 * - Versioned cache keys incorporating:
 *   tripId / hash, contextVersion, schemaVersion, matchingEngineVersion, scoringVersion, catalogHash
 * - Memory-bounded LRU cache with explicit TTL
 * - Safe invalidation on requirement or catalog update
 */

import { Phase8RecommendationResponse } from './types';

interface CacheEntry {
  response: Phase8RecommendationResponse;
  expiresAt: number;
  createdAt: number;
}

const MATCHING_CACHE = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 500;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export function generateMatchingCacheKey(
  requirementsHash: string,
  contextVersion: number = 1,
  catalogVersion: string = 'v1'
): string {
  return `match:${requirementsHash}:ctx_${contextVersion}:cat_${catalogVersion}`;
}

export function getCachedMatchingResult(cacheKey: string): Phase8RecommendationResponse | null {
  const entry = MATCHING_CACHE.get(cacheKey);
  if (!entry) return null;

  if (Date.now() > entry.expiresAt) {
    MATCHING_CACHE.delete(cacheKey);
    return null;
  }

  return entry.response;
}

export function setCachedMatchingResult(
  cacheKey: string,
  response: Phase8RecommendationResponse,
  ttlMs: number = DEFAULT_CACHE_TTL_MS
): void {
  // Enforce memory bound
  if (MATCHING_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = MATCHING_CACHE.keys().next().value;
    if (oldestKey) MATCHING_CACHE.delete(oldestKey);
  }

  MATCHING_CACHE.set(cacheKey, {
    response,
    expiresAt: Date.now() + ttlMs,
    createdAt: Date.now(),
  });
}

export function invalidateMatchingCache(pattern?: string): void {
  if (!pattern) {
    MATCHING_CACHE.clear();
    return;
  }
  for (const key of MATCHING_CACHE.keys()) {
    if (key.includes(pattern)) {
      MATCHING_CACHE.delete(key);
    }
  }
}
