import type { CanonicalConversationState } from './canonical-state/types';

export interface FamilyMember {
  id?: string;
  name?: string;
  relationship: 'partner' | 'child' | 'infant' | 'other' | 'self' | string;
  age: number;
  category?: 'adult' | 'child' | 'infant' | 'senior';
  accommodationRequirements?: string[];
  accessibilityRequirements?: string[];
}

export interface ChatHistoryMessage {
  sender: 'user' | 'assistant';
  text: string;
}

export interface UserFamilyContext {
  familyMembers?: FamilyMember[];
  homeLocation?: string;
  travelStyle?: string;
  conversationHistory?: ChatHistoryMessage[];
  destination?: string;
  personalizationContext?: any;
  userId?: string;
  canonicalState?: CanonicalConversationState;
  sessionId?: string;
  userPreferences?: any;
  savedHotels?: any[];
  upcomingTrips?: any[];
}

export type RequirementStatus = 'PASS' | 'FAIL' | 'UNKNOWN' | 'CONFLICT';

export type KitchenClassification =
  | 'Full kitchen'
  | 'Kitchenette'
  | 'Mini-fridge only'
  | 'Microwave only'
  | 'No kitchen'
  | 'Unknown'
  | 'Full Kitchen'
  | 'Mini-fridge Only'
  | 'Microwave Only'
  | 'No Kitchen';

export type LaundryClassification =
  | 'In-suite washer and dryer'
  | 'Shared guest laundry'
  | 'Laundry service'
  | 'Not available'
  | 'Unknown'
  | 'In-Suite Washer and Dryer'
  | 'Shared Guest Laundry'
  | 'Laundry Service'
  | 'No Laundry Facilities'
  | 'Shared Self-Service Laundry'
  | 'No Laundry';

export type InfantFacilityType =
  | 'Crib'
  | 'Pack-and-play'
  | 'Babysitting'
  | 'Supervised infant care'
  | 'Bottle warming'
  | 'Baby food preparation'
  | 'Unknown';

export type AccessibilityFeatureType =
  | 'Elevator access'
  | 'Step-free public areas'
  | 'Accessible room availability'
  | 'Accessible bathroom features'
  | 'Wheelchair-accessible routes'
  | 'Unknown';

export interface AttributeEvaluationResult<T = string> {
  value: T;
  status: RequirementStatus;
  isRequestOnly: boolean;
  isUnverified: boolean;
  notes: string;
  source?: string;
  lastVerifiedAt?: string;
}

export interface RoomCapacityEvaluation {
  status: RequirementStatus;
  documentedCapacity: number | null;
  maxOccupancy?: number | null;
  roomType?: string;
  notes: string;
  source?: string;
  lastVerifiedAt?: string;
}

