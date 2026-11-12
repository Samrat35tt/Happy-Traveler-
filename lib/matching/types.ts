/**
 * lib/matching/types.ts
 *
 * HappyTraveler Phase 7: Hotel Matching & Recommendation Engine
 * Core Type Definitions and Contracts (§5, §6, §18)
 *
 * Architecture Principles:
 * - Deterministic, explainable matching pipeline
 * - Strict separation of mandatory constraint eligibility vs preference-based ranking
 * - Explicit 5-way requirement evaluation: PASS | FAIL | UNKNOWN | CONFLICT | NOT_APPLICABLE
 * - Explicit 4-way eligibility classification: ELIGIBLE | INELIGIBLE | NEEDS_VERIFICATION | INSUFFICIENT_INPUT
 * - Evidence-backed provenance and auditability
 * - Clean, versioned contract ready for Phase 8 consumption
 */

import {
  HotelRecord,
  ClaimProvenance,
  InputCategory,
  StructuredTravelRequirementOutput,
  RequirementPriority,
  RequirementCertainty,
} from '../engine/types';
import type { PersonalizationContextPayload } from '../intelligence/personalization-context-engine';
export type { PersonalizationContextPayload };

// =============================================================================
// 1. MATCHING ENGINE VERSIONING & IDENTIFIERS
// =============================================================================

export const MATCHING_ENGINE_VERSION = '1.0.0';
export const SCORING_MODEL_VERSION = '1.0.0';
export const REQUIREMENT_CONTRACT_VERSION = '1.0.0';

// =============================================================================
// 2. REQUIREMENT EVALUATION & ELIGIBILITY ENUMS
// =============================================================================

/**
 * 5-Way Deterministic Evaluation Result for an individual requirement
 */
export type RequirementStatus = 'PASS' | 'FAIL' | 'UNKNOWN' | 'CONFLICT' | 'NOT_APPLICABLE';

/**
 * 4-Way Eligibility Classification for a hotel
 */
export type EligibilityClassification =
  | 'ELIGIBLE'              // All applicable mandatory requirements evaluated to PASS
  | 'INELIGIBLE'            // At least one mandatory requirement definitively evaluated to FAIL
  | 'NEEDS_VERIFICATION'    // No mandatory requirement failed, but >= 1 mandatory is UNKNOWN or CONFLICT
  | 'INSUFFICIENT_INPUT';   // Input requirements are insufficient to perform meaningful evaluation

/**
 * Budget Evaluation Classification (§13)
 */
export type BudgetClassification =
  | 'WITHIN_BUDGET'
  | 'ABOVE_BUDGET'
  | 'PRICE_UNKNOWN'
  | 'NOT_COMPARABLE';

/**
 * Evidence Freshness Status (§8.3)
 */
export type EvidenceFreshness = 'FRESH' | 'STALE' | 'UNKNOWN';

// =============================================================================
// 3. NORMALIZED MATCHING INPUT CONTRACT (PHASE 6 ADAPTER)
// =============================================================================

export interface NormalizedRequirementItem<T = any> {
  requirementId: string;
  attributeKey: string;
  value: T;
  priority: RequirementPriority;
  certainty: RequirementCertainty;
  sourceReference?: string;
}

export interface MatchingInputRequirements {
  contractVersion: string;
  requestId: string;
  tripId?: string;
  contextVersion?: number;
  familyProfileId?: string;
  searchAuthorized: boolean;

  // Destination
  destination: {
    resolvedDestination: string | null;
    rawMention?: string | null;
    alternatives?: string[];
    isMultiple: boolean;
    certainty: RequirementCertainty;
  };

  // Travel Dates
  dates?: {
    checkInDate: string | null;
    checkOutDate: string | null;
    isFlexible: boolean;
  };

  // Family Composition & Occupancy
  occupancy: {
    adultsCount: number;
    childrenCount: number;
    infantsCount: number;
    totalGuests: number;
    kidsAges: number[];
    ageBands: {
      infants: number;   // 0-2
      toddlers: number;  // 3-4
      children: number;  // 5-12
      teens: number;     // 13-17
      adults: number;    // 18+
    };
    minCapacity: number;
    isMandatoryCapacity: boolean;
  };

  // Budget
  budget?: {
    maxBudgetPerNight: number | null;
    totalTripBudget: number | null;
    currency: string;
    isMandatory: boolean;
  };

  // Accommodation
  accommodation?: {
    preferredCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'Apartment' | 'All' | null;
    categoryPriority: RequirementPriority;
    numberOfBedrooms?: number | null;
    bedroomsPriority: RequirementPriority;
    connectingRooms?: {
      requested: boolean;
      guaranteedRequired: boolean;
      priority: RequirementPriority;
    };
  };

  // Kitchen
  kitchen?: {
    type: 'FULL_KITCHEN' | 'KITCHENETTE' | 'MICROWAVE_ONLY' | 'MINI_FRIDGE_ONLY' | 'REFRIGERATOR' | 'ANY_COOKING' | 'NONE' | 'UNKNOWN';
    priority: RequirementPriority;
  };

