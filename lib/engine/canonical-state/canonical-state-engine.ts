/**
 * HappyTraveler — Canonical Conversation State & Requirement Lifecycle Engine
 * Module: Main Engine Facade
 *
 * Implements Section 2, Section 5, Section 7, Section 8, Section 9, and Section 10.
 */

import {
  CanonicalConversationState,
  ContextChangeType,
  OperationReadinessResult,
  RequirementField,
  TravelOperation,
  TravelRequirement,
} from './types';
import {
  createEmptyCanonicalState,
  applyRequirementTransition,
  markRequirementConflict,
  getActiveRequirementForField,
} from './lifecycle-engine';
import { classifyContextChange, ClassificationResult } from './change-classifier';
import { evaluateOperationReadiness } from './readiness-evaluator';
import { manageClarificationForReadiness } from './clarification-manager';
import { ParsedTripIntent } from '../types';

export interface ProcessTurnInput {
  userMessage: string;
  sourceMessageId?: string | null;
  targetOperation?: TravelOperation;
  comparisonTargets?: string[];
}

export interface ProcessTurnResult {
  updatedState: CanonicalConversationState;
  readiness: OperationReadinessResult;
  classification: ClassificationResult;
  parsedIntent: ParsedTripIntent;
  clarificationPrompt?: string;
  shouldProceedWithSearch: boolean;
}

/**
 * Maps the authoritative canonical conversation state into ParsedTripIntent
 * so downstream modules (retrievers, evaluators, cards) receive requirements
 * from the canonical state rather than raw historical message scraping.
 */
