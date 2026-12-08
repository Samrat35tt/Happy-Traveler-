/**
 * HappyTraveler — Phase 5: Specialist Engine Orchestration
 * Module: Execution Planner
 *
 * Determines which of the 5 specialist engines are required for the
 * authorized BlueprintDecisionAction so unnecessary engines are never invoked.
 */

import { BlueprintDecisionAction } from './execution-permission';

export type SpecialistEngineId =
  | 'TravelerUnderstandingEngine'
  | 'PersonalizationContextEngine'
  | 'HotelIntelligenceEngine'
  | 'DeterministicEligibilityEngine'
  | 'RecommendationMatchingEngine';

export interface ExecutionPlan {
  action: BlueprintDecisionAction;
  authorized: boolean;
  engines_to_invoke: SpecialistEngineId[];
  requires_evidence_verification: boolean;
  reason: string;
}

export function buildSpecialistExecutionPlan(input: {
  action: BlueprintDecisionAction;
  authorized: boolean;
  reason: string;
}): ExecutionPlan {
  const { action, authorized, reason } = input;

  if (!authorized) {
    return {
      action,
      authorized: false,
      engines_to_invoke: [],
      requires_evidence_verification: false,
      reason,
    };
  }

  switch (action) {
    case 'SEARCH_DATABASE':
      return {
        action,
        authorized: true,
        engines_to_invoke: [
          'TravelerUnderstandingEngine',
          'PersonalizationContextEngine',
          'HotelIntelligenceEngine',
          'DeterministicEligibilityEngine',
          'RecommendationMatchingEngine',
        ],
        requires_evidence_verification: true,
        reason,
      };
    case 'COMPARE_RESULTS':
      return {
        action,
        authorized: true,
        engines_to_invoke: [
          'HotelIntelligenceEngine',
          'DeterministicEligibilityEngine',
          'RecommendationMatchingEngine',
        ],
        requires_evidence_verification: true,
        reason,
      };
    case 'VERIFY_REQUIREMENT':
      return {
        action,
        authorized: true,
        engines_to_invoke: [
          'TravelerUnderstandingEngine',
          'HotelIntelligenceEngine',
          'DeterministicEligibilityEngine',
        ],
        requires_evidence_verification: true,
        reason,
      };
    case 'RETRIEVE_INFORMATION':
      return {
        action,
        authorized: true,
        engines_to_invoke: ['HotelIntelligenceEngine'],
        requires_evidence_verification: true,
        reason,
      };
    case 'UPDATE_PROFILE':
      return {
        action,
        authorized: true,
        engines_to_invoke: [
          'TravelerUnderstandingEngine',
          'PersonalizationContextEngine',
        ],
        requires_evidence_verification: false,
        reason,
      };
    case 'UPDATE_CONTEXT':
    case 'HANDLE_CORRECTION':
      return {
        action,
        authorized: true,
        engines_to_invoke: ['PersonalizationContextEngine'],
        requires_evidence_verification: false,
        reason,
      };
    case 'ANSWER_DIRECTLY':
    case 'ASK_CLARIFICATION':
    case 'CONFIRM_INTERPRETATION':
    case 'RECOVER_CONVERSATION':
    case 'HANDOFF_OR_PAUSE':
    default:
      return {
        action,
        authorized: action === 'ANSWER_DIRECTLY',
        engines_to_invoke: [],
        requires_evidence_verification: false,
        reason,
      };
  }
}
