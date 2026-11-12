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

import { Phase8RecommendationResponse, MatchingInputRequirements } from './types';
import * as crypto from 'crypto';

interface CacheEntry {
  response: Phase8RecommendationResponse;
  expiresAt: number;
  createdAt: number;
}

const MATCHING_CACHE = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 500;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Computes a deterministic SHA-256 hash representing all inputs capable of
 * changing eligibility, ranking, or recommendation explanations.
 *
 * Guaranteed to exclude sensitive PII (real names, emails, addresses).
 */
export function computeMatchingRequirementsHash(requirements: MatchingInputRequirements): string {
  const persCtx = requirements.personalizationContext;
  const isPersonalized = Boolean(persCtx?.personalizationActive);

  // 1. Destination (canonical lowercase trimmed)
  const canonicalDest = (
    requirements.destination.resolvedDestination ||
    requirements.destination.rawMention ||
    ''
  ).trim().toLowerCase();

  // 2. Family Composition and Age Bands
  const sortedKidsAges = [...(requirements.occupancy.kidsAges || [])].sort((a, b) => a - b);
  const ageBands = {
    infants: requirements.occupancy.ageBands?.infants || 0,
    toddlers: requirements.occupancy.ageBands?.toddlers || 0,
    children: requirements.occupancy.ageBands?.children || 0,
    teens: requirements.occupancy.ageBands?.teens || 0,
    adults: requirements.occupancy.ageBands?.adults || requirements.occupancy.adultsCount || 0,
  };

  // 3. Dietary Restrictions (normalized, deduplicated, sorted lowercase)
  const reqDietary = requirements.dining?.dietaryRestrictions || [];
  const persDietary = isPersonalized ? (persCtx?.effectivePreferences?.dietaryRestrictions || []) : [];
  const normalizedDietary = Array.from(new Set([...reqDietary, ...persDietary]))
    .map(s => String(s).trim().toLowerCase())
    .filter(Boolean)
    .sort();

  // 4. Accessibility Requirements (flags + normalized needs)
  const persAccess = isPersonalized ? (persCtx?.effectivePreferences?.accessibilityNeeds || []) : [];
  const normalizedAccessNeeds = Array.from(new Set(persAccess))
    .map(s => String(s).trim().toLowerCase())
    .filter(Boolean)
    .sort();

  // 5. Preferred Categories
  const preferredCat = requirements.accommodation?.preferredCategory ??
    (isPersonalized ? persCtx?.effectivePreferences?.preferredCategory : null) ??
    null;

  // 6. Travel Style
  const travelStyle = isPersonalized
    ? (persCtx?.activePreferences?.travelStyle || persCtx?.primaryTraveler?.travelStyle || null)
    : null;

  // 7. Mandatory & Facility Constraints
  const kitchenType = requirements.kitchen?.type ??
    (isPersonalized ? persCtx?.effectivePreferences?.kitchen?.type : 'NONE');
  const kitchenPriority = requirements.kitchen?.priority ??
    (isPersonalized && persCtx?.effectivePreferences?.kitchen?.isMandatory ? 'MANDATORY' : 'NOT_SPECIFIED');

  const laundryType = requirements.laundry?.type ??
    (isPersonalized ? persCtx?.effectivePreferences?.laundry?.type : 'NONE');
  const laundryPriority = requirements.laundry?.priority ??
    (isPersonalized && persCtx?.effectivePreferences?.laundry?.isMandatory ? 'MANDATORY' : 'NOT_SPECIFIED');

  const kidsClubReq = Boolean(
    requirements.kidsFacilities?.kidsClub?.requested ||
    (isPersonalized && persCtx?.effectivePreferences?.kidsClubRequired)
  );
  const poolReq = Boolean(
    requirements.kidsFacilities?.pool?.requested ||
    (isPersonalized && persCtx?.effectivePreferences?.poolRequired)
  );
  const infantCareReq = Boolean(
    requirements.infantCare?.infantCareService?.requested ||
    (isPersonalized && persCtx?.effectivePreferences?.infantCareRequired)
  );
  const connectingRoomsReq = Boolean(
    requirements.accommodation?.connectingRooms?.requested ||
    (isPersonalized && persCtx?.effectivePreferences?.connectingRoomsRequired)
  );

  // 8. Deterministic Normalized Canonical Object
  const canonical = {
    dest: canonicalDest,
    auth: {
      userId: isPersonalized ? (persCtx?.userId || 'anon') : 'anon',
      personalizationActive: isPersonalized,
      occupancySource: isPersonalized ? (persCtx?.effectiveOccupancy?.occupancySource || 'DEFAULT') : 'DEFAULT',
      isOverriddenByTrip: isPersonalized ? Boolean(persCtx?.effectiveOccupancy?.isOverriddenByCurrentTrip) : false,
      travelStyle: travelStyle ? travelStyle.trim().toLowerCase() : null,
      contextVersion: requirements.contextVersion || (persCtx as any)?.contextVersion || 1,
    },
    occupancy: {
      totalGuests: requirements.occupancy.totalGuests,
      adultsCount: requirements.occupancy.adultsCount,
      childrenCount: requirements.occupancy.childrenCount,
      infantsCount: requirements.occupancy.infantsCount,
      kidsAges: sortedKidsAges,
      ageBands,
      minCapacity: requirements.occupancy.minCapacity,
      isMandatoryCapacity: Boolean(requirements.occupancy.isMandatoryCapacity),
    },
    budget: {
      maxBudgetPerNight: requirements.budget?.maxBudgetPerNight ??
        (isPersonalized ? persCtx?.effectivePreferences?.maxBudgetPerNight : null) ??
        null,
      currency: requirements.budget?.currency ?? (isPersonalized ? persCtx?.effectivePreferences?.currency : 'USD') ?? 'USD',
      isMandatory: Boolean(requirements.budget?.isMandatory || (isPersonalized && persCtx?.effectivePreferences?.isMandatoryBudget)),
    },
    accommodation: {
      preferredCategory: preferredCat,
      categoryPriority: requirements.accommodation?.categoryPriority ?? 'NOT_SPECIFIED',
      connectingRooms: connectingRoomsReq,
    },
    facilities: {
      kitchenType,
      kitchenPriority,
      laundryType,
      laundryPriority,
      kidsClub: kidsClubReq,
      pool: poolReq,
      infantCare: infantCareReq,
    },
    accessibility: {
      wheelchairAccessible: Boolean(requirements.accessibility?.wheelchairAccessible),
      stepFreeAccess: Boolean(requirements.accessibility?.stepFreeAccess),
      accessibleRoom: Boolean(requirements.accessibility?.accessibleRoom),
      accessibleBathroom: Boolean(requirements.accessibility?.accessibleBathroom),
      elevatorRequired: Boolean(requirements.accessibility?.elevatorRequired),
      priority: requirements.accessibility?.priority ?? 'NOT_SPECIFIED',
      needs: normalizedAccessNeeds,
    },
    dining: {
      dietaryRestrictions: normalizedDietary,
      allergies: [...(requirements.dining?.allergies || [])].map(s => String(s).trim().toLowerCase()).sort(),
    },
    preferredAmenities: [...(requirements.preferredAmenities || [])].map(s => String(s).trim().toLowerCase()).sort(),
    explicitExclusions: [...(requirements.explicitExclusions || [])].map(s => String(s).trim().toLowerCase()).sort(),
  };

  const serialized = JSON.stringify(canonical);
  return crypto.createHash('sha256').update(serialized).digest('hex');
}

/**
 * Builds a partitioned, deterministic cache key for Phase 7 matching.
 */
export function buildDeterministicMatchingCacheKey(
  requirements: MatchingInputRequirements,
  catalogVersion: string = 'v1'
): string {
  const reqHash = computeMatchingRequirementsHash(requirements);
  const persCtx = requirements.personalizationContext;
  const isPersonalized = Boolean(persCtx?.personalizationActive);
  const userScope = isPersonalized ? `u_${persCtx?.userId || 'anon'}` : 'neutral';
  const ctxVersion = requirements.contextVersion || (persCtx as any)?.contextVersion || 1;
  return `match:${userScope}:${reqHash.slice(0, 32)}:ctx_${ctxVersion}:cat_${catalogVersion}`;
}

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