export interface HotelEvaluationDetail {
  capacityStatus: RequirementStatus;
  documentedCapacity: number | null;
  capacityNotes: string;
  roomCapacityEvaluation?: RoomCapacityEvaluation;
  kitchenStatus: RequirementStatus;
  classifiedKitchen: KitchenClassification;
  kitchenNotes: string;
  kitchenEvaluation?: AttributeEvaluationResult<KitchenClassification>;
  laundryStatus: RequirementStatus;
  classifiedLaundry: LaundryClassification;
  laundryNotes: string;
  laundryEvaluation?: AttributeEvaluationResult<LaundryClassification>;
  cribStatus?: RequirementStatus;
  cribNotes?: string;
  packAndPlayStatus?: RequirementStatus;
  packAndPlayNotes?: string;
  infantCareStatus?: RequirementStatus;
  infantCareNotes?: string;
  babysittingStatus?: RequirementStatus;
  babysittingNotes?: string;
  bottleWarmingStatus?: RequirementStatus;
  bottleWarmingNotes?: string;
  babyFoodPrepStatus?: RequirementStatus;
  babyFoodPrepNotes?: string;
  elevatorStatus?: RequirementStatus;
  elevatorNotes?: string;
  stepFreeStatus?: RequirementStatus;
  stepFreeNotes?: string;
  accessibleRoomStatus?: RequirementStatus;
  accessibleRoomNotes?: string;
  accessibleBathroomStatus?: RequirementStatus;
  accessibleBathroomNotes?: string;
  wheelchairRoutesStatus?: RequirementStatus;
  wheelchairRoutesNotes?: string;
  confirmedRoomLevelAccessibilityStatus?: RequirementStatus;
  confirmedRoomLevelAccessibilityNotes?: string;
  connectingRoomsStatus?: RequirementStatus;
  connectingRoomsNotes?: string;
  airportCarSeatStatus?: RequirementStatus;
  airportCarSeatNotes?: string;
  dietaryAllergyStatus?: RequirementStatus;
  dietaryAllergyNotes?: string;
  kidsClubStatus?: RequirementStatus;
  kidsClubNotes?: string;
  poolStatus?: RequirementStatus;
  poolNotes?: string;
  activitiesStatus?: RequirementStatus;
  activitiesNotes?: string;
  activitySupervisionUnknown?: boolean;
  budgetStatus?: RequirementStatus;
  budgetNotes?: string;
  priceClassification?: HotelPriceType;
  overallEligibilityStatus?: 'PASS' | 'FAIL' | 'NEEDS_VERIFICATION';
  shuttleStatus?: RequirementStatus;
  shuttleNotes?: string;
  infantFacilities?: Record<string, AttributeEvaluationResult<string>>;
  accessibilityFeatures?: Record<string, AttributeEvaluationResult<string>>;
  attributeSourceAndVerification?: {
    source?: string;
    lastVerifiedAt?: string;
    fields?: Record<string, { source?: string; lastVerifiedAt?: string }>;
  };
  overallQualified: boolean;
  requirementsMet: string[];
  requirementsNotMet: string[];
  requirementsUnknown: string[];
  requirementsConflict?: string[];
  evidenceVerification: string;
  isSynthetic: boolean;
}

export interface ParsedTripIntent {
  destination: string | null;
  dates?: string | null;
  checkInDate?: string | null;
  checkOutDate?: string | null;
  maxBudgetPerNight: number | null;
  budgetAmount?: number | null;
  budgetCurrency?: string | null;
  budgetScope?: 'TOTAL_STAY' | 'PER_NIGHT' | 'UNSPECIFIED' | null;
  totalStayBudget?: number | null;
  stayDurationNights?: number | null;
  stayDurationDays?: number | null;
  averageNightlyBudget?: number | null;
  minRating: number | null;
  kidsAges: number[];
  adultsCount?: number | null;
  childrenCount?: number | null;
  infantsCount?: number | null;
  totalGuests?: number | null;
  minRoomCapacity?: number | null;
  hasMandatoryCapacity?: boolean;
  requiresInfantCare: boolean;
  requiresBabysitting?: boolean;
  requiresInfantCareOrBabysitting?: boolean;
  requiresCrib?: boolean;
  requiresPackAndPlay?: boolean;
  requiresSupervisedInfantCare?: boolean;
  requiresBottleWarming?: boolean;
  requiresBabyFoodPrep?: boolean;
  requiresConnectingRooms: boolean;
  requiresGuaranteedConnectingRooms?: boolean;
  bedroomCount?: number | null;
  requiresBreakfast?: boolean;
  requiresFreeParking?: boolean;
  requiresCarSeat?: boolean;
  requiresAllergyDining?: boolean;
  hasMandatoryBudget?: boolean;
  requiresKitchen?: boolean;
  requiresKitchenetteOrFull?: boolean;
  requiresFullKitchenOnly?: boolean;
  requiresFullKitchen?: boolean;
  requiresKitchenette?: boolean;
  requiresMiniFridgeOnly?: boolean;
  requiresMicrowaveOnly?: boolean;
  requiresLaundry?: boolean;
  requiresInSuiteLaundry?: boolean;
  requiresInSuiteWasherDryer?: boolean;
  requiresSharedGuestLaundry?: boolean;
  requiresLaundryService?: boolean;
  hasTeens?: boolean;
  requiresKidsClub?: boolean;
  requiresPool?: boolean;
  requiresActivities?: boolean;
  requiresChildrenActivities?: boolean;
  requiresFamilyActivities?: boolean;
  requiresShuttle?: boolean;
  requiresElevator?: boolean;
  requiresElevatorAccess?: boolean;
  requiresStepFreeAccess?: boolean;
  requiresStepFreeAreas?: boolean;
  requiresAccessibleRoom?: boolean;
  requiresAccessibleBathroom?: boolean;
  requiresWheelchairRoutes?: boolean;
  mandatoryRequirements?: string[];
  preferenceRequirements?: string[];
  isClarificationNeeded?: boolean;
  clarificationPrompt?: string;
  preferredCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'Apartment' | 'All' | null;
  keyAmenities: string[];
  summaryOfIntent: string;
  phase6?: StructuredTravelRequirementOutput;
}

