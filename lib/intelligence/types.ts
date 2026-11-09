/**
 * HappyTraveler — Phase 9: Product Intelligence & Improvement
 * Complete Type Definitions & Contracts
 */

import { MatchingOverallStatus } from '../matching/types';

// =============================================================================
// 1. PRODUCT ANALYTICS & EVENT INGESTION CONTRACTS
// =============================================================================

export type EventCategory =
  | 'ACQUISITION_ENTRY'
  | 'REQUIREMENT_COLLECTION'
  | 'RECOMMENDATION_JOURNEY'
  | 'FEEDBACK'
  | 'RELIABILITY';

export type EventName =
  // Acquisition and entry
  | 'APP_VISITED'
  | 'SIGNUP_COMPLETED'
  | 'LOGIN_COMPLETED'
  | 'TRAVEL_SEARCH_STARTED'
  // Requirement collection
  | 'REQUIREMENT_SUBMITTED'
  | 'REQUIREMENT_CORRECTED'
  | 'REQUIREMENT_REMOVED'
  | 'CLARIFICATION_REQUESTED'
  | 'CLARIFICATION_ANSWERED'
  // Recommendation journey
  | 'RECOMMENDATION_REQUESTED'
  | 'RECOMMENDATION_RESULTS_RETURNED'
  | 'RECOMMENDATION_RESULTS_EMPTY'
  | 'HOTEL_CARD_VIEWED'
  | 'HOTEL_DETAILS_OPENED'
  | 'HOTEL_SAVED'
  | 'HOTEL_REMOVED_FROM_SHORTLIST'
  | 'HOTEL_COMPARISON_STARTED'
  | 'HOTEL_COMPARISON_COMPLETED'
  // Feedback
  | 'FEEDBACK_SUBMITTED'
  | 'RECOMMENDATION_REPORTED'
  | 'HOTEL_INFORMATION_REPORTED'
  | 'SEARCH_EXPERIENCE_RATED'
  // Reliability
  | 'API_REQUEST_FAILED'
  | 'RECOMMENDATION_REQUEST_FAILED'
  | 'HOTEL_DETAIL_LOAD_FAILED'
  | 'SHORTLIST_OPERATION_FAILED';

export interface PrivacySafeEventProperties {
  destination?: string | null;
  searchScope?: string;
  resultsCount?: number;
  hotelId?: string;
  hotelName?: string;
  durationMs?: number;
  matchScore?: number;
  recommendationStatus?: MatchingOverallStatus | string;
  clarificationTopic?: string;
  correctedField?: string;
  feedbackCategory?: FeedbackCategory;
  ratingScore?: number;
  errorCode?: string;
  errorMessage?: string;
  experimentId?: string;
  variantId?: string;
  comparisonCount?: number;
  [key: string]: any;
}

export interface ProductEvent {
  eventId: string;
  eventName: EventName;
  eventCategory: EventCategory;
  eventVersion: '1.0.0';
  occurredAt: string;
  receivedAt?: string;
  anonymousSessionId?: string | null;
  userId?: string | null;
  tripId?: string | null;
  correlationId?: string;
  appVersion: string;
  platform: 'web' | 'mobile_web' | 'unknown';
  properties: PrivacySafeEventProperties;
}

export interface EventIngestionResult {
  accepted: boolean;
  eventId: string;
  deduplicated?: boolean;
  durable?: boolean;
  queued?: boolean;
  deadLettered?: boolean;
  attempts?: number;
  validationErrors?: string[];
}

export interface OccupancyEvidenceValidation {
  hasOccupancyEvidence: boolean;
  documentedCapacity: number | null;
  evidenceSource: 'EXPLICIT_MAX_OCCUPANCY' | 'EXPLICIT_ADULT_CHILD_CAPACITY' | 'DOCUMENTED_CAPACITY' | 'PARSED_EXPLICIT_KEYWORD' | 'NONE';
  isSynthetic: boolean;
  isConflicting: boolean;
  notes: string;
}

// =============================================================================
// 2. RECOMMENDATION QUALITY INTELLIGENCE CONTRACTS
// =============================================================================

export interface MandatoryCorrectnessEvaluation {
  mandatoryCount: number;
  mandatorySatisfiedCount: number;
  unresolvedMandatoryCount: number;
  falseEligibleDetected: boolean;
  eligibilityStatusAccurate: boolean;
  notes: string[];
}

export interface RequirementAlignmentEvaluation {
  destinationMatched: boolean;
  capacityMatched: boolean;
  budgetMatched: boolean | 'NOT_APPLICABLE' | 'UNKNOWN';
  kitchenMatched: boolean | 'NOT_APPLICABLE' | 'UNKNOWN';
  laundryMatched: boolean | 'NOT_APPLICABLE' | 'UNKNOWN';
  accessibilityMatched: boolean | 'NOT_APPLICABLE' | 'UNKNOWN';
  alignmentScore: number; // 0 - 100
}

export interface EvidenceQualityEvaluation {
  officialVerifiedCount: number;
  researcherVerifiedCount: number;
  preVerifiedCount: number;
  sampleDataCount: number;
  staleEvidenceDetected: boolean;
  conflictingEvidenceDetected: boolean;
  overallEvidenceConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNVERIFIED';
}

export interface RecommendationEvaluationRecord {
  evaluationId: string;
  requestId: string;
  tripId?: string | null;
  evaluatedAt: string;
  matchingEngineVersion: string;
  scoringModelVersion: string;
  contractVersion: string;
  candidateRetrievalStatus: 'COMPLETE' | 'PARTIAL' | 'FAILED';
  recommendationStatus: MatchingOverallStatus;
  mandatoryCorrectness: MandatoryCorrectnessEvaluation;
  requirementAlignment: RequirementAlignmentEvaluation;
  evidenceQuality: EvidenceQualityEvaluation;
  hardSafetyPass: boolean; // Must be true if mandatory correctness is preserved
  qualityScore: number; // 0 - 100
  feedbackLinkedId?: string | null;
}

