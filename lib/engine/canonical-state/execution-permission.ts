/**
 * HappyTraveler — Phase 3: Validation & Decision Intelligence
 * Modules 12 & 13: Decision Intelligence & Execution Permission Gate
 *
 * Evaluates validation, ambiguity/contradiction detection, operation readiness,
 * and conversation progress signals to produce one of the 12 standardized
 * blueprint decision outcomes and authorize/block downstream execution.
 */

import { InputCategory, Phase6Intent } from '../types';
import { MeaningValidationResult } from './meaning-validator';
import { AmbiguityDetectionResult } from './ambiguity-detector';
import { OperationReadinessResult } from './types';

export type BlueprintDecisionAction =
  | 'ASK_CLARIFICATION'
  | 'CONFIRM_INTERPRETATION'
  | 'UPDATE_CONTEXT'
  | 'HANDLE_CORRECTION'
  | 'SEARCH_DATABASE'
  | 'RETRIEVE_INFORMATION'
  | 'VERIFY_REQUIREMENT'
  | 'COMPARE_RESULTS'
  | 'UPDATE_PROFILE'
  | 'ANSWER_DIRECTLY'
  | 'RECOVER_CONVERSATION'
  | 'HANDOFF_OR_PAUSE';

export interface ExecutionPermissionInput {
  userMessage: string;
  category: InputCategory;
  intent: Phase6Intent;
  validation: MeaningValidationResult;
  ambiguity: AmbiguityDetectionResult;
  readiness?: OperationReadinessResult | null;
  isExplicitSearchAuthorized: boolean;
  isSearchAuthorized: boolean;
  clarificationAbandoned?: boolean;
  consecutiveNoProgressTurns?: number;
}

export interface ExecutionPermissionResult {
  action: BlueprintDecisionAction;
  authorized: boolean;
  database_search_allowed: boolean;
  reason: string;
  required_engines: string[];
}

const DIRECT_ANSWER_CATEGORIES: Set<InputCategory> = new Set([
  'GREETING',
  'THANK_YOU',
  'GENERAL_QUESTION',
  'CASUAL_CONVERSATION',
  'FEEDBACK',
  'OFF_TOPIC',
  'SEXUAL_OR_INAPPROPRIATE',
  'PERSONAL_INFORMATION_REQUEST',
  'ABUSIVE_OR_HOSTILE',
  'UNSAFE_REQUEST',
]);

