/**
 * lib/matching/matching-engine.ts
 *
 * HappyTraveler Phase 7: Hotel Matching & Recommendation Engine (§6, §18)
 *
 * Implements the deterministic 11-stage matching and recommendation pipeline:
 *  1. Input Contract Validation
 *  2. Destination Candidate Retrieval (requirement-aware, rating-bias-free)
 *  3. Candidate Completeness Check
 *  4. Hotel Data and Evidence Resolution
 *  5. Hard Constraint Evaluation (5-way status)
 *  6. Eligibility Classification (4-way classification)
 *  7. Preference-Based Scoring (configurable, versioned weights)
 *  8. Evidence and Data Quality Assessment
 *  9. Ranking and Diversity Control (deterministic tie-breaking)
 * 10. Explanation Generation (evidence-backed, non-hallucinatory)
 * 11. Final Response Validation & Phase 8 Contract Delivery
 */

import {
  ParsedTripIntent,
  StructuredTravelRequirementOutput,
  HotelRecord,
} from '../engine/types';
import {
  Phase8RecommendationResponse,
  MatchingOverallStatus,
  RecommendedHotelCandidate,
  MATCHING_ENGINE_VERSION,
  SCORING_MODEL_VERSION,
  MatchingEngineConfig,
  PersonalizationContextPayload,
} from './types';
import { normalizeMatchingRequirements } from './input-adapter';
import { retrieveCandidateHotels } from './candidate-retrieval';
import { resolveHotelEvidence } from './evidence-resolver';
import { evaluateHotelEligibility, evaluateBudgetClassification } from './deterministic-eligibility';
import {
  scoreHotelPreferences,
  rankCandidates,
  DEFAULT_MATCHING_CONFIG,
} from './preference-ranker';
import { generateStructuredExplanation } from './explanation-generator';
import {
  generateMatchingCacheKey,
  buildDeterministicMatchingCacheKey,
  getCachedMatchingResult,
  setCachedMatchingResult,
} from './cache';

export interface MatchingExecutionOptions {
  phase6Output?: StructuredTravelRequirementOutput;
  legacyIntent?: Partial<ParsedTripIntent>;
  familyContext?: any;
  personalizationContext?: PersonalizationContextPayload;
  requestId?: string;
  config?: Partial<MatchingEngineConfig>;
  skipCache?: boolean;
}

/**
 * Executes the complete Phase 7 matching pipeline.
 */