export function mapCanonicalStateToParsedIntent(
  state: CanonicalConversationState,
  summaryOfIntent: string = ''
): ParsedTripIntent {
  const active = Object.values(state?.active_requirements || {}).filter(
    (r) => r.status === 'ACTIVE' || r.status === 'DETECTED'
  );

  const destinationReq = active.find((r) => r.field === 'destination');
  const datesReq = active.find((r) => r.field === 'dates');
  const adultsReq = active.find((r) => r.field === 'adults_count');
  const childrenReq = active.find((r) => r.field === 'children_count');
  const kidsAgesReq = active.find((r) => r.field === 'kids_ages');
  const budgetReq = active.find((r) => r.field === 'budget');
  const stayDurationReq = active.find((r) => r.field === 'stay_duration');
  const poolReq = active.find((r) => r.field === 'pool');
  const kitchenReq = active.find((r) => r.field === 'kitchen');
  const laundryReq = active.find((r) => r.field === 'laundry');
  const connectingReq = active.find((r) => r.field === 'connecting_rooms');
  const bedroomReq = active.find((r) => r.field === 'bedroom_count');
  const infantCareReq = active.find((r) => r.field === 'infant_care');
  const babysittingReq = active.find((r) => r.field === 'babysitting');
  const infantCareOrBabysittingReq = active.find((r) => r.field === 'infant_care_or_babysitting');
  const cribReq = active.find((r) => r.field === 'crib');
  const kidsClubReq = active.find((r) => r.field === 'kids_club');
  const shuttleReq = active.find((r) => r.field === 'shuttle');
  const breakfastReq = active.find((r) => r.field === 'breakfast');
  const parkingReq = active.find((r) => r.field === 'parking');
  const accessibilityReq = active.find((r) => r.field === 'accessibility');
  const wheelchairReq = active.find((r) => r.field === 'wheelchair_access');
  const stepFreeReq = active.find((r) => r.field === 'step_free_access');
  const accessibleBathReq = active.find((r) => r.field === 'accessible_bathroom' || r.field === 'roll_in_shower');
  const elevatorReq = active.find((r) => r.field === 'elevator_access');
  const accessibleRoomReq = active.find((r) => r.field === 'accessible_room');

  let checkInDate: string | null = null;
  let checkOutDate: string | null = null;
  let formattedDates: string | null = null;
  if (datesReq?.value) {
    if (typeof datesReq.value === 'string') {
      formattedDates = datesReq.value;
      const parts = datesReq.value.split(/\s+(?:to|-)\s+/i);
      if (parts.length === 2) {
        checkInDate = parts[0].trim();
        checkOutDate = parts[1].trim();
      }
    } else if (typeof datesReq.value === 'object') {
      checkInDate = datesReq.value.checkIn || null;
      checkOutDate = datesReq.value.checkOut || null;
      formattedDates = datesReq.value.formatted || (checkInDate && checkOutDate ? `${checkInDate} to ${checkOutDate}` : null);
    }
  }

  const mandatory: string[] = [];
  const preferences: string[] = [];
  const keyAmenities: string[] = [];

  for (const r of active) {
    const ragKeys: string[] = [r.field];
    if (r.field === 'wheelchair_access') ragKeys.push('wheelchair_routes');
    else if (r.field === 'step_free_access') ragKeys.push('step_free');
    else if (r.field === 'elevator_access') ragKeys.push('elevator');
    else if (r.field === 'kitchen' && (r.value === 'FULL_KITCHEN' || r.value === 'full_kitchen')) ragKeys.push('full_kitchen');
    else if (r.field === 'laundry' && r.value === 'IN_SUITE_WASHER_DRYER') ragKeys.push('in_suite_laundry');
    else if (r.field === 'connecting_rooms' && r.priority === 'MUST_HAVE') ragKeys.push('guaranteed_connecting_rooms');

    if (r.priority === 'MUST_HAVE') {
      for (const k of ragKeys) {
        if (!mandatory.includes(k)) mandatory.push(k);
      }
    } else if (r.priority === 'PREFERRED') {
      for (const k of ragKeys) {
        if (!preferences.includes(k)) preferences.push(k);
      }
    }
    if (['pool', 'kitchen', 'laundry', 'connecting_rooms', 'bedroom_count', 'beachfront', 'parking', 'kids_club', 'infant_care', 'crib', 'shuttle', 'breakfast', 'room_type', 'accessibility', 'wheelchair_access', 'step_free_access', 'accessible_bathroom', 'roll_in_shower', 'elevator_access', 'accessible_room', 'pet_friendly', 'fitness', 'spa'].includes(r.field) && r.value) {
      const label = r.field.charAt(0).toUpperCase() + r.field.slice(1).replace(/_/g, ' ');
      if (!keyAmenities.includes(label)) keyAmenities.push(label);
    }
  }

  let maxBudgetPerNight: number | null = null;
  let totalStayBudget: number | null = null;
  let budgetAmount: number | null = null;
  let budgetCurrency: string | null = null;
  let budgetScope: 'TOTAL_STAY' | 'PER_NIGHT' | 'UNSPECIFIED' | null = null;
  if (budgetReq) {
    const budgetValue = budgetReq.value;
    // Prefer the current canonical value; budget_metadata may be stale legacy metadata.
    if (typeof budgetValue === 'object' && budgetValue !== null && typeof budgetValue.amount === 'number') {
      budgetAmount = budgetValue.amount;
      budgetCurrency = budgetValue.currency || budgetReq.budget_metadata?.currency || null;
      const scope = String(budgetValue.scope || 'UNSPECIFIED').toUpperCase();
      budgetScope = scope === 'TOTAL_STAY' || scope === 'PER_NIGHT' ? scope : 'UNSPECIFIED';
      if (budgetScope === 'TOTAL_STAY') totalStayBudget = budgetAmount;
      if (budgetScope === 'PER_NIGHT') maxBudgetPerNight = budgetAmount;
    } else if (budgetReq.budget_metadata) {
      budgetAmount = budgetReq.budget_metadata.amount;
      budgetCurrency = budgetReq.budget_metadata.currency || null;
      budgetScope = budgetReq.budget_metadata.scope;
      if (budgetScope === 'TOTAL_STAY') totalStayBudget = budgetAmount;
      if (budgetScope === 'PER_NIGHT') maxBudgetPerNight = budgetAmount;
    } else if (typeof budgetValue === 'number') {
      // Legacy numeric budgets have no reliable scope. Never infer per-night scope from amount.
      budgetAmount = budgetValue;
      budgetScope = 'UNSPECIFIED';
    }
  }

  const durationValue = stayDurationReq?.value;
  const explicitStayNights = typeof durationValue?.nights === 'number' ? durationValue.nights : null;
  const dateDerivedNights = checkInDate && checkOutDate
    ? Math.round((Date.parse(checkOutDate) - Date.parse(checkInDate)) / (24 * 60 * 60 * 1000))
    : null;
  const stayDurationNights = explicitStayNights !== null
    ? explicitStayNights
    : (dateDerivedNights !== null && Number.isFinite(dateDerivedNights) && dateDerivedNights > 0 ? dateDerivedNights : null);
  const stayDurationDays = typeof durationValue?.days === 'number' ? durationValue.days : null;
  const averageNightlyBudget = budgetScope === 'TOTAL_STAY' && totalStayBudget !== null &&
    stayDurationNights !== null && stayDurationNights > 0
      ? Math.round((totalStayBudget / stayDurationNights) * 100) / 100
      : null;

  const hasMandatoryBudget = Boolean(budgetReq && (budgetReq.priority === 'MUST_HAVE' || Boolean(maxBudgetPerNight || totalStayBudget)));
  const hasMandatoryCapacity = Boolean((adultsReq && adultsReq.priority === 'MUST_HAVE') || (childrenReq && childrenReq.priority === 'MUST_HAVE'));

  return {
    destination: destinationReq?.value || null,
    dates: formattedDates,
    checkInDate,
    checkOutDate,
    maxBudgetPerNight: maxBudgetPerNight ?? null,
    budgetAmount,
    budgetCurrency,
    budgetScope,
    totalStayBudget,
    stayDurationNights,
    stayDurationDays,
    averageNightlyBudget,
    hasMandatoryBudget,
    hasMandatoryCapacity,
    minRoomCapacity: typeof adultsReq?.value === 'number' ? adultsReq.value + (typeof childrenReq?.value === 'number' ? childrenReq.value : 0) : undefined,
    minRating: null,
    adultsCount: typeof adultsReq?.value === 'number' ? adultsReq.value : 2,
    childrenCount: typeof childrenReq?.value === 'number' ? childrenReq.value : 0,
    totalGuests: (typeof adultsReq?.value === 'number' ? adultsReq.value : 2) + (typeof childrenReq?.value === 'number' ? childrenReq.value : 0),
    kidsAges: Array.isArray(kidsAgesReq?.value) ? kidsAgesReq.value : [],
    infantsCount: Array.isArray(kidsAgesReq?.value) ? kidsAgesReq.value.filter((a: any) => typeof a === 'number' && a <= 1).length : undefined,
    requiresInfantCare: Boolean(infantCareReq?.value || infantCareOrBabysittingReq?.value),
    requiresSupervisedInfantCare: Boolean(infantCareReq?.value),
    requiresBabysitting: Boolean(babysittingReq?.value || infantCareOrBabysittingReq?.value),
    requiresInfantCareOrBabysitting: Boolean(infantCareOrBabysittingReq?.value),
    requiresCrib: Boolean(cribReq?.value),
    requiresConnectingRooms: Boolean(connectingReq?.value),
    requiresGuaranteedConnectingRooms: Boolean(connectingReq?.value && connectingReq.priority === 'MUST_HAVE'),
    bedroomCount: typeof bedroomReq?.value === 'number' ? bedroomReq.value : undefined,
    requiresKitchen: Boolean(kitchenReq?.value),
    requiresFullKitchen: Boolean(kitchenReq?.value === 'FULL_KITCHEN' || kitchenReq?.value === 'full_kitchen'),
    requiresKitchenetteOrFull: Boolean(kitchenReq?.value),
    requiresLaundry: Boolean(laundryReq?.value),
    requiresInSuiteLaundry: laundryReq?.value === 'IN_SUITE_WASHER_DRYER',
    requiresInSuiteWasherDryer: laundryReq?.value === 'IN_SUITE_WASHER_DRYER',
    requiresSharedGuestLaundry: laundryReq?.value === 'SHARED_GUEST_LAUNDRY',
    requiresLaundryService: laundryReq?.value === 'LAUNDRY_SERVICE',
    requiresPool: Boolean(poolReq?.value),
    requiresKidsClub: Boolean(kidsClubReq?.value),
    requiresShuttle: Boolean(shuttleReq?.value),
    requiresBreakfast: Boolean(breakfastReq?.value),
    requiresFreeParking: Boolean(parkingReq?.value === 'FREE_PARKING' || parkingReq?.value),
    requiresAccessibleRoom: Boolean(accessibleRoomReq?.value || accessibilityReq?.value === 'ACCESSIBLE_ROOM'),
    requiresWheelchairRoutes: Boolean(wheelchairReq?.value),
    requiresStepFreeAccess: Boolean(stepFreeReq?.value || accessibilityReq?.value === 'STEP_FREE'),
    requiresStepFreeAreas: Boolean(stepFreeReq?.value || accessibilityReq?.value === 'STEP_FREE'),
    requiresAccessibleBathroom: Boolean(accessibleBathReq?.value || accessibilityReq?.value === 'ROLL_IN_SHOWER'),
    requiresElevatorAccess: Boolean(elevatorReq?.value),
    requiresElevator: Boolean(elevatorReq?.value),
    preferredCategory: null,
    keyAmenities,
    mandatoryRequirements: mandatory,
    preferenceRequirements: preferences,
    summaryOfIntent,
  };
}