  // Laundry
  laundry?: {
    type: 'IN_SUITE_WASHER_DRYER' | 'IN_ROOM_LAUNDRY' | 'SHARED_GUEST_LAUNDRY' | 'LAUNDRY_SERVICE' | 'DRY_CLEANING' | 'ANY_LAUNDRY' | 'NONE' | 'UNKNOWN';
    priority: RequirementPriority;
  };

  // Family Facilities
  kidsFacilities?: {
    kidsClub: { requested: boolean; priority: RequirementPriority };
    teenActivities: { requested: boolean; priority: RequirementPriority };
    pool: { requested: boolean; kidsPoolRequired: boolean; priority: RequirementPriority };
  };

  // Infant Care
  infantCare?: {
    infantCareService: { requested: boolean; supervisedRequired: boolean; priority: RequirementPriority };
    babysitting: { requested: boolean; priority: RequirementPriority };
    cribOrCot: { requested: boolean; type: 'CRIB' | 'PACK_AND_PLAY' | 'ANY'; priority: RequirementPriority };
  };

  // Accessibility
  accessibility?: {
    wheelchairAccessible: boolean;
    stepFreeAccess: boolean;
    accessibleRoom: boolean;
    accessibleBathroom: boolean;
    elevatorRequired: boolean;
    priority: RequirementPriority;
  };

  // Dining & Allergies
  dining?: {
    dietaryRestrictions: string[];
    allergies: string[];
    childFriendlyDining: boolean;
    priority: RequirementPriority;
  };

  // Transportation
  transportation?: {
    airportTransfer: boolean;
    shuttleRequired: boolean;
    shuttleType?: string;
    childCarSeatRequired: boolean;
    priority: RequirementPriority;
  };

  // Key Amenities Preferences (Soft)
  preferredAmenities: string[];

  // Explicit Exclusions
  explicitExclusions: string[];

  // All individual granular requirements with provenance
  rawRequirementsRegistry: Record<string, NormalizedRequirementItem>;

  // Personalization & Traveler Understanding Context (§Phase 3 & Phase 4)
  personalizationContext?: PersonalizationContextPayload;
}

// =============================================================================
// 4. REQUIREMENT EVALUATION RESULTS
// =============================================================================

export interface SingleRequirementEvaluation {
  requirementId: string;
  hotelId: string;
  attributeKey: string;
  priority: RequirementPriority;
  status: RequirementStatus;
  actualHotelValue: any;
  expectedValue: any;
  evaluationRule: string;
  reason: string;
  evidenceReferences: string[];
  verificationStatus: string;
  evaluationTimestamp: string;
}

export interface HotelEligibilityEvaluation {
  hotelId: string;
  classification: EligibilityClassification;
  allMandatoryPassed: boolean;
  hasDefinitiveMandatoryFailure: boolean;
  hasUnresolvedMandatoryRequirements: boolean;
  evaluations: Record<string, SingleRequirementEvaluation>;
  mandatoryPassed: string[];
  mandatoryFailed: string[];
  mandatoryUnknown: string[];
  mandatoryConflict: string[];
  preferencesPassed: string[];
  preferencesFailed: string[];
  preferencesUnknown: string[];
  evaluationTimestamp: string;
}

// =============================================================================
// 5. PREFERENCE-BASED SCORING & RANKING
// =============================================================================

export interface ScoreComponentBreakdown {
  componentName: string;
  rawScore: number;         // 0 - 100
  normalizedScore: number;  // 0 - 100
  weight: number;           // Configured component weight
  weightedScore: number;    // normalizedScore * weight
  isAvailable: boolean;
  explanation: string;
}

export interface HotelScoringResult {
  hotelId: string;
  finalScore: number;       // 0 - 100 normalized composite
  scoringModelVersion: string;
  components: {
    destinationRelevance: ScoreComponentBreakdown;
    accommodationSuitability: ScoreComponentBreakdown;
    familyPreferenceAlignment: ScoreComponentBreakdown;
    budgetSuitability: ScoreComponentBreakdown;
    verifiedAmenityAlignment: ScoreComponentBreakdown;
    travelerExperience: ScoreComponentBreakdown;
    dataConfidence: ScoreComponentBreakdown;
  };
  bonusPoints: number;      // e.g. Category match preference (+5)
  penaltyPoints: number;
}

// =============================================================================
// 6. EXPLANATION & DATA QUALITY CONTRACT
// =============================================================================

export interface HotelDataQualityAssessment {
  evidenceCompleteness: number;  // 0.0 - 1.0 fraction of documented family attributes
  dataConfidence: number;        // 0.0 - 1.0 confidence score based on verification
  verificationCoverage: number;  // 0.0 - 1.0 percentage of verified vs unverified attributes
  conflictingEvidenceCount: number;
  unknownMandatoryCount: number;
  unknownPreferredCount: number;
  freshnessStatus: EvidenceFreshness;
  lastVerifiedAt?: string | null;
  officialSourceUrl?: string | null;
  isSynthetic: boolean;
}

