# HappyTraveler — Cross-Engine Contracts & Interfaces

**Document Version:** 1.0.0  
**Status:** Approved Active Baseline  
**Applicability:** All 6 Core Engines (`lib/engine/*`)

---

## 1. Primary Engine Contracts

### Contract 1: Input Understanding & Classification (`Engine 01 -> Engine 02`)

```typescript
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
  // Boundary / Inappropriate
  | 'OFF_TOPIC'
  | 'SEXUAL_OR_INAPPROPRIATE'
  | 'PERSONAL_INFORMATION_REQUEST'
  | 'ABUSIVE_OR_HOSTILE'
  | 'EMPTY_OR_MEANINGLESS'
  | 'UNSAFE_REQUEST'
  | 'UNCLEAR_INTENT';

export type EngineAction =
  | 'ANSWER'
  | 'GREET'
  | 'SEARCH'
  | 'CLARIFY'
  | 'CONTINUE'
  | 'UPDATE_CONTEXT'
  | 'REFUSE'
  | 'REDIRECT'
  | 'NO_ACTION';

export interface DecisionEngineOutput {
  action: EngineAction;
  category: InputCategory;
  parsedIntent?: ParsedTripIntent;
  directAnswer?: string;
  clarificationPrompt?: string;
  explanation: string;
  confidence: number;
}
```

### Contract 1b: Structured Travel Requirement Output (`Phase 6: Engine 01/02 Master Requirement Contract`)

```typescript
export interface StructuredTravelRequirementOutput {
  contractVersion: '1.0.0';
  timestamp: string;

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

  // D. Requirement Metadata Registry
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
```

### Contract 2: Structured Retrieval & Completeness (`Engine 02 -> Engine 03`)

```typescript
export type RetrievalStatus = 'COMPLETE' | 'PARTIAL' | 'INCOMPLETE' | 'FAILED';

export interface RetrievalResult {
  hotels: HotelRecord[];
  totalAvailable: number;
  retrievalStatus: RetrievalStatus;
  destinationResolved?: string;
  source: 'database' | 'active_registry' | 'empty';
  executionDurationMs: number;
}
```

### Contract 3: Eligibility & Evaluation Detail (`Engine 03 -> Engine 04`)

```typescript
export type RequirementStatus = 'PASS' | 'FAIL' | 'UNKNOWN' | 'CONFLICT';

export interface HotelEvaluationDetail {
  capacityStatus: RequirementStatus;
  documentedCapacity?: number;
  capacityNotes?: string;

  kitchenStatus: RequirementStatus;
  classifiedKitchen: KitchenClassification;
  kitchenNotes?: string;

  laundryStatus: RequirementStatus;
  classifiedLaundry: LaundryClassification;
  laundryNotes?: string;

  overallQualified: boolean;
  requirementsMet: string[];
  requirementsNotMet: string[];
  requirementsUnknown: string[];
  evidenceVerification: 'VERIFIED' | 'SAMPLE_DATA' | 'UNVERIFIED';
  isSynthetic: boolean;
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
```

### Contract 4: Grounded Response Generation (`Engine 04 -> Engine 05`)

```typescript
export interface ValidatedAssistantResponse {
  content: string;
  recommendedHotels: RecommendedHotel[];
  decision: DecisionEngineOutput;
  auditProvenance: {
    totalEvaluated: number;
    totalQualified: number;
    validationErrors: string[];
    isGrounded: boolean;
  };
}
```

---

## 2. Invariant Rules Across Engine Seams

1. **Deterministic Eligibility Sovereignty**: Engine 05 (AI Response Generation) can NEVER mark a hotel as recommended if Engine 04 designated it as `overallQualified: false`.
2. **Zero Inferential Overreach**: A hotel with `kitchen_type = 'Microwave only'` evaluates to `FAIL` for full-kitchen mandatory constraints.
3. **Database Precedence**: PostgreSQL is the immutable source of truth. When the database is reachable, its records always supersede client-side caches.
4. **Isolated Test Integrity**: Test suites execute in pure memory or isolated mock databases and never connect to production instances.