export type HotelPriceType =
  | 'STATIC_SEED'
  | 'SOURCED_INDICATIVE'
  | 'VERIFIED_APPLICABLE'
  | 'LIVE_BOOKABLE';

export interface HotelRecord {
  id: string;
  name: string;
  destination: string;
  location: string;
  category: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  status?: 'Active' | 'Inactive' | 'Archived' | string;
  rating?: number | null;
  review_count?: number | null;
  starting_price?: number | null;
  price_type?: HotelPriceType;
  priceType?: HotelPriceType;
  verified_rate?: number | null;
  is_verified_rate?: boolean;
  isVerifiedRate?: boolean;
  indicative_price?: number | null;
  is_indicative?: boolean;
  isIndicative?: boolean;
  is_live_bookable?: boolean;
  isLiveBookable?: boolean;
  currency?: string;
  kids_club_age_range?: string;
  infant_care_status?: string;
  connecting_rooms_status?: string;
  image_url?: string;
  amenities?: string[];
  best_for?: string;
  room_setup?: string;
  kitchen_type?: string;
  laundry_type?: string;
  teen_activities?: string;
  baby_gear?: string;
  pool_features?: string;
  accessibility?: string;
  shuttle_transportation?: string;
  airport_transportation?: string;
  dining_allergy_info?: string;
  must_confirm_checklist?: string[];
  official_source_url?: string;
  additional_source_url?: string;
  last_verified_at?: string;
  price_is_dynamic?: boolean;
  queries_count?: number;
  saves_count?: number;
  proximity?: string;
  distance?: string;
  source?: string;
  verification_status?: string;
  pool_details?: string;
  images?: string[];
  star_rating?: number;
  verified_attributes?: Record<string, HotelAttributeVerificationSummary>;
  published_review_summary?: {
    publishedCount: number;
    averageRating: number | null;
    verifiedObservations: Array<{ attributeKey: string; answer: string; comment?: string | null }>;
    reportedIssues: string[];
  };
}

export interface HotelAttributeVerificationSummary {
  attributeKey: string;
  status: 'VERIFIED' | 'CONFLICT' | 'EXPIRED' | 'REJECTED' | 'UNVERIFIED' | 'IN_RESEARCH' | 'PENDING_REVIEW';
  decisionRationale?: string | null;
  lastVerifiedAt?: string | null;
  verifiedBy?: string | null;
  verificationMethod?: string | null;
}

/**
 * Validated, structured travel search criteria passed to the SQL retrieval layer.
 */
export interface HotelSearchCriteria {
  destination: string;
  maxBudgetPerNight?: number | null;
  hasMandatoryBudget?: boolean;
  preferredCategory?: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'Apartment' | 'All' | null;
  keyAmenities?: string[];
  requiresAccessibleRoom?: boolean;
  requiresKitchen?: boolean;
  requiresInSuiteLaundry?: boolean;
  requiresConnectingRooms?: boolean;
  minRoomCapacity?: number | null;
  requiresInfantCare?: boolean;
  mandatoryRequirements?: string[];
  limit?: number;
  offset?: number;
}