// =============================================================================
// 3. USER FEEDBACK INTELLIGENCE CONTRACTS
// =============================================================================

export type FeedbackCategory =
  | 'INCORRECT_HOTEL_INFORMATION'
  | 'OUTDATED_HOTEL_INFORMATION'
  | 'MISSING_AMENITY'
  | 'INCORRECT_FAMILY_SUITABILITY'
  | 'OCCUPANCY_INFORMATION_ISSUE'
  | 'PRICE_INFORMATION_ISSUE'
  | 'DESTINATION_MISMATCH'
  | 'REQUIREMENT_MISUNDERSTOOD'
  | 'IRRELEVANT_RECOMMENDATION'
  | 'MISSING_HOTEL'
  | 'SEARCH_EXPERIENCE_ISSUE'
  | 'OTHER';

export type FeedbackLifecycleStatus =
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'NEEDS_MORE_INFORMATION'
  | 'VERIFIED'
  | 'REJECTED'
  | 'RESOLVED';

export interface UserFeedbackRecord {
  feedbackId: string;
  userId?: string | null;
  hotelId?: string | null;
  hotelName?: string | null;
  recommendationRequestId?: string | null;
  category: FeedbackCategory;
  comment: string;
  status: FeedbackLifecycleStatus;
  submittedAt: string;
  reviewedAt?: string | null;
  reviewerId?: string | null;
  resolutionNotes?: string | null;
  isVerifiedEvidence: false; // Invariant: user feedback is NOT automatically verified hotel fact
}

// =============================================================================
// 4. HOTEL DATA QUALITY INTELLIGENCE CONTRACTS
// =============================================================================

export interface HotelDataQualityCheckResult {
  hotelId: string;
  hotelName: string;
  destination: string;
  checkedAt: string;
  isSynthetic: boolean;
  missingFields: string[];
  conflictingAttributes: string[];
  staleAttributes: string[];
  unsupportedClaims: string[];
  hasAddress: boolean;
  hasCoordinates: boolean;
  hasOfficialUrl: boolean;
  hasOccupancyEvidence: boolean;
  hasPricing: boolean;
  dataCompletenessScore: number; // 0 - 100
  dataConfidenceScore: number; // 0 - 100
  needsAdminReview: boolean;
  reviewReason?: string;
}

// =============================================================================
// 5. PRODUCT INSIGHT ENGINE CONTRACTS
// =============================================================================

export type InsightType =
  | 'SEARCH_FRICTION'
  | 'HOTEL_DATA_GAP'
  | 'REQUIREMENT_COVERAGE'
  | 'PRODUCT_RELIABILITY'
  | 'DISCOVERY_COVERAGE';

export type InsightSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFORMATIONAL';
export type InsightConfidence = 'HIGH' | 'MEDIUM' | 'LOW';

export interface ProductInsight {
  insightId: string;
  insightType: InsightType;
  title: string;
  summary: string;
  supportingMetrics: Record<string, number | string>;
  observationPeriod: {
    startDate: string;
    endDate: string;
  };
  affectedProductArea: string;
  affectedDestination?: string | null;
  evidenceReferences: string[];
  confidence: InsightConfidence;
  severity: InsightSeverity;
  status: 'NEW' | 'TRIAGED' | 'ACTIONED' | 'DISMISSED';
  recommendedAction: string;
  createdAt: string;
  insightVersion: '1.0.0';
}

// =============================================================================
// 6. IMPROVEMENT MANAGEMENT CONTRACTS
// =============================================================================

export type ImprovementLifecycleStatus =
  | 'IDENTIFIED'
  | 'TRIAGED'
  | 'APPROVED'
  | 'IN_PROGRESS'
  | 'VALIDATING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'MONITORING';

export interface ImprovementProposal {
  improvementId: string;
  relatedInsightId?: string | null;
  problemStatement: string;
  supportingEvidence: string[];
  proposedChange: string;
  expectedOutcome: string;
  riskAssessment: 'LOW' | 'MEDIUM' | 'HIGH';
  requiresHumanApproval: boolean;
  isHumanApproved: boolean;
  approvedBy?: string | null;
  approvedAt?: string | null;
  priority: 'P0_CRITICAL' | 'P1_HIGH' | 'P2_MEDIUM' | 'P3_LOW';
  owner?: string | null;
  status: ImprovementLifecycleStatus;
  validationCriteria: string;
  actualOutcome?: string | null;
  createdAt: string;
  updatedAt: string;
}

// =============================================================================
// 7. CONTROLLED EXPERIMENTATION CONTRACTS
// =============================================================================

export interface ExperimentVariant {
  variantId: string;
  name: string;
  description: string;
  weight: number; // e.g. 50%
  config: Record<string, any>;
}

export interface ExperimentRecord {
  experimentId: string;
  name: string;
  hypothesis: string;
  targetArea: 'UI_REQUIREMENT' | 'CLARIFICATION_WORDING' | 'RESULTS_LAYOUT' | 'CARD_HIERARCHY' | 'COMPARISON_VIEW';
  variants: ExperimentVariant[];
  primaryMetric: string;
  guardrailMetrics: string[];
  startDate: string;
  endDate?: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'CONCLUDED' | 'ABORTED';
  sampleSize: number;
  minSampleSizeRequired: number;
  results?: {
    isStatisticallySignificant: boolean;
    isInconclusive: boolean;
    summary: string;
    variantMetrics: Record<string, Record<string, number>>;
  };
}