export async function executeMatchingEngine(
  options: MatchingExecutionOptions
): Promise<Phase8RecommendationResponse> {
  const pipelineStartTime = Date.now();
  const config: MatchingEngineConfig = {
    ...DEFAULT_MATCHING_CONFIG,
    ...(options.config || {}),
  };

  // ───────────────────────────────────────────────────────────────────────────
  // STAGE 1: INPUT CONTRACT VALIDATION
  // ───────────────────────────────────────────────────────────────────────────
  const t1 = Date.now();
  const requirements = normalizeMatchingRequirements({
    phase6Output: options.phase6Output,
    legacyIntent: options.legacyIntent,
    familyContext: options.familyContext,
    requestId: options.requestId,
    personalizationContext: options.personalizationContext || options.familyContext?.personalizationContext,
  });

  const rawDest = requirements.destination.resolvedDestination || requirements.destination.rawMention || '';

  // Check for insufficient input
  if (!rawDest || !requirements.searchAuthorized) {
    const emptyResponse: Phase8RecommendationResponse = {
      contractVersion: '1.0.0',
      matchingEngineVersion: MATCHING_ENGINE_VERSION,
      scoringModelVersion: SCORING_MODEL_VERSION,
      requestId: requirements.requestId,
      tripId: requirements.tripId,
      contextVersion: requirements.contextVersion,
      evaluationTimestamp: new Date().toISOString(),
      overallStatus: !requirements.searchAuthorized ? 'INSUFFICIENT_REQUIREMENTS' : 'INSUFFICIENT_REQUIREMENTS',
      statusMessage: !requirements.searchAuthorized
        ? 'Search is not authorized by conversational context.'
        : 'Destination is missing or insufficiently specified to initiate matching.',
      retrievalMetadata: {
        totalCatalogCandidates: 0,
        candidatesRetrieved: 0,
        candidatesDeduplicated: 0,
        candidatesExcludedByFilter: 0,
        retrievalStrategy: 'STRUCTURED_SQL',
        searchScope: 'None',
        isTruncated: false,
        retrievalStatus: 'INCOMPLETE',
        retrievalLatencyMs: 0,
        retrievalErrors: ['Missing destination'],
      },
      results: {
        eligibleRecommendations: [],
        needsVerification: [],
        ineligibleCandidatesCount: 0,
      },
      telemetry: {
        candidateRetrievalLatencyMs: 0,
        eligibilityEvaluationLatencyMs: 0,
        scoringLatencyMs: 0,
        explanationGenerationLatencyMs: 0,
        totalLatencyMs: Date.now() - pipelineStartTime,
        candidatesEvaluatedCount: 0,
        eligibleCount: 0,
        needsVerificationCount: 0,
        ineligibleCount: 0,
      },
    };
    return emptyResponse;
  }

  // Check cache (strictly incorporate deterministic normalized hash of all recommendation-affecting inputs)
  const cacheKey = buildDeterministicMatchingCacheKey(requirements);

  if (!options.skipCache) {
    const cached = getCachedMatchingResult(cacheKey);
    if (cached) {
      return cached;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STAGE 2: DESTINATION CANDIDATE RETRIEVAL
  // Requirement-aware candidate retrieval to eliminate rating bias.
  // ───────────────────────────────────────────────────────────────────────────
  const tRetrievalStart = Date.now();
  const candidatePool = await retrieveCandidateHotels(requirements, {
    baseLimit: config.retrievalLimits.standardLimit,
    expandedLimit: config.retrievalLimits.expandedMandatoryLimit,
  });
  const retrievalLatencyMs = Date.now() - tRetrievalStart;

  // ───────────────────────────────────────────────────────────────────────────
  // STAGE 3: CANDIDATE COMPLETENESS CHECK
  // ───────────────────────────────────────────────────────────────────────────
  const candidateHotels = candidatePool.candidates;

  // ───────────────────────────────────────────────────────────────────────────
  // STAGES 4, 5, 6, 7, 8: EVIDENCE, ELIGIBILITY, SCORING, DATA QUALITY
  // ───────────────────────────────────────────────────────────────────────────
  const tEligibilityStart = Date.now();
  const eligibleGroup: {
    hotel: HotelRecord;
    eligibility: ReturnType<typeof evaluateHotelEligibility>;
    evidence: ReturnType<typeof resolveHotelEvidence>;
    scoring: ReturnType<typeof scoreHotelPreferences>;
  }[] = [];

  const needsVerificationGroup: {
    hotel: HotelRecord;
    eligibility: ReturnType<typeof evaluateHotelEligibility>;
    evidence: ReturnType<typeof resolveHotelEvidence>;
    scoring: ReturnType<typeof scoreHotelPreferences>;
  }[] = [];

  let ineligibleCount = 0;

  for (const hotel of candidateHotels) {
    // 4. Evidence Resolution
    const evidence = resolveHotelEvidence(hotel);

    // 5 & 6. Hard Constraint Evaluation & Eligibility Classification
    const eligibility = evaluateHotelEligibility(hotel, requirements, evidence);

    // 7 & 8. Preference-based Scoring & Quality Assessment
    const scoring = scoreHotelPreferences(hotel, requirements, eligibility, evidence, config);

    if (eligibility.classification === 'ELIGIBLE') {
      eligibleGroup.push({ hotel, eligibility, evidence, scoring });
    } else if (eligibility.classification === 'NEEDS_VERIFICATION') {
      needsVerificationGroup.push({ hotel, eligibility, evidence, scoring });
    } else {
      ineligibleCount++;
    }
  }
  const eligibilityLatencyMs = Date.now() - tEligibilityStart;

  // ───────────────────────────────────────────────────────────────────────────
  // STAGE 9: RANKING AND DIVERSITY CONTROL
  // Deterministic tie-breaking on eligible and needs_verification groups separately.
  // ───────────────────────────────────────────────────────────────────────────
  const tScoringStart = Date.now();
  const rankedEligible = rankCandidates(eligibleGroup, {
    diversityEnabled: config.diversityEnabled,
    preferredCategory: requirements.accommodation?.preferredCategory,
  });

  const rankedNeedsVerification = rankCandidates(needsVerificationGroup, {
    diversityEnabled: false,
    preferredCategory: requirements.accommodation?.preferredCategory,
  });
  const scoringLatencyMs = Date.now() - tScoringStart;

  // ───────────────────────────────────────────────────────────────────────────
  // STAGE 10: EXPLANATION GENERATION
  // Evidence-backed structured explanations for top candidates.
  // ───────────────────────────────────────────────────────────────────────────
  const tExplanationStart = Date.now();
  const topEligible = rankedEligible.slice(0, config.maxRecommendedResults);
  const topNeedsVerification = rankedNeedsVerification.slice(0, config.maxNeedsVerificationResults);

  const eligibleCandidates: RecommendedHotelCandidate[] = topEligible.map((item, idx) => {
    const rankingPosition = idx + 1;
    const explanation = generateStructuredExplanation(
      item.hotel,
      item.eligibility,
      item.scoring,
      rankingPosition,
      item.evidence,
      requirements.personalizationContext
    );

    const budgetStatus = evaluateBudgetClassification(
      item.hotel,
      requirements.budget?.maxBudgetPerNight
    );

    return {
      id: item.hotel.id,
      name: item.hotel.name,
      destination: item.hotel.destination || item.hotel.location || '',
      location: item.hotel.location,
      address: item.hotel.address || undefined,
      category: item.hotel.category || 'Hotel',
      starRating: undefined,
      rating: Number(item.hotel.rating) || 0,
      reviewCount: Number(item.hotel.review_count) || 0,
      startingPrice: Number(item.hotel.starting_price) || 0,
      currency: requirements.budget?.currency || 'USD',
      budgetCatalogStatus: budgetStatus,
      eligibilityStatus: item.eligibility.classification,
      rankingPosition,
      matchScore: item.scoring.finalScore,
      roomSetup: item.hotel.room_setup,
      kitchenType: item.hotel.kitchen_type,
      laundryType: item.hotel.laundry_type,
      kidsClubAgeRange: item.hotel.kids_club_age_range,
      infantCareStatus: item.hotel.infant_care_status,
      connectingRoomsStatus: item.hotel.connecting_rooms_status,
      amenities: item.hotel.amenities || [],
      images: item.hotel.image_url ? [item.hotel.image_url] : [],
      scoreComponents: item.scoring.components,
      dataQuality: item.evidence.dataQuality,
      explanation,
      personalizationHighlights: explanation.personalizationHighlights,
      familySuitabilitySummary: explanation.familySuitabilitySummary,
      claimProvenance: item.evidence.claimProvenance,
    };
  });

  const needsVerificationCandidates: RecommendedHotelCandidate[] = topNeedsVerification.map((item, idx) => {
    const rankingPosition = idx + 1;
    const explanation = generateStructuredExplanation(
      item.hotel,
      item.eligibility,
      item.scoring,
      rankingPosition,
      item.evidence,
      requirements.personalizationContext
    );

    const budgetStatus = evaluateBudgetClassification(
      item.hotel,
      requirements.budget?.maxBudgetPerNight
    );

    return {
      id: item.hotel.id,
      name: item.hotel.name,
      destination: item.hotel.destination || item.hotel.location || '',
      location: item.hotel.location,
      address: item.hotel.address || undefined,
      category: item.hotel.category || 'Hotel',
      starRating: undefined,
      rating: Number(item.hotel.rating) || 0,
      reviewCount: Number(item.hotel.review_count) || 0,
      startingPrice: Number(item.hotel.starting_price) || 0,
      currency: requirements.budget?.currency || 'USD',
      budgetCatalogStatus: budgetStatus,
      eligibilityStatus: item.eligibility.classification,
      rankingPosition,
      matchScore: item.scoring.finalScore,
      roomSetup: item.hotel.room_setup,
      kitchenType: item.hotel.kitchen_type,
      laundryType: item.hotel.laundry_type,
      kidsClubAgeRange: item.hotel.kids_club_age_range,
      infantCareStatus: item.hotel.infant_care_status,
      connectingRoomsStatus: item.hotel.connecting_rooms_status,
      amenities: item.hotel.amenities || [],
      images: item.hotel.image_url ? [item.hotel.image_url] : [],
      scoreComponents: item.scoring.components,
      dataQuality: item.evidence.dataQuality,
      explanation,
      personalizationHighlights: explanation.personalizationHighlights,
      familySuitabilitySummary: explanation.familySuitabilitySummary,
      claimProvenance: item.evidence.claimProvenance,
    };
  });
  const explanationLatencyMs = Date.now() - tExplanationStart;

  // ───────────────────────────────────────────────────────────────────────────
  // STAGE 11: FINAL RESPONSE VALIDATION & OVERALL STATUS RESOLUTION
  // ───────────────────────────────────────────────────────────────────────────
  let overallStatus: MatchingOverallStatus = 'MATCHES_FOUND';
  let statusMessage = `Identified ${eligibleCandidates.length} eligible accommodations for your trip.`;

  if (eligibleCandidates.length === 0) {
    if (needsVerificationCandidates.length > 0) {
      overallStatus = 'POTENTIAL_MATCHES_REQUIRE_VERIFICATION';
      statusMessage = `No fully verified matches found, but ${needsVerificationCandidates.length} candidate properties require verification of mandatory criteria.`;
    } else {
      overallStatus = 'NO_ELIGIBLE_MATCHES';
      statusMessage = `No properties in our catalog currently satisfy all active mandatory requirements for ${rawDest}.`;
    }
  } else if (candidatePool.metadata.retrievalStatus === 'PARTIAL') {
    // If results found but catalog search was truncated
    statusMessage += ' (Candidate pool was truncated based on operational search limits).';
  }

  const totalLatencyMs = Date.now() - pipelineStartTime;

  const response: Phase8RecommendationResponse = {
    contractVersion: '1.0.0',
    matchingEngineVersion: MATCHING_ENGINE_VERSION,
    scoringModelVersion: SCORING_MODEL_VERSION,
    requestId: requirements.requestId,
    tripId: requirements.tripId,
    contextVersion: requirements.contextVersion,
    evaluationTimestamp: new Date().toISOString(),
    overallStatus,
    statusMessage,
    retrievalMetadata: candidatePool.metadata,
    results: {
      eligibleRecommendations: eligibleCandidates,
      needsVerification: needsVerificationCandidates,
      ineligibleCandidatesCount: ineligibleCount,
    },
    telemetry: {
      candidateRetrievalLatencyMs: retrievalLatencyMs,
      eligibilityEvaluationLatencyMs: eligibilityLatencyMs,
      scoringLatencyMs: scoringLatencyMs,
      explanationGenerationLatencyMs: explanationLatencyMs,
      totalLatencyMs,
      candidatesEvaluatedCount: candidateHotels.length,
      eligibleCount: eligibleGroup.length,
      needsVerificationCount: needsVerificationGroup.length,
      ineligibleCount,
    },
  };

  // Cache response if valid
  if (!options.skipCache) {
    setCachedMatchingResult(cacheKey, response);
  }

  return response;
}