/**
 * Tripartite claim-level verification provenance.
 */
export type ClaimVerificationStatus = 'VERIFIED' | 'UNVERIFIED' | 'MISSING' | 'INFERRED';

export interface ClaimProvenance {
  status: ClaimVerificationStatus;
  sourceUrl?: string | null;
  lastVerifiedAt?: string | null;
  notes?: string;
}

/**
 * Decoupled Tripartite Score Breakdown:
 * Separates explicit constraint match score from catalog completeness and provenance confidence.
 */
export interface HotelScoreBreakdown {
  matchScore: number;         // 0 - 100: how well property satisfies explicit user family constraints
  dataCompleteness: number;   // 0.0 - 1.0: fraction of required family criteria with known data
  dataConfidence: number;     // 0.0 - 1.0: reliability/provenance of the evaluated data
  evaluatedCriteriaCount: number;
  knownCriteriaCount: number;
}

/**
 * Candidate hotel record enriched with explicit pricing classifications and source provenance.
 * Notice: Zero mandatory qualification or match scores are computed here.
 */
export interface RetrievedHotel extends HotelRecord {
  priceClassification: {
    amount: number | null;
    isKnown: boolean;
    isExceedingBudget: boolean | null; // null if no budget specified or price is unknown
  };
  provenance: {
    officialSourceUrl: string | null;
    additionalSourceUrl: string | null;
    lastVerifiedAt: string | null;
  };
  scoreBreakdown?: HotelScoreBreakdown;
}

/**
 * Execution metadata describing SQL queries, applied filters, and timings.
 */
export interface RetrievalMetadata {
  queryTimestamp: string;
  destinationApplied: string;
  totalCandidatesRetrieved: number;
  sqlFiltersApplied: {
    destination: string;
    status: string;
    category?: string;
    budgetFilterApplied?: string;
    canonicalAmenitiesFiltered?: string[];
  };
  executionTimeMs: number;
}

/**
 * Staged retrieval completeness states.
 */
export type RetrievalCompletenessStatus = 'COMPLETE' | 'PARTIAL' | 'INCOMPLETE' | 'FAILED';

/**
 * Pure candidate retrieval result returned to the decision engine.
 * Completely decoupled from mandatory eligibility evaluation.
 */
export interface HotelRetrievalResult {
  metadata: RetrievalMetadata;
  candidates: RetrievedHotel[];
  missingInformationNotes: string[];
  retrievalStatus: RetrievalCompletenessStatus;
  retrievalReason?: string;
  totalCatalogMatches?: number;
}

/**
 * Optional preference ranking breakdown for eligible hotels.
 * Computed in decision-engine.ts AFTER rag-engine.ts evaluates mandatory eligibility.
 */
export interface PreferenceRanking {
  hotelId: string;
  preferenceScore: number;
  matchedPreferences: string[];
  unmatchedPreferences: string[];
  unverifiedPreferences: string[];
}

export interface RecommendedHotel extends HotelRecord {
  matchScore: number;
  dataCompleteness: number;
  dataConfidence: number;
  scoreBreakdown: HotelScoreBreakdown;
  matchReasons: string[];
  isSynthetic?: boolean;
  evaluationDetail?: HotelEvaluationDetail;
  claimProvenance?: Record<string, ClaimProvenance>;
}

export type InputCategory =
  // Travel-related
  | 'HOTEL_SEARCH'
  | 'DESTINATION_DISCOVERY'
  | 'HOTEL_INFORMATION'
  | 'TRAVEL_INFORMATION'
  | 'FAMILY_TRAVEL_REQUIREMENT'
  | 'FOLLOW_UP'
  | 'CONTEXT_CORRECTION'
  | 'CLARIFICATION_RESPONSE'
  | 'RESULT_COMPARISON'
  | 'REQUIREMENT_RECALL'
  // Conversational
  | 'GREETING'
  | 'THANK_YOU'
  | 'GENERAL_QUESTION'
  | 'CASUAL_CONVERSATION'
  | 'FEEDBACK'
  // Unrelated or inappropriate
  | 'OFF_TOPIC'
  | 'SEXUAL_OR_INAPPROPRIATE'
  | 'PERSONAL_INFORMATION_REQUEST'
  | 'ABUSIVE_OR_HOSTILE'
  | 'EMPTY_OR_MEANINGLESS'
  | 'UNSAFE_REQUEST'
  | 'UNCLEAR_INTENT';

