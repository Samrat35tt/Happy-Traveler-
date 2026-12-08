import {
  StructuredTravelRequirementOutput,
  Phase6Intent,
  ParsedTripIntent,
  UserFamilyContext,
  ChatHistoryMessage,
  InputCategory,
  OrchestrationNextAction,
} from './types';
import { classifyUserMessage } from './input-classifier';
import { extractTravelRequirements, ExtractedTravelRequirements } from './requirement-extractor';
import { evaluateMissingInformation } from './clarification-engine';
import { evaluateSearchAuthorization } from './search-authorizer';
import { validateTravelRequirementOutput } from './schemas/travel-requirement-schema';
import { mergeConversationalContext, isNewSearchRequest, KNOWN_DESTINATION_MAP } from './context-manager';
import { validateMeaningAndCompleteness, MeaningValidationResult } from './canonical-state/meaning-validator';
import { detectAmbiguityAndContradictions, AmbiguityDetectionResult } from './canonical-state/ambiguity-detector';
import { evaluateExecutionPermission, ExecutionPermissionResult } from './canonical-state/execution-permission';
import { evaluateConversationProgress } from './canonical-state/progress-intelligence';
import { detectConversationLoops, buildExecutionSignature, LoopDetectionResult } from './canonical-state/loop-detector';
import { buildLoopRecoveryPlan, RecoveryPlan } from './canonical-state/recovery-manager';
import { ConversationProgressState } from './canonical-state/types';
import { buildSpecialistExecutionPlan, ExecutionPlan } from './canonical-state/execution-planner';
import { buildInternalDecisionRecord, InternalDecisionRecord } from './canonical-state/decision-record';

export interface OrchestrationInput {
  userMessage: string;
  familyContext?: UserFamilyContext;
  userFamilyContext?: UserFamilyContext;
  conversationHistory?: ChatHistoryMessage[];
  contextVersion?: number;
}

export interface OrchestrationResult {
  output: StructuredTravelRequirementOutput;
  parsedIntent: ParsedTripIntent;
  isValid: boolean;
  validationErrors: string[];
  meaningValidation?: MeaningValidationResult;
  ambiguity?: AmbiguityDetectionResult;
  executionPermission?: ExecutionPermissionResult;
  conversationProgress?: ConversationProgressState;
  loopDetection?: LoopDetectionResult;
  recoveryPlan?: RecoveryPlan;
  executionPlan?: ExecutionPlan;
  decisionRecord?: InternalDecisionRecord;
}

/**
 * Maps input classifier category and message content to fine-grained Phase 6 Intent.
 */
