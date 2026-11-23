import {
  SearchAuthorizationOutcome,
  InputCategory,
  Phase6Intent,
  StructuredTravelRequirementOutput,
} from './types';

export interface AuthorizerInput {
  messageType: InputCategory;
  intent: Phase6Intent;
  travelIntent: StructuredTravelRequirementOutput['travelIntent'];
  hasCriticalMissing: boolean;
  clarificationRequired?: boolean;
  clarificationPrompt?: string;
  isDestinationCleared?: boolean;
  unresolvedConflict?: boolean;
  isExplicitSearchAuthorized?: boolean;
}

/**
 * Deterministic Search Authorization Engine.
 * Enforces Section 14: Only authorized searches proceed to database retrieval.
 */
export function evaluateSearchAuthorization(input: AuthorizerInput): SearchAuthorizationOutcome {
  const {
    messageType,
    intent,
    travelIntent,
    hasCriticalMissing,
    clarificationRequired,
    clarificationPrompt,
    isDestinationCleared,
    unresolvedConflict,
  } = input;

  // 1. Non-search conversational or inappropriate categories
  const nonSearchCategories: Set<InputCategory> = new Set([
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

  if (nonSearchCategories.has(messageType)) {
    return {
      isSearchAuthorized: false,
      searchBlockReason: `Message category '${messageType}' is conversational or non-retrieval; search not authorized.`,
      requiredDataAvailable: false,
      retrievalScope: 'NONE',
      clarificationRequired: false,
    };
  }

  // 2. Destination cleared / reset
  if (isDestinationCleared) {
    return {
      isSearchAuthorized: false,
      searchBlockReason: 'Destination was explicitly reset/cleared; waiting for new destination.',
      requiredDataAvailable: false,
      retrievalScope: 'NONE',
      clarificationRequired: true,
      clarificationPrompt: 'Which destination would you like to explore next?',
    };
  }

  // 3. Hotel Policy or Evidence Inquiry
  if (intent === 'HOTEL_POLICY_QUERY' || intent === 'HOTEL_INFORMATION_QUERY' || messageType === 'HOTEL_INFORMATION') {
    return {
      isSearchAuthorized: false, // Not a new hotel discovery search!
      searchBlockReason: 'Targeted hotel policy inquiry; routed to evidence retrieval rather than catalog discovery.',
      requiredDataAvailable: true,
      retrievalScope: 'EVIDENCE_RETRIEVAL',
      clarificationRequired: false,
    };
  }

  // 4. Critical Missing Information (e.g. Missing Destination on Hotel Search)
  if (hasCriticalMissing || !travelIntent.destination.resolvedDestination) {
    return {
      isSearchAuthorized: false,
      searchBlockReason: 'Destination is missing; cannot search verified hotel catalog without a specific destination city.',
      requiredDataAvailable: false,
      retrievalScope: 'NONE',
      clarificationRequired: true,
      clarificationPrompt: clarificationPrompt || 'Which city or destination are you and your family planning to visit?',
    };
  }

  // 5. Unresolved Conflict
  if (unresolvedConflict) {
    return {
      isSearchAuthorized: false,
      searchBlockReason: 'Conflicting requirements must be clarified before safe hotel retrieval.',
      requiredDataAvailable: false,
      retrievalScope: 'NONE',
      clarificationRequired: true,
      clarificationPrompt,
    };
  }

  // 6. Explicit Search Gate (Phase 2 Invariant: Context updates, corrections, and recalls never authorize hotel retrieval)
  if (!input.isExplicitSearchAuthorized) {
    return {
      isSearchAuthorized: false,
      searchBlockReason: 'Trip criteria recorded. Awaiting explicit user search instruction before querying inventory.',
      requiredDataAvailable: true,
      retrievalScope: 'NONE',
      clarificationRequired: false,
    };
  }

  // 7. Valid Hotel Search Intent
  // Phase 2 rule: context changes are not search permission. The orchestrator may
  // label a requirement update as FAMILY_COMPOSITION_CHANGE, BUDGET_CHANGE,
  // RETRACTION, CORRECTION, or even FOLLOW_UP_SEARCH for conversational routing.
  // Only the input classifier's explicit HOTEL_SEARCH category authorizes catalog
  // retrieval. This keeps the Review Panel authorization banner aligned with the
  // final execution gate in decision-engine.ts.
  if (messageType === 'HOTEL_SEARCH') {
    return {
      isSearchAuthorized: true,
      requiredDataAvailable: true,
      retrievalScope: 'TARGETED_HOTEL_SEARCH',
      clarificationRequired: Boolean(clarificationRequired),
      clarificationPrompt,
    };
  }

  // Default fallback safe refusal
  return {
    isSearchAuthorized: false,
    searchBlockReason: `Intent '${intent}' does not authorize hotel discovery retrieval.`,
    requiredDataAvailable: false,
    retrievalScope: 'NONE',
    clarificationRequired: false,
  };
}