export type DecisionAction =
  | 'ANSWER'
  | 'GREET'
  | 'SEARCH'
  | 'CLARIFY'
  | 'CONTINUE'
  | 'UPDATE_CONTEXT'
  | 'REDIRECT'
  | 'REFUSE'
  | 'NO_ACTION'
  | 'COMPARE';

export interface InputClassificationResult {
  category: InputCategory;
  decision: DecisionAction;
  confidence: number;
  reasoning: string;
  isSearchAuthorized: boolean;
  requiresClarification?: boolean;
  clarificationPrompt?: string;
  isDestinationCleared?: boolean;
  updatedDestination?: string | null;
  targetHotelName?: string | null;
  comparisonHotelNames?: string[];
  isComparison?: boolean;
}

export type UnifiedResponseType =
  | 'GENERAL_MESSAGE'
  | 'CLARIFICATION'
  | 'HOTEL_SEARCH_RESULTS'
  | 'HOTEL_COMPARISON'
  | 'HOTEL_INFORMATION'
  | 'HOTEL_POLICY_INFORMATION'
  | 'NO_MATCH'
  | 'NEEDS_VERIFICATION'
  | 'REQUIREMENT_SUMMARY'
  | 'ERROR';

export interface ComparisonMatrixRow {
  attribute: string;
  label: string;
  values: Record<string, any>;
}

export interface HotelComparisonData {
  comparedHotels: RecommendedHotel[];
  matrix: ComparisonMatrixRow[];
  summary: string;
}

export interface PropertyBlockerDetail {
  hotelId: string;
  hotelName: string;
  failed: string[];
  unknown: string[];
  passed: string[];
}

export interface NoMatchDetails {
  searchedDestination: string;
  unmetRequirements: string[];
  relaxableConstraints: string[];
  candidateCount: number;
  propertyBlockers?: PropertyBlockerDetail[];
}

export interface EngineDecisionResult {
  responseType?: UnifiedResponseType;
  conversationId?: string;
  tripId?: string;
  searchId?: string;
  requirementSetVersion?: number;
  reply: string;
  recommendedHotels: RecommendedHotel[];
  potentialMatches?: RecommendedHotel[];
  followUpSuggestions: string[];
  parsedIntent: ParsedTripIntent;
  classification?: InputCategory;
  decision?: DecisionAction;
  comparison?: HotelComparisonData;
  noMatchDetails?: NoMatchDetails;
  eligibilityStatus?: 'MATCHES_FOUND' | 'POTENTIAL_MATCHES_ONLY' | 'NO_ELIGIBLE_MATCHES' | 'INSUFFICIENT_REQUIREMENTS' | 'UNKNOWN' | 'NEEDS_VERIFICATION' | 'INSUFFICIENT_INPUT';
  phase6Output?: StructuredTravelRequirementOutput;
  phase7Response?: any;
  canonicalState?: CanonicalConversationState;
  decisionRecord?: import('./canonical-state/decision-record').InternalDecisionRecord;
}

// =============================================================================
// PHASE 6: AI TRAVEL REQUIREMENT UNDERSTANDING ENGINE CONTRACTS
// =============================================================================

/**
 * Section 5: Fine-Grained Intent Classification Taxonomy
 */