export interface StructuredRecommendationExplanation {
  hotelId: string;
  hotelName: string;
  eligibilityClassification: EligibilityClassification;
  rankingPosition: number;
  overallScore: number;
  whyConsidered: string;
  matchedMandatoryRequirements: string[];
  matchedPreferences: string[];
  unmatchedPreferences: string[];
  unresolvedRequirements: string[];
  knownLimitations: string[];
  evidenceReferences: {
    attribute: string;
    sourceType: string;
    sourceUrl?: string | null;
    verificationStatus: string;
    lastVerifiedDate?: string | null;
  }[];
  rankingExplanation: string;
  naturalLanguageSummary: string;
  personalizationHighlights?: string[];
  familySuitabilitySummary?: string;
  evaluationTimestamp: string;
  scoringModelVersion: string;
}

// =============================================================================
// 7. PHASE 8 COMPATIBLE RECOMMENDATION CANDIDATE CONTRACT
// =============================================================================

export interface RecommendedHotelCandidate {
  // Identification
  id: string;
  name: string;
  destination: string;
  location?: string;
  address?: string | null;
  category: string;
  starRating?: number;
  rating: number;
  reviewCount: number;

  // Pricing & Budget
  startingPrice: number;
  currency: string;
  budgetCatalogStatus: BudgetClassification;

  // Matching & Eligibility
  eligibilityStatus: EligibilityClassification;
  rankingPosition: number;
  matchScore: number; // 0 - 100

  // Facility Highlights
  roomSetup?: string;
  kitchenType?: string;
  laundryType?: string;
  kidsClubAgeRange?: string;
  infantCareStatus?: string;
  connectingRoomsStatus?: string;
  amenities: string[];
  images?: string[];

  // Scores & Diagnostics
  scoreComponents: HotelScoringResult['components'];
  dataQuality: HotelDataQualityAssessment;
  explanation: StructuredRecommendationExplanation;
  personalizationHighlights?: string[];
  familySuitabilitySummary?: string;

  // Claim Provenance
  claimProvenance: Record<string, ClaimProvenance>;
}

// =============================================================================
// 8. PHASE 8 MASTER RECOMMENDATION RESPONSE CONTRACT
// =============================================================================

export type MatchingOverallStatus =
  | 'MATCHES_FOUND'
  | 'POTENTIAL_MATCHES_REQUIRE_VERIFICATION'
  | 'NO_ELIGIBLE_MATCHES'
  | 'INSUFFICIENT_REQUIREMENTS'
  | 'RETRIEVAL_INCOMPLETE'
  | 'MATCHING_FAILED';

export interface CandidateRetrievalMetadata {
  totalCatalogCandidates: number;
  candidatesRetrieved: number;
  candidatesDeduplicated: number;
  candidatesExcludedByFilter: number;
  retrievalStrategy: 'STRUCTURED_SQL' | 'EXPANDED_MANDATORY_SEARCH' | 'IN_MEMORY_FALLBACK' | 'GEOGRAPHIC_ALIAS';
  searchScope: string;
  isTruncated: boolean;
  retrievalStatus: 'COMPLETE' | 'PARTIAL' | 'INCOMPLETE';
  retrievalLatencyMs: number;
  retrievalErrors: string[];
}

export interface Phase8RecommendationResponse {
  contractVersion: '1.0.0';
  matchingEngineVersion: string;
  scoringModelVersion: string;
  requestId: string;
  tripId?: string;
  contextVersion?: number;
  evaluationTimestamp: string;
  overallStatus: MatchingOverallStatus;
  statusMessage: string;

  // Retrieval Transparency (§7.4)
  retrievalMetadata: CandidateRetrievalMetadata;

  // Result Groups (§18)
  results: {
    // Primary qualified recommendations
    eligibleRecommendations: RecommendedHotelCandidate[];
    // Potentially suitable hotels where mandatory claims require verification
    needsVerification: RecommendedHotelCandidate[];
    // Definitively ineligible candidates (optional/diagnostic)
    ineligibleCandidatesCount: number;
  };

  // Performance Telemetry
  telemetry: {
    candidateRetrievalLatencyMs: number;
    eligibilityEvaluationLatencyMs: number;
    scoringLatencyMs: number;
    explanationGenerationLatencyMs: number;
    totalLatencyMs: number;
    candidatesEvaluatedCount: number;
    eligibleCount: number;
    needsVerificationCount: number;
    ineligibleCount: number;
  };
}

// =============================================================================
// 9. CONFIGURATION CONTRACT
// =============================================================================

export interface MatchingEngineConfig {
  scoringWeights: {
    destinationRelevance: number;
    accommodationSuitability: number;
    familyPreferenceAlignment: number;
    budgetSuitability: number;
    verifiedAmenityAlignment: number;
    travelerExperience: number;
    dataConfidence: number;
  };
  bonusPoints: {
    categoryMatch: number;
  };
  retrievalLimits: {
    standardLimit: number;
    expandedMandatoryLimit: number;
  };
  diversityEnabled: boolean;
  maxRecommendedResults: number;
  maxNeedsVerificationResults: number;
}