function deriveCanonicalNightlyBudget(state: CanonicalConversationState) {
  const budgetReq = Object.values(state?.active_requirements || {}).find(
    (requirement) => requirement.field === 'budget' &&
      ['ACTIVE', 'DETECTED', 'PENDING_CONFIRMATION', 'CONFLICTED'].includes(requirement.status)
  );
  const durationReq = Object.values(state?.active_requirements || {}).find(
    (requirement) => requirement.field === 'stay_duration' &&
      ['ACTIVE', 'DETECTED', 'PENDING_CONFIRMATION', 'CONFLICTED'].includes(requirement.status)
  );
  if (!budgetReq) return null;

  const value = budgetReq.value;
  const amount = typeof value === 'number' ? value : value?.amount ?? budgetReq.budget_metadata?.amount;
  const rawScope = value?.scope ?? budgetReq.budget_metadata?.scope ?? 'UNSPECIFIED';
  const scope = String(rawScope).toUpperCase();
  const currency = value?.currency ?? budgetReq.budget_metadata?.currency ?? 'UNKNOWN';
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return null;

  if (scope === 'PER_NIGHT') {
    return { amount, currency, scope: 'PER_NIGHT' as const, is_derived: false, source: 'user_explicit' as const };
  }
  if (scope === 'TOTAL_STAY') {
    const nights = durationReq?.value?.nights;
    if (typeof nights !== 'number' || nights <= 0) return null;
    return {
      amount: Math.round((amount / nights) * 100) / 100,
      currency,
      scope: 'PER_NIGHT' as const,
      is_derived: true,
      source: 'calculated_average' as const,
    };
  }
  return null;
}