export type Phase6Intent =
  | 'NEW_TRAVEL_SEARCH'
  | 'FOLLOW_UP_SEARCH'
  | 'FOLLOW_UP_TRAVEL_REQUEST'
  | 'DESTINATION_CHANGE'
  | 'DATE_CHANGE'
  | 'FAMILY_COMPOSITION_CHANGE'
  | 'REQUIREMENT_CHANGE'
  | 'BUDGET_CHANGE'
  | 'HOTEL_INFORMATION_QUERY'
  | 'HOTEL_POLICY_QUERY'
  | 'HOTEL_POLICY_QUESTION'
  | 'TRAVELER_EXPERIENCE_QUERY'
  | 'RESULT_COMPARISON'
  | 'RESULT_EXPLANATION'
  | 'GENERAL_TRAVEL_QUESTION'
  | 'GENERAL_CONVERSATION'
  | 'CLARIFICATION_RESPONSE'
  | 'CORRECTION'
  | 'RETRACTION'
  | 'SEARCH_RESULTS_REQUEST'
  | 'UNSUPPORTED_REQUEST'
  | 'UNCLEAR_INTENT';

/**
 * Section 7: Requirement Priority Classification
 */
export type RequirementPriority = 'MANDATORY' | 'PREFERRED' | 'OPTIONAL' | 'NOT_SPECIFIED';

/**
 * Section 8: Requirement Value and Certainty Model
 */
export type RequirementCertainty = 'CONFIRMED' | 'INFERRED' | 'UNKNOWN' | 'CONFLICT' | 'SUPERSEDED';

/**
 * Section 13: Missing Information Categorization
 */
export type MissingInformationCategory =
  | 'REQUIRED_FOR_NEXT_ACTION'
  | 'USEFUL_BUT_OPTIONAL'
  | 'UNKNOWN_BUT_SEARCHABLE'
  | 'CONTRADICTORY'
  | 'NOT_APPLICABLE';

/**
 * Section 10: Downstream Orchestration Action
 */
export type OrchestrationNextAction =
  | 'DIRECT_RESPONSE'
  | 'ANSWER'
  | 'GREET'
  | 'EXTRACT_REQUIREMENTS'
  | 'UPDATE_CONTEXT'
  | 'REQUEST_CLARIFICATION'
  | 'CLARIFY'
  | 'SEARCH_HOTELS'
  | 'RETRIEVE_HOTEL_EVIDENCE'
  | 'COMPARE_RESULTS'
  | 'EXPLAIN_RESULTS'
  | 'HANDLE_CORRECTION'
  | 'SAFE_REFUSAL';

/**
 * Granular requirement item with full provenance and certainty
 */
export interface RequirementMetadataItem {
  requirementId: string;
  attributeKey: string;
  value: any;
  dataType: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'range' | 'date';
  priority: RequirementPriority;
  certainty: RequirementCertainty;
  sourceMessageReference?: string;
  sourceContext?: string;
  extractionTimestamp: string;
  lastUpdatedTimestamp: string;
  supersededBy?: string;
  correctionHistory?: {
    previousValue: any;
    changedAt: string;
    reason: string;
  }[];
}

/**
 * Extracted Travel Dates
 */
export interface TravelDatesRequirement {
  checkInDate: string | null;           // ISO format YYYY-MM-DD
  checkOutDate: string | null;          // ISO format YYYY-MM-DD
  isFlexible: boolean;
  approximatePeriod?: string | null;     // e.g. "summer", "next month", "spring break"
  isWeekendTravel?: boolean;
  isHolidayTravel?: boolean;
  certainty: RequirementCertainty;
}

/**
 * Extracted Family Composition & Age Bands
 */
export interface FamilyCompositionRequirement {
  adultsCount: number | null;
  childrenCount: number | null;
  infantsCount: number | null;
  totalGuests: number | null;
  kidsAges: number[];
  ageBands: {
    infants: number;      // 0-2
    toddlers: number;     // 3-4
    children: number;     // 5-12
    teens: number;        // 13-17
    adults: number;       // 18+
  };
  familyStructureNotes?: string;
  certainty: RequirementCertainty;
}

/**
 * Extracted Budget
 */
