export interface FamilyMember {
  id?: string;
  name?: string;
  relationship: 'partner' | 'child' | 'infant' | 'other';
  age: number;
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
  | 'No Laundry Facilities';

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
  maxBudgetPerNight: number | null;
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
  preferredCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'All' | null;
  keyAmenities: string[];
  summaryOfIntent: string;
}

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
  | 'NO_ACTION';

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
}

export interface EngineDecisionResult {
  reply: string;
  recommendedHotels: RecommendedHotel[];
  followUpSuggestions: string[];
  parsedIntent: ParsedTripIntent;
  classification?: InputCategory;
  decision?: DecisionAction;
}