/**
 * Main turn processing entrypoint.
 * Evaluates context changes, applies transitions to canonical state,
 * records clarifications, and determines operational readiness.
 */
export function processCanonicalConversationTurn(
  currentState: CanonicalConversationState,
  input: ProcessTurnInput
): ProcessTurnResult {
  const sessionId = currentState?.session_id || 'default_session';
  let state: CanonicalConversationState = {
    ...createEmptyCanonicalState(sessionId),
    ...(currentState || {}),
    active_requirements: currentState?.active_requirements || {},
    removed_requirements: currentState?.removed_requirements || {},
    lifecycle_events: currentState?.lifecycle_events || [],
    clarifications: currentState?.clarifications || {},
    turn_count: (currentState?.turn_count ?? 0) + 1,
  };

  // Reconcile derived nightly budget from persisted canonical requirements on every turn.
  state = { ...state, nightly_budget: deriveCanonicalNightlyBudget(state) };

  // 1. Classify Context Change
  const classification = classifyContextChange(input.userMessage, state);

  // Vague or empty messages never trigger retrieval. If the caller explicitly
  // requested an operation that needs missing information, track that question
  // through the same clarification lifecycle rather than emitting an untracked prompt.
  if (classification.isVagueOrUnspecified) {
    const operation = input.targetOperation || 'GENERAL_TRAVEL_QUESTION';
    const readiness = evaluateOperationReadiness(state, operation);
    const clarificationResult = manageClarificationForReadiness(state, {
      userMessage: input.userMessage,
      readiness,
      operation,
      sourceMessageId: input.sourceMessageId,
      signals: classification.signals,
    });
    return {
      updatedState: clarificationResult.updatedState,
      readiness,
      classification,
      parsedIntent: mapCanonicalStateToParsedIntent(clarificationResult.updatedState, input.userMessage),
      clarificationPrompt: clarificationResult.clarificationPrompt,
      shouldProceedWithSearch: false,
    };
  }

  // 3. Apply Lifecycle Transitions for each classified signal
  for (const signal of classification.signals) {
    if (signal.changeType === 'CONTRADICTION') {
      const conflictRes = markRequirementConflict(
        state,
        signal.field,
        signal.value,
        signal.reason,
        input.sourceMessageId,
        signal.budget_metadata
      );
      state = conflictRes.updatedState;
    } else {
      const transitionRes = applyRequirementTransition(state, {
        field: signal.field,
        value: signal.value,
        budget_metadata: signal.budget_metadata,
        priority: signal.priority,
        provenance: signal.provenance,
        confidence: signal.confidence,
        source_message_id: input.sourceMessageId,
        reason: signal.reason,
        isCorrection: signal.isCorrection,
        isRemoval: signal.isRemoval,
        isConfirmation: signal.isConfirmation,
      });
      state = transitionRes.updatedState;
    }
  }

  // Recompute derived nightly budget after every canonical budget/duration transition.
  // The source budget requirement is never mutated by this calculation.
  state = { ...state, nightly_budget: deriveCanonicalNightlyBudget(state) };

  // 4. Determine Target Operation
  const targetOp: TravelOperation = input.targetOperation || (
    getActiveRequirementForField(state, 'destination') ? 'HOTEL_DISCOVERY' : 'DESTINATION_DISCOVERY'
  );

  // 5. Evaluate Readiness for Target Operation
  let readiness = evaluateOperationReadiness(state, targetOp, {
    comparisonTargets: input.comparisonTargets,
  });

  // If geographic ambiguity was detected (e.g., Orlando + beachfront), pause search and ask focused clarification
  if (classification.isGeographicallyAmbiguous && readiness.status === 'READY') {
    readiness = {
      operation: targetOp,
      status: 'NEEDS_CLARIFICATION',
      missing_mandatory_fields: [],
      missing_recommended_fields: [],
      conflicted_fields: [],
      clarification_needed: {
        field: 'destination',
        suggested_question:
          classification.suggestedClarificationQuestion ||
          'Orlando is an inland city without ocean beaches. Did you mean a waterfront accommodation in Orlando, or are you looking for a genuine beach destination on the coast?',
        reason:
          classification.geographicAmbiguityReason ||
          'Geographic ambiguity between inland destination and beach requirement',
      },
      can_proceed: false,
    };
  }

  // 6. Manage clarification responses and questions through one lifecycle owner.
  const clarificationResult = manageClarificationForReadiness(state, {
    userMessage: input.userMessage,
    readiness,
    operation: targetOp,
    sourceMessageId: input.sourceMessageId,
    signals: classification.signals,
  });
  state = clarificationResult.updatedState;
  const clarificationPrompt = clarificationResult.clarificationPrompt;

  const parsedIntent = mapCanonicalStateToParsedIntent(state, input.userMessage);
  const shouldProceedWithSearch = readiness.status === 'READY' && readiness.can_proceed;

  return {
    updatedState: state,
    readiness,
    classification,
    parsedIntent,
    clarificationPrompt,
    shouldProceedWithSearch,
  };
}