export function evaluateExecutionPermission(
  input: ExecutionPermissionInput
): ExecutionPermissionResult {
  const {
    userMessage,
    category,
    intent,
    validation,
    ambiguity,
    readiness,
    isExplicitSearchAuthorized,
    isSearchAuthorized,
    clarificationAbandoned = false,
    consecutiveNoProgressTurns = 0,
  } = input;

  const lower = (userMessage || '').toLowerCase();

  // 1. Loop / Stuck Conversation Escalation
  if (clarificationAbandoned || consecutiveNoProgressTurns >= 3) {
    return {
      action: 'HANDOFF_OR_PAUSE',
      authorized: false,
      database_search_allowed: false,
      reason: 'Conversation reached repeated unresolved clarification limit; pausing unproductive operation.',
      required_engines: [],
    };
  }
  if (consecutiveNoProgressTurns === 2) {
    return {
      action: 'RECOVER_CONVERSATION',
      authorized: false,
      database_search_allowed: false,
      reason: 'Two consecutive turns without meaningful progress; switching to recovery strategy.',
      required_engines: [],
    };
  }

  // 2. Direct Answer / Safe Refusal for non-travel or conversational categories
  if (DIRECT_ANSWER_CATEGORIES.has(category) || (category === 'TRAVEL_INFORMATION' && !isSearchAuthorized)) {
    return {
      action: 'ANSWER_DIRECTLY',
      authorized: true,
      database_search_allowed: false,
      reason: `Category '${category}' can be answered directly without invoking hotel search.`,
      required_engines: [],
    };
  }

  // 3. Unmeaningful / Unclear Message
  if (!validation.meaningful || !validation.intent_clear) {
    return {
      action: 'ASK_CLARIFICATION',
      authorized: false,
      database_search_allowed: false,
      reason: validation.reason,
      required_engines: [],
    };
  }

  // 4. Unresolved Contradictions or Conflicts
  if (ambiguity.conflicts.length > 0 || readiness?.status === 'CONFLICTED') {
    return {
      action: 'ASK_CLARIFICATION',
      authorized: false,
      database_search_allowed: false,
      reason: ambiguity.conflicts[0] || readiness?.clarification_needed?.reason || 'Conflicting requirements detected.',
      required_engines: [],
    };
  }

  // 5. Profile / Saved Preference Update
  if (/\b(?:save|store|remember)\b[^.!?]{0,45}\b(?:preferences?|profile)\b|\bupdate\s+(?:my\s+)?(?:saved\s+)?(?:family\s+)?(?:profile|preferences?)\b/i.test(lower)) {
    return {
      action: 'UPDATE_PROFILE',
      authorized: true,
      database_search_allowed: false,
      reason: 'Customer requested updating saved traveler profile or preferences.',
      required_engines: ['TravelerUnderstandingEngine', 'PersonalizationContextEngine'],
    };
  }

  // 6. Important Ambiguous Interpretation Requiring Confirmation
  if (ambiguity.requires_confirmation && !isExplicitSearchAuthorized) {
    return {
      action: 'CONFIRM_INTERPRETATION',
      authorized: false,
      database_search_allowed: false,
      reason: ambiguity.ambiguity_reasons[0] || 'Important ambiguous interpretation requires customer confirmation.',
      required_engines: [],
    };
  }

  // 7. Targeted Requirement Verification (e.g., "Can my 3-year-old use the kids club?")
  if (
    /\b(?:can\s+(?:my|our)\s+\d+[- ]?year[- ]?old|verify\s+(?:whether|if)|is\s+the\s+kids?\s*club\s+(?:supervised|available))\b/i.test(lower)
  ) {
    return {
      action: 'VERIFY_REQUIREMENT',
      authorized: true,
      database_search_allowed: false,
      reason: 'Targeted requirement/age-restriction verification authorized against hotel evidence.',
      required_engines: ['TravelerUnderstandingEngine', 'HotelIntelligenceEngine', 'DeterministicEligibilityEngine'],
    };
  }

  // 8. Specific Hotel Information / Policy Retrieval
  if (
    intent === 'HOTEL_INFORMATION_QUERY' ||
    intent === 'HOTEL_POLICY_QUERY' ||
    intent === 'TRAVELER_EXPERIENCE_QUERY' ||
    category === 'HOTEL_INFORMATION'
  ) {
    return {
      action: 'RETRIEVE_INFORMATION',
      authorized: true,
      database_search_allowed: false,
      reason: 'Targeted hotel policy/information inquiry authorized for evidence retrieval.',
      required_engines: ['HotelIntelligenceEngine'],
    };
  }

  // 9. Property Comparison
  if (intent === 'RESULT_COMPARISON' || category === 'RESULT_COMPARISON') {
    return {
      action: 'COMPARE_RESULTS',
      authorized: true,
      database_search_allowed: true,
      reason: 'Customer requested side-by-side comparison of candidate properties.',
      required_engines: ['HotelIntelligenceEngine', 'DeterministicEligibilityEngine', 'RecommendationMatchingEngine'],
    };
  }

  // 10. Correction / Retraction without explicit search trigger
  const correctionIntents: Set<Phase6Intent> = new Set([
    'RETRACTION',
    'CORRECTION',
    'DESTINATION_CHANGE',
    'BUDGET_CHANGE',
    'DATE_CHANGE',
    'FAMILY_COMPOSITION_CHANGE',
  ]);
  if (correctionIntents.has(intent) && !isExplicitSearchAuthorized) {
    return {
      action: 'HANDLE_CORRECTION',
      authorized: true,
      database_search_allowed: false,
      reason: 'Customer updated or retracted trip requirements; canonical context updated without premature search.',
      required_engines: ['PersonalizationContextEngine'],
    };
  }

  // 11. Missing Mandatory Information for Search
  if (validation.missing_information.length > 0 || readiness?.status === 'INSUFFICIENT_INPUT') {
    return {
      action: 'ASK_CLARIFICATION',
      authorized: false,
      database_search_allowed: false,
      reason: validation.missing_information.length > 0
        ? `Missing mandatory fields: ${validation.missing_information.join(', ')}.`
        : (readiness?.clarification_needed?.reason || 'Insufficient information to execute operation.'),
      required_engines: [],
    };
  }

  // 12. Authorized Database Search vs Context-Only Update
  if (isSearchAuthorized && isExplicitSearchAuthorized) {
    return {
      action: 'SEARCH_DATABASE',
      authorized: true,
      database_search_allowed: true,
      reason: 'All validation, completeness, and explicit search authorization gates passed.',
      required_engines: [
        'TravelerUnderstandingEngine',
        'PersonalizationContextEngine',
        'HotelIntelligenceEngine',
        'DeterministicEligibilityEngine',
        'RecommendationMatchingEngine',
      ],
    };
  }

  return {
    action: 'UPDATE_CONTEXT',
    authorized: true,
    database_search_allowed: false,
    reason: 'Context updated cleanly; awaiting explicit search request.',
    required_engines: ['PersonalizationContextEngine'],
  };
}