export interface BudgetRequirement {
  minBudget: number | null;
  maxBudget: number | null;
  approximateNightly: number | null;
  totalTripBudget: number | null;
  budgetType: 'NIGHTLY' | 'TOTAL_STAY' | 'TOTAL_TRIP' | 'UNKNOWN';
  currency: string;                      // ISO code e.g. "USD", "BDT", "EUR"
  isFlexible: boolean;
  isExact: boolean;
  certainty: RequirementCertainty;
}

/**
 * Extracted Accommodation Requirements
 */
export interface AccommodationRequirement {
  hotelCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'Apartment' | 'All' | null;
  numberOfRooms: number | null;
  numberOfBedrooms: number | null;
  bedConfiguration?: string | null;
  minCapacity: number | null;
  connectingRooms: {
    requested: boolean;
    guaranteedRequired: boolean;
    priority: RequirementPriority;
    certainty: RequirementCertainty;
  };
  suitePreference?: boolean;
  separateSleepingAreas?: boolean;
}

/**
 * Extracted Kitchen Requirements
 */
export interface KitchenRequirement {
  type: 'FULL_KITCHEN' | 'KITCHENETTE' | 'MICROWAVE_ONLY' | 'MINI_FRIDGE_ONLY' | 'REFRIGERATOR' | 'ANY_COOKING' | 'NONE' | 'UNKNOWN';
  priority: RequirementPriority;
  certainty: RequirementCertainty;
  requested?: boolean;
  rawMention?: string;
}

/**
 * Extracted Laundry Requirements
 */
export interface LaundryRequirement {
  type: 'IN_SUITE_WASHER_DRYER' | 'IN_ROOM_LAUNDRY' | 'SHARED_GUEST_LAUNDRY' | 'LAUNDRY_SERVICE' | 'DRY_CLEANING' | 'ANY_LAUNDRY' | 'NONE' | 'UNKNOWN';
  priority: RequirementPriority;
  certainty: RequirementCertainty;
  requested?: boolean;
  rawMention?: string;
}

/**
 * Extracted Kids Facilities Requirements
 */
export interface KidsFacilitiesRequirement {
  kidsClub: {
    requested: boolean;
    priority: RequirementPriority;
    certainty: RequirementCertainty;
  };
  teenActivities: {
    requested: boolean;
    priority: RequirementPriority;
    certainty: RequirementCertainty;
  };
  pool: {
    requested: boolean;
    kidsPoolRequired: boolean;
    priority: RequirementPriority;
    certainty: RequirementCertainty;
  };
  playground?: boolean;
  supervisedActivities?: boolean;
}

/**
 * Extracted Infant & Childcare Requirements
 */
export interface InfantCareRequirement {
  infantCare: {
    requested: boolean;
    supervisedRequired: boolean;
    priority: RequirementPriority;
    certainty: RequirementCertainty;
  };
  babysitting: {
    requested: boolean;
    priority: RequirementPriority;
    certainty: RequirementCertainty;
  };
  cribOrCot: {
    requested: boolean;
    type: 'CRIB' | 'PACK_AND_PLAY' | 'ANY' | 'NONE';
    priority: RequirementPriority;
    certainty: RequirementCertainty;
  };
  highChair?: boolean;
  bottleWarming?: boolean;
  babyFoodPrep?: boolean;
}

/**
 * Extracted Accessibility Requirements
 */
export interface AccessibilityRequirement {
  wheelchairAccessible: boolean;
  stepFreeAccess: boolean;
  accessibleRoom: boolean;
  accessibleBathroom: boolean;           // roll-in shower, grab bars
  elevatorRequired: boolean;
  priority: RequirementPriority;
  certainty: RequirementCertainty;
  notes?: string;
}

/**
 * Extracted Dining & Allergy Requirements
 */
export interface DiningAllergyRequirement {
  dietaryRestrictions: string[];         // e.g. "halal", "kosher", "vegetarian", "vegan", "gluten-free"
  allergies: string[];                   // e.g. "peanuts", "dairy", "seafood"
  childFriendlyDining: boolean;
  priority: RequirementPriority;
  certainty: RequirementCertainty;
}

/**
 * Extracted Transportation Requirements
 */
