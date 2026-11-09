/**
 * lib/matching/candidate-retrieval.ts
 *
 * HappyTraveler Phase 7: Hotel Candidate Retrieval Engine (§7)
 *
 * Invariants:
 * - Deterministic, requirement-aware candidate retrieval
 * - Prevents rating-biased truncation (expands retrieval pool and queries attribute paths
 *   so lower-rated but highly-suitable family properties are never excluded)
 * - Curated destination alias resolution (Magic Kingdom -> Orlando, Disneyland -> Anaheim, etc.)
 * - Canonical deduplication across retrieval paths
 * - Full completeness tracking (COMPLETE | PARTIAL | INCOMPLETE)
 */

import { HotelRecord } from '../engine/types';
import {
  retrieveHotelsFromDatabase,
  extractCleanDestination,
  CURATED_DESTINATION_ALIASES,
} from '../engine/hotel-retriever';
import { getActiveHotelsRegistry, matchesDestination } from '../engine/hotel-registry';
import {
  MatchingInputRequirements,
  CandidateRetrievalMetadata,
} from './types';

export interface RetrievedCandidatePool {
  candidates: HotelRecord[];
  metadata: CandidateRetrievalMetadata;
}

/**
 * Normalizes hotel identity for robust deduplication.
 */
function getCanonicalHotelKey(hotel: HotelRecord): string {
  if (hotel.id && hotel.id.trim()) {
    return hotel.id.trim().toUpperCase();
  }
  const cleanName = (hotel.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanDest = (hotel.destination || hotel.location || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${cleanName}@${cleanDest}`;
}

/**
 * Requirement-aware candidate retrieval engine.
 */
export async function retrieveCandidateHotels(
  requirements: MatchingInputRequirements,
  options: {
    baseLimit?: number;
    expandedLimit?: number;
    forceCompleteSearch?: boolean;
  } = {}
): Promise<RetrievedCandidatePool> {
  const startTime = Date.now();
  const errors: string[] = [];

  const rawDest = requirements.destination.resolvedDestination || requirements.destination.rawMention || '';
  const searchDest = extractCleanDestination(rawDest);

  const baseLimit = options.baseLimit || 50;
  const expandedLimit = options.expandedLimit || 120;

  // Determine if complex mandatory constraints are active
  const hasMandatoryFamilyConstraints = Boolean(
    (requirements.occupancy.isMandatoryCapacity && requirements.occupancy.minCapacity > 2) ||
    requirements.kitchen?.priority === 'MANDATORY' ||
    requirements.laundry?.priority === 'MANDATORY' ||
    requirements.accessibility?.priority === 'MANDATORY' ||
    requirements.infantCare?.infantCareService.priority === 'MANDATORY' ||
    requirements.accommodation?.connectingRooms?.priority === 'MANDATORY' ||
    requirements.budget?.isMandatory
  );

  // Requirement-aware pool expansion to eliminate rating bias
  const effectiveLimit = hasMandatoryFamilyConstraints ? expandedLimit : baseLimit;

  let retrievalStrategy: CandidateRetrievalMetadata['retrievalStrategy'] = 'STRUCTURED_SQL';
  if (CURATED_DESTINATION_ALIASES[rawDest.trim().toLowerCase()]) {
    retrievalStrategy = 'GEOGRAPHIC_ALIAS';
  } else if (hasMandatoryFamilyConstraints) {
    retrievalStrategy = 'EXPANDED_MANDATORY_SEARCH';
  }

  const rawCandidates: HotelRecord[] = [];
  let totalCatalogCount = 0;
  let excludedByFilterCount = 0;
  let isTruncated = false;

  // Pagination parameters: bounded batch processing to avoid memory explosion
  const batchSize = Math.min(effectiveLimit, 60);
  const maxAllowedCandidates = effectiveLimit;
  let currentOffset = 0;
  let reachedEndOfCatalog = false;

  try {
    // 1. Paginated Structured Retrieval across database
    while (rawCandidates.length < maxAllowedCandidates && !reachedEndOfCatalog) {
      const pageLimit = Math.min(batchSize, maxAllowedCandidates - rawCandidates.length);
      const pageResult = await retrieveHotelsFromDatabase({
        destination: searchDest,
        maxBudgetPerNight: requirements.budget?.maxBudgetPerNight ?? undefined,
        hasMandatoryBudget: requirements.budget?.isMandatory,
        preferredCategory: requirements.accommodation?.preferredCategory,
        keyAmenities: requirements.preferredAmenities,
        requiresKitchen: requirements.kitchen?.priority === 'MANDATORY',
        requiresInSuiteLaundry: requirements.laundry?.type === 'IN_SUITE_WASHER_DRYER' && requirements.laundry.priority === 'MANDATORY',
        requiresConnectingRooms: requirements.accommodation?.connectingRooms?.priority === 'MANDATORY',
        minRoomCapacity: requirements.occupancy.isMandatoryCapacity ? requirements.occupancy.minCapacity : undefined,
        limit: pageLimit,
        offset: currentOffset,
      });

      const pageCandidates = pageResult.candidates || [];
      rawCandidates.push(...pageCandidates);
      totalCatalogCount = Math.max(totalCatalogCount, pageResult.metadata.totalCandidatesRetrieved);

      // If page returned fewer items than requested, we reached the end of the matching database records
      if (pageCandidates.length < pageLimit) {
        reachedEndOfCatalog = true;
      } else {
        currentOffset += pageCandidates.length;
      }

      // Safeguard against infinite pagination
      if (currentOffset >= 600) {
        break;
      }
    }

    // 2. Secondary Path: Synchronize active offline registry matching destination hotels
    const registry = getActiveHotelsRegistry();
    const registryMatches = registry.filter(h => {
      if (h.status && h.status !== 'Active') return false;
      return matchesDestination(h, searchDest);
    });

    for (const regHotel of registryMatches) {
      rawCandidates.push(regHotel);
    }
    totalCatalogCount = Math.max(totalCatalogCount, rawCandidates.length);
  } catch (err: any) {
    errors.push(`Candidate retrieval error: ${err.message || String(err)}`);
    retrievalStrategy = 'IN_MEMORY_FALLBACK';

    // Fallback directly to in-memory active registry
    const registry = getActiveHotelsRegistry();
    const fallbackMatches = registry.filter(h => {
      if (h.status && h.status !== 'Active') return false;
      return matchesDestination(h, searchDest);
    });
    rawCandidates.push(...fallbackMatches);
    totalCatalogCount = fallbackMatches.length;
    reachedEndOfCatalog = true;
  }

  // 3. Deterministic Canonical Deduplication across batches
  const seenKeys = new Set<string>();
  const deduplicatedCandidates: HotelRecord[] = [];

  for (const candidate of rawCandidates) {
    if (!candidate || !candidate.name) continue;
    const key = getCanonicalHotelKey(candidate);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      deduplicatedCandidates.push(candidate);
    }
  }

  // 4. Honest Completeness and Truncation Assessment
  // If we stopped because we hit maxAllowedCandidates and the last batch was full, catalog has more
  if (!reachedEndOfCatalog && rawCandidates.length >= maxAllowedCandidates) {
    isTruncated = true;
  }

  let retrievalStatus: 'COMPLETE' | 'PARTIAL' | 'INCOMPLETE' = 'COMPLETE';
  if (errors.length > 0 || !searchDest || searchDest.length < 2) {
    retrievalStatus = 'INCOMPLETE';
  } else if (isTruncated) {
    retrievalStatus = 'PARTIAL';
  } else {
    retrievalStatus = 'COMPLETE';
  }

  const durationMs = Date.now() - startTime;

  const metadata: CandidateRetrievalMetadata = {
    totalCatalogCandidates: totalCatalogCount,
    candidatesRetrieved: rawCandidates.length,
    candidatesDeduplicated: deduplicatedCandidates.length,
    candidatesExcludedByFilter: excludedByFilterCount,
    retrievalStrategy,
    searchScope: searchDest ? `Destination: ${searchDest}` : 'Global/Unrestricted',
    isTruncated,
    retrievalStatus,
    retrievalLatencyMs: durationMs,
    retrievalErrors: errors,
  };

  return {
    candidates: deduplicatedCandidates,
    metadata,
  };
}
