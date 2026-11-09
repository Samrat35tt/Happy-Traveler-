import {
  StructuredTravelRequirementOutput,
  Phase6Intent,
  RequirementPriority,
  RequirementCertainty,
  MissingInformationCategory,
  OrchestrationNextAction,
  InputCategory,
} from '../types';

const VALID_MESSAGE_TYPES: Set<InputCategory> = new Set([
  'HOTEL_SEARCH',
  'DESTINATION_DISCOVERY',
  'HOTEL_INFORMATION',
  'TRAVEL_INFORMATION',
  'FAMILY_TRAVEL_REQUIREMENT',
  'FOLLOW_UP',
  'CONTEXT_CORRECTION',
  'CLARIFICATION_RESPONSE',
  'GREETING',
  'THANK_YOU',
  'GENERAL_QUESTION',
  'CASUAL_CONVERSATION',
  'FEEDBACK',
  'OFF_TOPIC',
  'SEXUAL_OR_INAPPROPRIATE',
  'PERSONAL_INFORMATION_REQUEST',
  'ABUSIVE_OR_HOSTILE',
  'EMPTY_OR_MEANINGLESS',
  'UNSAFE_REQUEST',
  'UNCLEAR_INTENT',
]);

const VALID_PHASE6_INTENTS: Set<Phase6Intent> = new Set([
  'NEW_TRAVEL_SEARCH',
  'FOLLOW_UP_SEARCH',
  'DESTINATION_CHANGE',
  'DATE_CHANGE',
  'FAMILY_COMPOSITION_CHANGE',
  'REQUIREMENT_CHANGE',
  'BUDGET_CHANGE',
  'HOTEL_INFORMATION_QUERY',
  'HOTEL_POLICY_QUERY',
  'TRAVELER_EXPERIENCE_QUERY',
  'RESULT_COMPARISON',
  'RESULT_EXPLANATION',
  'GENERAL_TRAVEL_QUESTION',
  'GENERAL_CONVERSATION',
  'CLARIFICATION_RESPONSE',
  'CORRECTION',
  'RETRACTION',
  'SEARCH_RESULTS_REQUEST',
  'UNSUPPORTED_REQUEST',
  'UNCLEAR_INTENT',
]);

const VALID_PRIORITIES: Set<RequirementPriority> = new Set([
  'MANDATORY',
  'PREFERRED',
  'OPTIONAL',
  'NOT_SPECIFIED',
]);

const VALID_CERTAINTIES: Set<RequirementCertainty> = new Set([
  'CONFIRMED',
  'INFERRED',
  'UNKNOWN',
  'CONFLICT',
  'SUPERSEDED',
]);

const VALID_MISSING_CATEGORIES: Set<MissingInformationCategory> = new Set([
  'REQUIRED_FOR_NEXT_ACTION',
  'USEFUL_BUT_OPTIONAL',
  'UNKNOWN_BUT_SEARCHABLE',
  'CONTRADICTORY',
  'NOT_APPLICABLE',
]);

const VALID_NEXT_ACTIONS: Set<OrchestrationNextAction> = new Set([
  'DIRECT_RESPONSE',
  'EXTRACT_REQUIREMENTS',
  'UPDATE_CONTEXT',
  'REQUEST_CLARIFICATION',
  'SEARCH_HOTELS',
  'RETRIEVE_HOTEL_EVIDENCE',
  'COMPARE_RESULTS',
  'EXPLAIN_RESULTS',
  'HANDLE_CORRECTION',
  'SAFE_REFUSAL',
]);

export interface SchemaValidationResult {
  isValid: boolean;
  errors: string[];
  validatedData?: StructuredTravelRequirementOutput;
}

/**
 * Validates a StructuredTravelRequirementOutput object against the Phase 6 contract.
 * Strictly prevents unvalidated or corrupted LLM outputs from entering application state.
 */