export interface TransportationRequirement {
  airportTransfer: boolean;
  shuttleRequired: boolean;
  shuttleType?: 'THEME_PARK' | 'AIRPORT' | 'LOCAL_ATTRACTION' | 'ANY';
  carRentalNeeded: boolean;
  childCarSeatRequired: boolean;
  publicTransitAccess: boolean;
  priority: RequirementPriority;
  certainty: RequirementCertainty;
}

/**
 * Missing Information Evaluation Item
 */
export interface MissingInfoItem {
  field: string;
  category: MissingInformationCategory;
  reason: string;
  impactOnSearch: 'BLOCKS_SEARCH' | 'DEGRADES_QUALITY' | 'NO_IMPACT';
  suggestedPrompt?: string;
}

/**
 * Search Authorization Outcome
 */
export interface SearchAuthorizationOutcome {
  isSearchAuthorized: boolean;
  searchBlockReason?: string;
  requiredDataAvailable: boolean;
  retrievalScope: 'DESTINATION_DISCOVERY' | 'TARGETED_HOTEL_SEARCH' | 'EVIDENCE_RETRIEVAL' | 'NONE';
  clarificationRequired: boolean;
  clarificationPrompt?: string;
}

/**
 * Section 9: Complete Master Structured Travel Requirement Output Contract
 */
export interface StructuredTravelRequirementOutput {
  contractVersion: '1.0.0';
  timestamp: string;
  familyComposition?: FamilyCompositionRequirement;

  // A. Message Classification
  classification: {
    messageType: InputCategory;
    intent: Phase6Intent;
    confidence: number;
    reasoning: string;
    detectedLanguage: 'en' | 'bn' | 'hi' | 'mixed' | 'unknown';
  };

  // B. Conversation Action
  conversationAction: {
    nextAction: OrchestrationNextAction;
    contextChange: 'NEW' | 'UPDATE' | 'CORRECTION' | 'RETRACTION' | 'NONE';
    correctionDetails?: {
      field: string;
      oldValue: any;
      newValue: any;
      reason: string;
    }[];
    affectedEntities: string[];
    invalidatedRetrievalScopes: ('DESTINATION' | 'FAMILY_ELIGIBILITY' | 'BUDGET' | 'ALL' | 'NONE')[];
  };

  // C. Travel Intent (Core Extracted Entities)
  travelIntent: {
    destination: {
      resolvedDestination: string | null;
      city?: string | null;
      stateOrRegion?: string | null;
      country?: string | null;
      areaOrNeighborhood?: string | null;
      rawMention?: string | null;
      alternatives?: string[];
      isMultiple: boolean;
      certainty: RequirementCertainty;
    };
    dates: TravelDatesRequirement;
    familyComposition: FamilyCompositionRequirement;
    budget: BudgetRequirement;
    accommodation: AccommodationRequirement;
    kitchen: KitchenRequirement;
    laundry: LaundryRequirement;
    kidsFacilities: KidsFacilitiesRequirement;
    infantCare: InfantCareRequirement;
    accessibility: AccessibilityRequirement;
    dining: DiningAllergyRequirement;
    transportation: TransportationRequirement;
    additionalConstraints: string[];
  };

  // D. Requirement Metadata Registry (id -> item)
  requirementsRegistry: Record<string, RequirementMetadataItem>;

  // E. Missing Information
  missingInformation: {
    items: MissingInfoItem[];
    hasCriticalMissing: boolean;
    clarificationRequired: boolean;
    clarificationPrompt?: string;
    clarificationOptions?: string[];
  };

  // F. Search Authorization
  searchAuthorization: SearchAuthorizationOutcome;

  // G. Context Metadata
  contextMetadata: {
    contextVersion: number;
    familyProfileId?: string;
    tripId?: string;
    activeRequirementIds: string[];
    supersededRequirementIds: string[];
  };

  // H. Validation Status
  validationStatus: {
    isValid: boolean;
    validationErrors: string[];
    schemaVersion: string;
  };
}