export function resolvePhase6Intent(
  category: InputCategory,
  userMessage: string,
  history: ChatHistoryMessage[] = []
): Phase6Intent {
  const lower = userMessage.toLowerCase();

  // 1. Check explicit retractions first
  if (/\b(?:no\s+longer\s+need|don'?t\s+need|ignore\s+(?:my\s+)?previous|cancel\s+(?:the\s+)?(?:kitchen|budget|laundry))\b/i.test(lower)) {
    return 'RETRACTION';
  }

  // 2. Check explicit corrections
  if (/\b(?:actually|i\s+meant|change\s+(?:the\s+)?destination|make\s+it|instead\s+of)\b/i.test(lower)) {
    if (/\b(?:destination|to\s+[a-z]+|city)\b/i.test(lower)) return 'DESTINATION_CHANGE';
    if (/\b(?:date|dates|next\s+week|next\s+month|check[- ]in|check[- ]out)\b/i.test(lower)) return 'DATE_CHANGE';
    if (/\b(?:adults?|kids?|children|baby|infant|years?\s+old|old)\b/i.test(lower)) return 'FAMILY_COMPOSITION_CHANGE';
    if (/\b(?:budget|price|under|\$)\b/i.test(lower)) return 'BUDGET_CHANGE';
    return 'CORRECTION';
  }

  // 3. Hotel Policy vs General Information
  if (category === 'HOTEL_INFORMATION') {
    if (/\b(?:guarantee|policy|rules|check[- ]in\s+time|cancellation|allowed|pet)\b/i.test(lower)) {
      return 'HOTEL_POLICY_QUERY';
    }
    return 'HOTEL_INFORMATION_QUERY';
  }

  // 4. Traveler Experience Query
  if (/\b(?:have\s+families\s+with\s+toddlers\s+stayed|what\s+do\s+parents\s+say|reviews?\s+from\s+families|parents?\s+experience)\b/i.test(lower)) {
    return 'TRAVELER_EXPERIENCE_QUERY';
  }

  // 5. Result Comparison or Explanation
  if (category === 'RESULT_COMPARISON' || /\b(?:compare|which\s+(?:one\s+is\s+)?better|difference\s+between)\b/i.test(lower)) {
    return 'RESULT_COMPARISON';
  }
  if (/\b(?:why\s+did\s+you\s+recommend|explain\s+why|why\s+is\s+this\s+hotel)\b/i.test(lower)) {
    return 'RESULT_EXPLANATION';
  }

  // 6. Clarification Response
  if (history.length > 0) {
    const lastAssistantMsg = [...history].reverse().find(m => m.sender === 'assistant');
    if (lastAssistantMsg && /\?$/.test(lastAssistantMsg.text.trim())) {
      if (/^(?:yes|no|either|both|preference|mandatory|must|flexible|strictly|sure|okay)\b/i.test(lower)) {
        return 'CLARIFICATION_RESPONSE';
      }
    }
  }

  // 7. General Categories
  switch (category) {
    case 'HOTEL_SEARCH':
      return history.length > 0 ? 'FOLLOW_UP_SEARCH' : 'NEW_TRAVEL_SEARCH';
    case 'DESTINATION_DISCOVERY':
      return 'NEW_TRAVEL_SEARCH';
    case 'FAMILY_TRAVEL_REQUIREMENT':
      return 'FAMILY_COMPOSITION_CHANGE';
    case 'FOLLOW_UP':
      return 'FOLLOW_UP_SEARCH';
    case 'CONTEXT_CORRECTION':
      return 'CORRECTION';
    case 'GREETING':
    case 'THANK_YOU':
    case 'CASUAL_CONVERSATION':
    case 'FEEDBACK':
      return 'GENERAL_CONVERSATION';
    case 'GENERAL_QUESTION':
    case 'TRAVEL_INFORMATION':
      return 'GENERAL_TRAVEL_QUESTION';
    case 'OFF_TOPIC':
    case 'SEXUAL_OR_INAPPROPRIATE':
    case 'PERSONAL_INFORMATION_REQUEST':
    case 'ABUSIVE_OR_HOSTILE':
    case 'UNSAFE_REQUEST':
      return 'UNSUPPORTED_REQUEST';
    case 'EMPTY_OR_MEANINGLESS':
    case 'UNCLEAR_INTENT':
    default:
      return 'UNCLEAR_INTENT';
  }
}

/**
 * Detects language from message: 'bn' (Bengali), 'hi' (Hindi), 'en' (English), 'mixed'.
 */
function detectLanguage(text: string): 'en' | 'bn' | 'hi' | 'mixed' | 'unknown' {
  const hasBengali = /[\u0980-\u09FF]/.test(text);
  const hasHindi = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[a-zA-Z]/.test(text);

  if (hasBengali && hasLatin) return 'mixed';
  if (hasHindi && hasLatin) return 'mixed';
  if (hasBengali) return 'bn';
  if (hasHindi) return 'hi';
  if (hasLatin) return 'en';
  return 'unknown';
}

/**
 * Resolves the appropriate Orchestration Next Action.
 */
function resolveNextAction(
  intent: Phase6Intent,
  category: InputCategory,
  isSearchAuthorized: boolean,
  clarificationRequired: boolean
): OrchestrationNextAction {
  if (category === 'SEXUAL_OR_INAPPROPRIATE' || category === 'PERSONAL_INFORMATION_REQUEST' || category === 'ABUSIVE_OR_HOSTILE' || category === 'UNSAFE_REQUEST') {
    return 'SAFE_REFUSAL';
  }
  if (category === 'GREETING' || category === 'THANK_YOU' || category === 'EMPTY_OR_MEANINGLESS' || category === 'GENERAL_QUESTION' || (category === 'TRAVEL_INFORMATION' && !isSearchAuthorized)) {
    return 'DIRECT_RESPONSE';
  }
  if (clarificationRequired) {
    return 'REQUEST_CLARIFICATION';
  }
  if (intent === 'HOTEL_INFORMATION_QUERY' || intent === 'HOTEL_POLICY_QUERY' || intent === 'TRAVELER_EXPERIENCE_QUERY') {
    return 'RETRIEVE_HOTEL_EVIDENCE';
  }
  if (intent === 'RESULT_COMPARISON') {
    return 'COMPARE_RESULTS';
  }
  if (intent === 'RESULT_EXPLANATION') {
    return 'EXPLAIN_RESULTS';
  }
  if (intent === 'CORRECTION' || intent === 'RETRACTION' || intent === 'DESTINATION_CHANGE' || intent === 'FAMILY_COMPOSITION_CHANGE' || intent === 'BUDGET_CHANGE') {
    return isSearchAuthorized ? 'SEARCH_HOTELS' : 'UPDATE_CONTEXT';
  }
  if (isSearchAuthorized) {
    return 'SEARCH_HOTELS';
  }
  return 'DIRECT_RESPONSE';
}

/**
 * AI Travel Requirement Understanding Orchestrator.
 * Implements the end-to-end Section 17 Pipeline with zero hallucination and strict deterministic validation.
 */
export async function understandTravelRequirements(
  input: OrchestrationInput
): Promise<OrchestrationResult> {
  const { userMessage, familyContext: rawFamilyContext, userFamilyContext, conversationHistory = [], contextVersion = 1 } = input;
  const familyContext = rawFamilyContext || userFamilyContext;
  const history = conversationHistory;
  const detectedLanguage = detectLanguage(userMessage);
  const isBengali = detectedLanguage === 'bn' || detectedLanguage === 'mixed';

  // Reconcile destination from: 1) canonical conversation state (authoritative), 2) explicit update in current turn, 3) conversationHistory, 4) familyContext
  const activeCanonicalDest = familyContext?.canonicalState?.active_requirements
    ? Object.values(familyContext.canonicalState.active_requirements).find((r: any) => r.field === 'destination' && (r.status === 'ACTIVE' || r.status === 'DETECTED'))
    : null;
  const knownDest = activeCanonicalDest?.value || familyContext?.destination;

  // 1. Initial Input Classification
  const preClassification = classifyUserMessage(userMessage, {
    history,
    currentIntent: knownDest ? ({ destination: knownDest } as any) : undefined,
  });

  // 2. Resolve Fine-Grained Phase 6 Intent
  const intent = resolvePhase6Intent(preClassification.category, userMessage, history);

  // 3. Extract Structured Requirements
  const rawExtracted: ExtractedTravelRequirements = extractTravelRequirements(userMessage, familyContext);

  // 4. Check for Ambiguous Hedging in facility priority (QA 5 Requirement 2)
  const ambiguousMatch = userMessage.match(/\b(maybe|perhaps|thinking\s+of|thinking\s+about|might\s+want|could\s+use|could\s+have|possibly)\s+(?:a\s+|an\s+|with\s+)?(full\s*kitchen|kitchen|in-suite\s*laundry|laundry|pool|connecting\s*rooms?|kids\s*club|infant\s*care|crib)/i);
  const isAmbiguousHedging = Boolean(ambiguousMatch && ambiguousMatch[2]);
  const hedgedFacility = ambiguousMatch ? ambiguousMatch[2].trim() : undefined;

  // 5. Build Initial Travel Intent
  const travelIntent: StructuredTravelRequirementOutput['travelIntent'] = {
    destination: rawExtracted.destination,
    dates: rawExtracted.dates,
    familyComposition: rawExtracted.familyComposition,
    budget: rawExtracted.budget,
    accommodation: rawExtracted.accommodation,
    kitchen: rawExtracted.kitchen,
    laundry: rawExtracted.laundry,
    kidsFacilities: rawExtracted.kidsFacilities,
    infantCare: rawExtracted.infantCare,
    accessibility: rawExtracted.accessibility,
    dining: rawExtracted.dining,
    transportation: rawExtracted.transportation,
    additionalConstraints: rawExtracted.additionalConstraints,
  };

  // Reconcile destination from: 1) canonical conversation state (authoritative), 2) explicit update in current turn, 3) conversationHistory, 4) familyContext
  const isNewSearch = isNewSearchRequest(userMessage);
  if (activeCanonicalDest?.value) {
    travelIntent.destination.resolvedDestination = activeCanonicalDest.value;
    travelIntent.destination.certainty = 'CONFIRMED';
  } else if (preClassification.updatedDestination) {
    travelIntent.destination.resolvedDestination = preClassification.updatedDestination;
    travelIntent.destination.certainty = 'CONFIRMED';
  } else if (!isNewSearch && !travelIntent.destination.resolvedDestination && history && history.length > 0) {
    for (let i = history.length - 1; i >= 0; i--) {
      const msg = history[i] as any;
      if (msg && msg.sender && msg.sender !== 'user') continue;
      const msgText = String(msg.text || msg.content || '');
      for (const [key, dest] of Object.entries(KNOWN_DESTINATION_MAP)) {
        if (msgText.toLowerCase().includes(key)) {
          travelIntent.destination.resolvedDestination = dest;
          travelIntent.destination.certainty = 'CONFIRMED';
          break;
        }
      }
      if (travelIntent.destination.resolvedDestination) break;
    }
  } else if (!travelIntent.destination.resolvedDestination && familyContext?.destination) {
    travelIntent.destination.resolvedDestination = familyContext.destination;
    travelIntent.destination.certainty = 'INFERRED';
  }

  // Reconcile familyComposition, budget, dates, accommodation, kitchen, laundry from authoritative canonical state
  const canonReqs = familyContext?.canonicalState?.active_requirements
    ? Object.values(familyContext.canonicalState.active_requirements).filter((r: any) => r.status === 'ACTIVE' || r.status === 'DETECTED' || r.status === 'PENDING_CONFIRMATION')
    : [];

  const canonAdults = canonReqs.find((r: any) => r.field === 'adults_count');
  const canonChildren = canonReqs.find((r: any) => r.field === 'children_count');
  const canonKidsAges = canonReqs.find((r: any) => r.field === 'kids_ages');
  const canonBudget = canonReqs.find((r: any) => r.field === 'budget');
  const canonDates = canonReqs.find((r: any) => r.field === 'dates');
  const canonConnecting = canonReqs.find((r: any) => r.field === 'connecting_rooms');
  const canonKitchen = canonReqs.find((r: any) => r.field === 'kitchen');
  const canonLaundry = canonReqs.find((r: any) => r.field === 'laundry');

  if (canonAdults && typeof canonAdults.value === 'number') {
    travelIntent.familyComposition.adultsCount = canonAdults.value;
  }
  if (canonChildren && typeof canonChildren.value === 'number') {
    travelIntent.familyComposition.childrenCount = canonChildren.value;
  }
  if (canonKidsAges && Array.isArray(canonKidsAges.value)) {
    travelIntent.familyComposition.kidsAges = canonKidsAges.value;
  }
  const effAd = travelIntent.familyComposition.adultsCount ?? 2;
  const effCh = travelIntent.familyComposition.childrenCount ?? 0;
  travelIntent.familyComposition.totalGuests = effAd + effCh;

  if (canonBudget && typeof canonBudget.value === 'number') {
    travelIntent.budget.maxBudget = canonBudget.value;
    travelIntent.budget.isFlexible = canonBudget.priority !== 'MUST_HAVE';
    travelIntent.budget.certainty = 'CONFIRMED';
  }

  if (canonDates?.value) {
    if (typeof canonDates.value === 'object' && canonDates.value.checkIn && canonDates.value.checkOut) {
      travelIntent.dates.checkInDate = canonDates.value.checkIn;
      travelIntent.dates.checkOutDate = canonDates.value.checkOut;
    } else if (typeof canonDates.value === 'string') {
      const parts = canonDates.value.split(/\s+(?:to|-)\s+/i);
      if (parts.length === 2) {
        travelIntent.dates.checkInDate = parts[0].trim();
        travelIntent.dates.checkOutDate = parts[1].trim();
      }
    }
    travelIntent.dates.certainty = 'CONFIRMED';
  }

  if (canonConnecting) {
    travelIntent.accommodation.connectingRooms.requested = Boolean(canonConnecting.value);
    travelIntent.accommodation.connectingRooms.guaranteedRequired = canonConnecting.priority === 'MUST_HAVE';
    travelIntent.accommodation.connectingRooms.priority = canonConnecting.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';
  }

  if (canonKitchen && canonKitchen.value) {
    travelIntent.kitchen.type = (typeof canonKitchen.value === 'string' ? canonKitchen.value : 'FULL_KITCHEN') as any;
    travelIntent.kitchen.priority = canonKitchen.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';
    travelIntent.kitchen.certainty = 'CONFIRMED';
  }

  if (canonLaundry && canonLaundry.value) {
    travelIntent.laundry.type = (typeof canonLaundry.value === 'string' ? canonLaundry.value : 'IN_SUITE_WASHER_DRYER') as any;
    travelIntent.laundry.priority = canonLaundry.priority === 'MUST_HAVE' ? 'MANDATORY' : 'PREFERRED';
    travelIntent.laundry.certainty = 'CONFIRMED';
  }

  // Handle explicit removals in authoritative canonical state
  const removedReqs = familyContext?.canonicalState?.removed_requirements
    ? Object.values(familyContext.canonicalState.removed_requirements)
    : [];
  const isRemovedInCanonical = (field: string) => removedReqs.some((r: any) => r.field === field);

  if (isRemovedInCanonical('kitchen') || !canonKitchen) {
    if (isRemovedInCanonical('kitchen')) {
      travelIntent.kitchen = { type: 'NONE', priority: 'NOT_SPECIFIED', certainty: 'CONFIRMED' };
    }
  }
  if (isRemovedInCanonical('laundry') || !canonLaundry) {
    if (isRemovedInCanonical('laundry')) {
      travelIntent.laundry = { type: 'NONE', priority: 'NOT_SPECIFIED', certainty: 'CONFIRMED' };
    }
  }
  if (isRemovedInCanonical('pool')) {
    travelIntent.kidsFacilities.pool = { requested: false, kidsPoolRequired: false, priority: 'NOT_SPECIFIED', certainty: 'CONFIRMED' };
  }
  if (isRemovedInCanonical('kids_club')) {
    travelIntent.kidsFacilities.kidsClub = { requested: false, priority: 'NOT_SPECIFIED', certainty: 'CONFIRMED' };
  }
  if (isRemovedInCanonical('infant_care') || isRemovedInCanonical('crib')) {
    travelIntent.infantCare = {
      ...travelIntent.infantCare,
      cribOrCot: { requested: false, type: 'NONE', priority: 'NOT_SPECIFIED', certainty: 'CONFIRMED' },
      infantCare: { requested: false, supervisedRequired: false, priority: 'NOT_SPECIFIED', certainty: 'CONFIRMED' },
      babysitting: { requested: false, priority: 'NOT_SPECIFIED', certainty: 'CONFIRMED' },
    };
  }
  if (isRemovedInCanonical('breakfast')) {
    travelIntent.dining = { ...travelIntent.dining, childFriendlyDining: false };
  }

  // Comparisons operate across named hotels, not a single required destination
  if (intent === 'RESULT_COMPARISON' || preClassification.category === 'RESULT_COMPARISON') {
    if (!travelIntent.destination.resolvedDestination) {
      travelIntent.destination.resolvedDestination = 'Comparison Group';
      travelIntent.destination.certainty = 'INFERRED';
    }
  }

  // 6. Evaluate Missing Information & Clarification
  const missingInfo = evaluateMissingInformation(travelIntent, {
    messageType: preClassification.category,
    isBengali,
    familyContext,
    isAmbiguousHedging,
    hedgedFacility,
  });

  // 7. Evaluate Search Authorization
  const searchAuth = evaluateSearchAuthorization({
    messageType: preClassification.category,
    intent,
    travelIntent,
    hasCriticalMissing: missingInfo.hasCriticalMissing,
    clarificationRequired: missingInfo.clarificationRequired,
    clarificationPrompt: missingInfo.clarificationPrompt,
    isDestinationCleared: preClassification.isDestinationCleared,
    unresolvedConflict: missingInfo.items.some(i => i.category === 'CONTRADICTORY'),
    isExplicitSearchAuthorized: Boolean(preClassification.isSearchAuthorized),
  });

  // 8. Resolve Orchestration Action
  const nextAction = resolveNextAction(
    intent,
    preClassification.category,
    searchAuth.isSearchAuthorized,
    missingInfo.clarificationRequired
  );

  // Invalidation scopes
  const invalidatedScopes: ('DESTINATION' | 'FAMILY_ELIGIBILITY' | 'BUDGET' | 'ALL' | 'NONE')[] = [];
  if (intent === 'DESTINATION_CHANGE' || preClassification.isDestinationCleared) {
    invalidatedScopes.push('DESTINATION');
  }
  if (intent === 'FAMILY_COMPOSITION_CHANGE') {
    invalidatedScopes.push('FAMILY_ELIGIBILITY');
  }
  if (intent === 'BUDGET_CHANGE') {
    invalidatedScopes.push('BUDGET');
  }
  if (invalidatedScopes.length === 0) {
    invalidatedScopes.push('NONE');
  }

  // Context change categorization
  let contextChange: 'NEW' | 'UPDATE' | 'CORRECTION' | 'RETRACTION' | 'NONE' = 'NONE';
  if (intent === 'RETRACTION') contextChange = 'RETRACTION';
  else if (intent === 'CORRECTION' || intent === 'DESTINATION_CHANGE' || intent === 'FAMILY_COMPOSITION_CHANGE' || intent === 'BUDGET_CHANGE') contextChange = 'CORRECTION';
  else if (intent === 'FOLLOW_UP_SEARCH' || intent === 'CLARIFICATION_RESPONSE') contextChange = 'UPDATE';
  else if (intent === 'NEW_TRAVEL_SEARCH') contextChange = 'NEW';

  // 9. Assemble Master Structured Output
  const timestamp = new Date().toISOString();
  const rawOutput: StructuredTravelRequirementOutput = {
    contractVersion: '1.0.0',
    timestamp,
    classification: {
      messageType: preClassification.category,
      intent,
      confidence: preClassification.confidence,
      reasoning: preClassification.reasoning,
      detectedLanguage,
    },
    conversationAction: {
      nextAction,
      contextChange,
      affectedEntities: Object.keys(rawExtracted.registry),
      invalidatedRetrievalScopes: invalidatedScopes,
    },
    travelIntent,
    requirementsRegistry: rawExtracted.registry,
    missingInformation: {
      items: missingInfo.items,
      hasCriticalMissing: missingInfo.hasCriticalMissing,
      clarificationRequired: missingInfo.clarificationRequired,
      clarificationPrompt: missingInfo.clarificationPrompt,
      clarificationOptions: missingInfo.clarificationOptions,
    },
    searchAuthorization: searchAuth,
    contextMetadata: {
      contextVersion: contextVersion + (contextChange !== 'NONE' ? 1 : 0),
      activeRequirementIds: Object.keys(rawExtracted.registry),
      supersededRequirementIds: [],
    },
    validationStatus: {
      isValid: false, // will be populated by schema validation
      validationErrors: [],
      schemaVersion: '1.0.0',
    },
  };

  // 10. Run Schema Validation
  const validation = validateTravelRequirementOutput(rawOutput);
  rawOutput.validationStatus.isValid = validation.isValid;
  rawOutput.validationStatus.validationErrors = validation.errors;

  // 11. Build Reconciled ParsedTripIntent for Downstream Engine Compatibility
  const mandatoryReqs: string[] = [];
  const preferenceReqs: string[] = [];

  if (travelIntent.familyComposition.totalGuests) mandatoryReqs.push('occupancy');
  if (travelIntent.kitchen.type !== 'NONE' && travelIntent.kitchen.type !== 'UNKNOWN') {
    if (travelIntent.kitchen.priority === 'MANDATORY') {
      if (travelIntent.kitchen.type === 'FULL_KITCHEN') mandatoryReqs.push('full_kitchen');
      else mandatoryReqs.push('kitchen');
    } else {
      if (travelIntent.kitchen.type === 'FULL_KITCHEN') preferenceReqs.push('full_kitchen');
      else preferenceReqs.push('kitchen');
    }
  }

  if (travelIntent.laundry.type !== 'NONE' && travelIntent.laundry.type !== 'UNKNOWN') {
    if (travelIntent.laundry.priority === 'MANDATORY') {
      if (travelIntent.laundry.type === 'IN_SUITE_WASHER_DRYER') mandatoryReqs.push('in_suite_laundry');
      else mandatoryReqs.push('laundry');
    } else {
      if (travelIntent.laundry.type === 'IN_SUITE_WASHER_DRYER') preferenceReqs.push('in_suite_laundry');
      else preferenceReqs.push('laundry');
    }
  }

  if (travelIntent.accommodation.connectingRooms.requested) {
    if (travelIntent.accommodation.connectingRooms.guaranteedRequired || travelIntent.accommodation.connectingRooms.priority === 'MANDATORY') {
      mandatoryReqs.push('guaranteed_connecting_rooms');
    } else {
      preferenceReqs.push('connecting_rooms');
    }
  }

  if (travelIntent.kidsFacilities.kidsClub.requested) {
    if (travelIntent.kidsFacilities.kidsClub.priority === 'MANDATORY') mandatoryReqs.push('kids_club');
    else preferenceReqs.push('kids_club');
  }

  if (travelIntent.kidsFacilities.pool.requested) {
    if (travelIntent.kidsFacilities.pool.priority === 'MANDATORY') mandatoryReqs.push('pool');
    else preferenceReqs.push('pool');
  }

  if (travelIntent.infantCare.infantCare.requested) {
    if (travelIntent.infantCare.infantCare.priority === 'MANDATORY') mandatoryReqs.push('infant_care');
    else preferenceReqs.push('infant_care');
  }

  if (travelIntent.infantCare.babysitting.requested) {
    if (travelIntent.infantCare.babysitting.priority === 'MANDATORY') mandatoryReqs.push('babysitting');
    else preferenceReqs.push('babysitting');
  }

  if (travelIntent.infantCare.cribOrCot.requested) {
    if (travelIntent.infantCare.cribOrCot.priority === 'MANDATORY') mandatoryReqs.push('crib');
    else preferenceReqs.push('crib');
  }

  if (travelIntent.accessibility.accessibleRoom) {
    if (travelIntent.accessibility.priority === 'MANDATORY') mandatoryReqs.push('accessible_room');
    else preferenceReqs.push('accessible_room');
  }

  if (travelIntent.budget.isExact && travelIntent.budget.maxBudget) {
    mandatoryReqs.push('budget');
  }

  let reconciledIntent: ParsedTripIntent = {
    destination: travelIntent.destination.resolvedDestination,
    maxBudgetPerNight: travelIntent.budget.maxBudget,
    minRating: null,
    kidsAges: travelIntent.familyComposition.kidsAges,
    adultsCount: travelIntent.familyComposition.adultsCount,
    childrenCount: travelIntent.familyComposition.childrenCount,
    infantsCount: travelIntent.familyComposition.infantsCount,
    totalGuests: travelIntent.familyComposition.totalGuests,
    minRoomCapacity: travelIntent.familyComposition.totalGuests,
    hasMandatoryCapacity: Boolean(travelIntent.familyComposition.totalGuests && travelIntent.familyComposition.totalGuests > 0),
    requiresInfantCare: Boolean(travelIntent.infantCare.infantCare.requested),
    requiresBabysitting: travelIntent.infantCare.babysitting.requested,
    requiresCrib: travelIntent.infantCare.cribOrCot.requested,
    requiresConnectingRooms: travelIntent.accommodation.connectingRooms.requested,
    requiresGuaranteedConnectingRooms: travelIntent.accommodation.connectingRooms.guaranteedRequired,
    requiresKitchen: travelIntent.kitchen.type !== 'NONE' && travelIntent.kitchen.type !== 'UNKNOWN',
    requiresFullKitchenOnly: travelIntent.kitchen.type === 'FULL_KITCHEN',
    requiresFullKitchen: travelIntent.kitchen.type === 'FULL_KITCHEN',
    requiresKitchenette: travelIntent.kitchen.type === 'KITCHENETTE',
    requiresKitchenetteOrFull: travelIntent.kitchen.type === 'FULL_KITCHEN' || travelIntent.kitchen.type === 'KITCHENETTE' || travelIntent.kitchen.type === 'ANY_COOKING',
    requiresMiniFridgeOnly: travelIntent.kitchen.type === 'MINI_FRIDGE_ONLY',
    requiresMicrowaveOnly: travelIntent.kitchen.type === 'MICROWAVE_ONLY',
    requiresLaundry: travelIntent.laundry.type !== 'NONE' && travelIntent.laundry.type !== 'UNKNOWN',
    requiresInSuiteLaundry: travelIntent.laundry.type === 'IN_SUITE_WASHER_DRYER',
    requiresInSuiteWasherDryer: travelIntent.laundry.type === 'IN_SUITE_WASHER_DRYER',
    requiresSharedGuestLaundry: travelIntent.laundry.type === 'SHARED_GUEST_LAUNDRY',
    requiresLaundryService: travelIntent.laundry.type === 'LAUNDRY_SERVICE',
    requiresKidsClub: travelIntent.kidsFacilities.kidsClub.requested,
    requiresPool: travelIntent.kidsFacilities.pool.requested,
    requiresAccessibleRoom: travelIntent.accessibility.accessibleRoom,
    requiresStepFreeAccess: travelIntent.accessibility.stepFreeAccess,
    requiresElevator: travelIntent.accessibility.elevatorRequired,
    hasMandatoryBudget: travelIntent.budget.isExact,
    mandatoryRequirements: mandatoryReqs,
    preferenceRequirements: preferenceReqs,
    isClarificationNeeded: missingInfo.clarificationRequired,
    clarificationPrompt: missingInfo.clarificationPrompt,
    preferredCategory: travelIntent.accommodation.hotelCategory,
    keyAmenities: (() => {
      const amenities: string[] = [];
      if (travelIntent.kidsFacilities.pool.requested && !isRemovedInCanonical('pool')) amenities.push('Pool');
      if (travelIntent.kidsFacilities.kidsClub.requested && !isRemovedInCanonical('kids_club')) amenities.push('Kids Club');
      if (travelIntent.kitchen.type !== 'NONE' && travelIntent.kitchen.type !== 'UNKNOWN' && !isRemovedInCanonical('kitchen')) amenities.push('Kitchen');
      if (travelIntent.laundry.type !== 'NONE' && travelIntent.laundry.type !== 'UNKNOWN' && !isRemovedInCanonical('laundry')) amenities.push('Laundry');
      if (!isRemovedInCanonical('breakfast') && !/\b(?:don'?t\s+need|no\s+longer\s+need|without|no|forget|remove)\s+(?:free\s+|complimentary\s+)?breakfast\b/i.test(userMessage) && (/\bbreakfast\b/i.test(userMessage) || /ব্রেকফাস্ট|নাস্তা/.test(userMessage))) amenities.push('Breakfast');
      if (!isRemovedInCanonical('parking') && !/\b(?:don'?t\s+need|no\s+longer\s+need|without|no|forget|remove)\s+(?:free\s+)?parking\b/i.test(userMessage) && (/\bparking|garage\b/i.test(userMessage) || /পার্কিং/.test(userMessage))) amenities.push('Parking');
      if (travelIntent.accommodation.connectingRooms.requested && !isRemovedInCanonical('connecting_rooms')) amenities.push('Connecting Rooms');
      return amenities;
    })(),
    summaryOfIntent: userMessage.slice(0, 100),
    phase6: rawOutput,
  };

  // 12. Multi-Turn Context Merge if history is provided
  if (history.length > 0) {
    reconciledIntent = mergeConversationalContext(reconciledIntent, history, userMessage);
    // Keep phase6 reference in reconciledIntent
    reconciledIntent.phase6 = rawOutput;
    // Sync destination back into rawOutput if merged
    if (reconciledIntent.destination && !rawOutput.travelIntent.destination.resolvedDestination) {
      rawOutput.travelIntent.destination.resolvedDestination = reconciledIntent.destination;
      rawOutput.travelIntent.destination.certainty = 'INFERRED';
    }
  }

  const meaningValidation = validateMeaningAndCompleteness({
    userMessage,
    category: preClassification.category,
    intent,
    canonicalState: familyContext?.canonicalState || null,
    hasContext: history.length > 0 || Boolean(travelIntent.destination.resolvedDestination),
  });

  const ambiguity = detectAmbiguityAndContradictions({
    userMessage,
    parsedIntent: reconciledIntent,
    canonicalState: familyContext?.canonicalState || null,
  });

  const conversationProgress = evaluateConversationProgress({
    intent,
    previousState: familyContext?.canonicalState || null,
    contextChanges: Object.keys(rawExtracted.registry),
    operationCompleted: false,
    meaningful: meaningValidation.meaningful,
  });

  const executionSignature = searchAuth.isSearchAuthorized
    ? buildExecutionSignature({
        operation: intent,
        destination: travelIntent.destination.resolvedDestination,
        criteriaKey: JSON.stringify(reconciledIntent.mandatoryRequirements || []),
      })
    : null;

  const loopDetection = detectConversationLoops({
    canonicalState: familyContext?.canonicalState || null,
    candidateQuestion: missingInfo.clarificationPrompt || null,
    executionSignature,
    contextChangedThisTurn: contextChange !== 'NONE',
  });

  const executionPermission = evaluateExecutionPermission({
    userMessage,
    category: preClassification.category,
    intent,
    validation: meaningValidation,
    ambiguity,
    isExplicitSearchAuthorized: preClassification.isSearchAuthorized,
    isSearchAuthorized: searchAuth.isSearchAuthorized,
    consecutiveNoProgressTurns: conversationProgress.consecutive_no_progress_turns,
  });

  const recoveryPlan =
    conversationProgress.consecutive_no_progress_turns >= 1 || loopDetection.loop_detected
      ? buildLoopRecoveryPlan({
          attemptCount: conversationProgress.consecutive_no_progress_turns,
          consecutiveNoProgressTurns: conversationProgress.consecutive_no_progress_turns,
          unresolvedField: meaningValidation.missing_information[0] || 'trip details',
          originalQuestion: missingInfo.clarificationPrompt || undefined,
          isBengali: detectedLanguage === 'bn',
        })
      : undefined;

  const executionPlan = buildSpecialistExecutionPlan({
    action: executionPermission.action,
    authorized: executionPermission.authorized,
    reason: executionPermission.reason,
  });

  const decisionRecord = buildInternalDecisionRecord({
    conversationId: familyContext?.sessionId || familyContext?.canonicalState?.session_id || 'ephemeral',
    turnId: `turn_${Date.now()}`,
    originalMessage: userMessage,
    language: detectedLanguage,
    meaning: rawOutput.classification.reasoning,
    intent,
    intentConfidence: preClassification.confidence,
    parsedIntent: reconciledIntent,
    canonicalState: familyContext?.canonicalState || null,
    validation: meaningValidation,
    ambiguity,
    operation: intent,
    readinessStatus: searchAuth.isSearchAuthorized ? 'READY' : (missingInfo.hasCriticalMissing ? 'INSUFFICIENT_INPUT' : 'CONTEXT_ONLY'),
    readinessReason: searchAuth.searchBlockReason || 'Ready for execution',
    progress: conversationProgress,
    decisionAction: executionPermission.action,
    decisionReason: executionPermission.reason,
    databaseSearchAllowed: executionPermission.database_search_allowed,
    authorized: executionPermission.authorized,
    enginesInvoked: executionPlan.engines_to_invoke,
  });

  return {
    output: rawOutput,
    parsedIntent: reconciledIntent,
    isValid: validation.isValid,
    validationErrors: validation.errors,
    meaningValidation,
    ambiguity,
    executionPermission,
    conversationProgress,
    loopDetection,
    recoveryPlan,
    executionPlan,
    decisionRecord,
  };
}