export function validateTravelRequirementOutput(data: unknown): SchemaValidationResult {
  const errors: string[] = [];

  if (!data || typeof data !== 'object') {
    return {
      isValid: false,
      errors: ['Root payload must be a non-null object.'],
    };
  }

  const obj = data as Partial<StructuredTravelRequirementOutput>;

  // 1. Contract Version
  if (obj.contractVersion !== '1.0.0') {
    errors.push(`contractVersion must be '1.0.0', received '${obj.contractVersion}'`);
  }

  // 2. Classification
  if (!obj.classification || typeof obj.classification !== 'object') {
    errors.push('Missing or invalid classification section.');
  } else {
    if (!VALID_MESSAGE_TYPES.has(obj.classification.messageType as InputCategory)) {
      errors.push(`Invalid classification.messageType: '${obj.classification.messageType}'`);
    }
    if (!VALID_PHASE6_INTENTS.has(obj.classification.intent as Phase6Intent)) {
      errors.push(`Invalid classification.intent: '${obj.classification.intent}'`);
    }
    if (typeof obj.classification.confidence !== 'number' || obj.classification.confidence < 0 || obj.classification.confidence > 1) {
      errors.push('classification.confidence must be a number between 0 and 1.');
    }
  }

  // 3. Conversation Action
  if (!obj.conversationAction || typeof obj.conversationAction !== 'object') {
    errors.push('Missing or invalid conversationAction section.');
  } else {
    if (!VALID_NEXT_ACTIONS.has(obj.conversationAction.nextAction as OrchestrationNextAction)) {
      errors.push(`Invalid conversationAction.nextAction: '${obj.conversationAction.nextAction}'`);
    }
    const validChanges = new Set(['NEW', 'UPDATE', 'CORRECTION', 'RETRACTION', 'NONE']);
    if (!validChanges.has(obj.conversationAction.contextChange as string)) {
      errors.push(`Invalid conversationAction.contextChange: '${obj.conversationAction.contextChange}'`);
    }
  }

  // 4. Travel Intent
  if (!obj.travelIntent || typeof obj.travelIntent !== 'object') {
    errors.push('Missing or invalid travelIntent section.');
  } else {
    const ti = obj.travelIntent;

    // Destination
    if (!ti.destination || typeof ti.destination !== 'object') {
      errors.push('travelIntent.destination must be an object.');
    } else {
      if (ti.destination.resolvedDestination !== null && typeof ti.destination.resolvedDestination !== 'string') {
        errors.push('destination.resolvedDestination must be a string or null.');
      }
      if (!VALID_CERTAINTIES.has(ti.destination.certainty as RequirementCertainty)) {
        errors.push(`Invalid destination.certainty: '${ti.destination.certainty}'`);
      }
    }

    // Dates
    if (!ti.dates || typeof ti.dates !== 'object') {
      errors.push('travelIntent.dates must be an object.');
    } else {
      const { checkInDate, checkOutDate } = ti.dates;
      const dateRegex = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
      if (checkInDate !== null && (typeof checkInDate !== 'string' || !dateRegex.test(checkInDate))) {
        errors.push(`Invalid checkInDate format: '${checkInDate}', expected YYYY-MM-DD or null.`);
      }
      if (checkOutDate !== null && (typeof checkOutDate !== 'string' || !dateRegex.test(checkOutDate))) {
        errors.push(`Invalid checkOutDate format: '${checkOutDate}', expected YYYY-MM-DD or null.`);
      }
      if (checkInDate && checkOutDate) {
        if (new Date(checkOutDate) <= new Date(checkInDate)) {
          errors.push(`checkOutDate (${checkOutDate}) must be strictly after checkInDate (${checkInDate}).`);
        }
      }
      if (!VALID_CERTAINTIES.has(ti.dates.certainty as RequirementCertainty)) {
        errors.push(`Invalid dates.certainty: '${ti.dates.certainty}'`);
      }
    }

    // Family Composition
    if (!ti.familyComposition || typeof ti.familyComposition !== 'object') {
      errors.push('travelIntent.familyComposition must be an object.');
    } else {
      const fc = ti.familyComposition;
      if (fc.adultsCount !== null && (typeof fc.adultsCount !== 'number' || fc.adultsCount < 0)) {
        errors.push('familyComposition.adultsCount must be a non-negative number or null.');
      }
      if (fc.childrenCount !== null && (typeof fc.childrenCount !== 'number' || fc.childrenCount < 0)) {
        errors.push('familyComposition.childrenCount must be a non-negative number or null.');
      }
      if (fc.infantsCount !== null && (typeof fc.infantsCount !== 'number' || fc.infantsCount < 0)) {
        errors.push('familyComposition.infantsCount must be a non-negative number or null.');
      }
      if (!Array.isArray(fc.kidsAges)) {
        errors.push('familyComposition.kidsAges must be an array.');
      }
      if (!fc.ageBands || typeof fc.ageBands !== 'object') {
        errors.push('familyComposition.ageBands must be an object.');
      }
      if (!VALID_CERTAINTIES.has(fc.certainty as RequirementCertainty)) {
        errors.push(`Invalid familyComposition.certainty: '${fc.certainty}'`);
      }
    }

    // Budget
    if (!ti.budget || typeof ti.budget !== 'object') {
      errors.push('travelIntent.budget must be an object.');
    } else {
      const b = ti.budget;
      if (b.minBudget !== null && (typeof b.minBudget !== 'number' || b.minBudget < 0)) {
        errors.push('budget.minBudget must be non-negative number or null.');
      }
      if (b.maxBudget !== null && (typeof b.maxBudget !== 'number' || b.maxBudget < 0)) {
        errors.push('budget.maxBudget must be non-negative number or null.');
      }
      if (b.minBudget !== null && b.maxBudget !== null && b.minBudget > b.maxBudget) {
        errors.push(`budget.minBudget (${b.minBudget}) cannot exceed maxBudget (${b.maxBudget}).`);
      }
      if (!VALID_CERTAINTIES.has(b.certainty as RequirementCertainty)) {
        errors.push(`Invalid budget.certainty: '${b.certainty}'`);
      }
    }

    // Kitchen
    if (!ti.kitchen || typeof ti.kitchen !== 'object') {
      errors.push('travelIntent.kitchen must be an object.');
    } else {
      const validTypes = new Set(['FULL_KITCHEN', 'KITCHENETTE', 'MICROWAVE_ONLY', 'MINI_FRIDGE_ONLY', 'REFRIGERATOR', 'ANY_COOKING', 'NONE', 'UNKNOWN']);
      if (!validTypes.has(ti.kitchen.type)) {
        errors.push(`Invalid kitchen.type: '${ti.kitchen.type}'`);
      }
      if (!VALID_PRIORITIES.has(ti.kitchen.priority)) {
        errors.push(`Invalid kitchen.priority: '${ti.kitchen.priority}'`);
      }
      if (!VALID_CERTAINTIES.has(ti.kitchen.certainty)) {
        errors.push(`Invalid kitchen.certainty: '${ti.kitchen.certainty}'`);
      }
    }

    // Laundry
    if (!ti.laundry || typeof ti.laundry !== 'object') {
      errors.push('travelIntent.laundry must be an object.');
    } else {
      const validTypes = new Set(['IN_SUITE_WASHER_DRYER', 'IN_ROOM_LAUNDRY', 'SHARED_GUEST_LAUNDRY', 'LAUNDRY_SERVICE', 'DRY_CLEANING', 'ANY_LAUNDRY', 'NONE', 'UNKNOWN']);
      if (!validTypes.has(ti.laundry.type)) {
        errors.push(`Invalid laundry.type: '${ti.laundry.type}'`);
      }
      if (!VALID_PRIORITIES.has(ti.laundry.priority)) {
        errors.push(`Invalid laundry.priority: '${ti.laundry.priority}'`);
      }
      if (!VALID_CERTAINTIES.has(ti.laundry.certainty)) {
        errors.push(`Invalid laundry.certainty: '${ti.laundry.certainty}'`);
      }
    }

    // Kids Facilities
    if (!ti.kidsFacilities || typeof ti.kidsFacilities !== 'object') {
      errors.push('travelIntent.kidsFacilities must be an object.');
    }

    // Infant Care
    if (!ti.infantCare || typeof ti.infantCare !== 'object') {
      errors.push('travelIntent.infantCare must be an object.');
    }

    // Accessibility
    if (!ti.accessibility || typeof ti.accessibility !== 'object') {
      errors.push('travelIntent.accessibility must be an object.');
    }

    // Dining
    if (!ti.dining || typeof ti.dining !== 'object') {
      errors.push('travelIntent.dining must be an object.');
    }

    // Transportation
    if (!ti.transportation || typeof ti.transportation !== 'object') {
      errors.push('travelIntent.transportation must be an object.');
    }
  }

  // 5. Requirements Registry
  if (!obj.requirementsRegistry || typeof obj.requirementsRegistry !== 'object') {
    errors.push('Missing or invalid requirementsRegistry section.');
  } else {
    for (const [id, req] of Object.entries(obj.requirementsRegistry)) {
      if (!req || typeof req !== 'object') {
        errors.push(`Requirement item '${id}' must be an object.`);
        continue;
      }
      if (!req.requirementId || !req.attributeKey) {
        errors.push(`Requirement item '${id}' missing requirementId or attributeKey.`);
      }
      if (!VALID_PRIORITIES.has(req.priority)) {
        errors.push(`Requirement item '${id}' has invalid priority: '${req.priority}'.`);
      }
      if (!VALID_CERTAINTIES.has(req.certainty)) {
        errors.push(`Requirement item '${id}' has invalid certainty: '${req.certainty}'.`);
      }
    }
  }

  // 6. Missing Information
  if (!obj.missingInformation || typeof obj.missingInformation !== 'object') {
    errors.push('Missing or invalid missingInformation section.');
  } else {
    if (!Array.isArray(obj.missingInformation.items)) {
      errors.push('missingInformation.items must be an array.');
    } else {
      for (const item of obj.missingInformation.items) {
        if (!item.field || !VALID_MISSING_CATEGORIES.has(item.category)) {
          errors.push(`Invalid missing information item: ${JSON.stringify(item)}`);
        }
      }
    }
  }

  // 7. Search Authorization
  if (!obj.searchAuthorization || typeof obj.searchAuthorization !== 'object') {
    errors.push('Missing or invalid searchAuthorization section.');
  } else {
    if (typeof obj.searchAuthorization.isSearchAuthorized !== 'boolean') {
      errors.push('searchAuthorization.isSearchAuthorized must be boolean.');
    }
    const validScopes = new Set(['DESTINATION_DISCOVERY', 'TARGETED_HOTEL_SEARCH', 'EVIDENCE_RETRIEVAL', 'NONE']);
    if (!validScopes.has(obj.searchAuthorization.retrievalScope)) {
      errors.push(`Invalid searchAuthorization.retrievalScope: '${obj.searchAuthorization.retrievalScope}'`);
    }
  }

  // 8. Context Metadata
  if (!obj.contextMetadata || typeof obj.contextMetadata !== 'object') {
    errors.push('Missing or invalid contextMetadata section.');
  } else {
    if (typeof obj.contextMetadata.contextVersion !== 'number' || obj.contextMetadata.contextVersion < 1) {
      errors.push('contextMetadata.contextVersion must be a positive integer.');
    }
    if (!Array.isArray(obj.contextMetadata.activeRequirementIds)) {
      errors.push('contextMetadata.activeRequirementIds must be an array.');
    }
    if (!Array.isArray(obj.contextMetadata.supersededRequirementIds)) {
      errors.push('contextMetadata.supersededRequirementIds must be an array.');
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    validatedData: errors.length === 0 ? (data as StructuredTravelRequirementOutput) : undefined,
  };
}
