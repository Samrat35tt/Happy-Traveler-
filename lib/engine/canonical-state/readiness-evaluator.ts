/**
 * HappyTraveler — Canonical Conversation State & Requirement Lifecycle Engine
 * Module: Operation-Specific Readiness Evaluator
 *
 * Implements Section 7 and Readiness Evaluation across operations.
 */

import {
  CanonicalConversationState,
  OperationReadinessResult,
  ReadinessStatus,
  RequirementField,
  TravelOperation,
} from './types';
import { getActiveRequirementForField } from './lifecycle-engine';

export interface ReadinessOptions {
  comparisonTargets?: string[];
}

/**
 * Evaluates readiness for a specific operation against the canonical state.
 * Mandatory requirements are NEVER relaxed.
 */
export function evaluateOperationReadiness(
  state: CanonicalConversationState,
  operation: TravelOperation,
  options?: ReadinessOptions
): OperationReadinessResult {
  const activeReqs = Object.values(state?.active_requirements || {});
  const conflictedReqs = activeReqs.filter((r) => r.status === 'CONFLICTED');

  // If ANY requirement in the active set is conflicted, readiness is CONFLICTED
  if (conflictedReqs.length > 0) {
    const conflictedFields = conflictedReqs.map((r) => r.field);
    return {
      operation,
      status: 'CONFLICTED',
      missing_mandatory_fields: [],
      missing_recommended_fields: [],
      conflicted_fields: conflictedFields,
      clarification_needed: {
        field: conflictedFields[0],
        suggested_question: `There appears to be a contradiction in your requirements regarding ${conflictedFields.join(' and ')}. Could you please clarify your preference?`,
        reason: 'Resolving active requirement contradiction',
      },
      can_proceed: false,
    };
  }

  const missingMandatory: RequirementField[] = [];
  const missingRecommended: RequirementField[] = [];

  const destination = getActiveRequirementForField(state, 'destination');
  const adults = getActiveRequirementForField(state, 'adults_count');
  const children = getActiveRequirementForField(state, 'children_count');
  const dates = getActiveRequirementForField(state, 'dates');

  switch (operation) {
    case 'GENERAL_TRAVEL_QUESTION': {
      // General travel questions (e.g., flight advice, child packing, seasonal climate)
      // do not mandate destination or room specs.
      return {
        operation,
        status: 'READY',
        missing_mandatory_fields: [],
        missing_recommended_fields: [],
        conflicted_fields: [],
        can_proceed: true,
      };
    }

    case 'DESTINATION_DISCOVERY': {
      // Destination discovery needs general travel interests or party context,
      // but destination is explicitly what the customer is asking to discover.
      return {
        operation,
        status: 'READY',
        missing_mandatory_fields: [],
        missing_recommended_fields: [],
        conflicted_fields: [],
        can_proceed: true,
      };
    }

    case 'HOTEL_DISCOVERY': {
      // Hotel discovery requires a resolved destination.
      if (!destination || destination.status !== 'ACTIVE' || !destination.value) {
        missingMandatory.push('destination');
      }

      // Recommended: family party size
      if (!adults) {
        missingRecommended.push('adults_count');
      }

      if (missingMandatory.length > 0) {
        return {
          operation,
          status: 'INSUFFICIENT_INPUT',
          missing_mandatory_fields: missingMandatory,
          missing_recommended_fields: missingRecommended,
          conflicted_fields: [],
          clarification_needed: {
            field: 'destination',
            suggested_question: 'Which city or destination are you planning to visit with your family?',
            reason: 'Destination is strictly required to discover and recommend hotels',
          },
          can_proceed: false,
        };
      }

      return {
        operation,
        status: 'READY',
        missing_mandatory_fields: [],
        missing_recommended_fields: missingRecommended,
        conflicted_fields: [],
        can_proceed: true,
      };
    }

    case 'LIVE_AVAILABILITY': {
      // Live availability requires destination, travel dates, and party occupancy.
      if (!destination || destination.status !== 'ACTIVE') missingMandatory.push('destination');
      if (!dates || dates.status !== 'ACTIVE') missingMandatory.push('dates');
      if (!adults || adults.status !== 'ACTIVE') missingMandatory.push('adults_count');

      if (missingMandatory.length > 0) {
        const firstMissing = missingMandatory[0];
        const question =
          firstMissing === 'dates'
            ? 'What dates are you planning to check in and check out?'
            : firstMissing === 'destination'
            ? 'Which destination do you need live availability for?'
            : 'How many adults and children will be staying?';

        return {
          operation,
          status: 'INSUFFICIENT_INPUT',
          missing_mandatory_fields: missingMandatory,
          missing_recommended_fields: missingRecommended,
          conflicted_fields: [],
          clarification_needed: {
            field: firstMissing,
            suggested_question: question,
            reason: `${firstMissing} is required to query live availability rates`,
          },
          can_proceed: false,
        };
      }

      return {
        operation,
        status: 'READY',
        missing_mandatory_fields: [],
        missing_recommended_fields: [],
        conflicted_fields: [],
        can_proceed: true,
      };
    }

    case 'HOTEL_COMPARISON': {
      // Comparison requires at least 2 distinct targets
      const comparisonTargets = options?.comparisonTargets || [];
      const hasEnoughTargets = comparisonTargets.length >= 2;

      if (!hasEnoughTargets) {
        missingMandatory.push('comparison_targets');
        return {
          operation,
          status: 'INSUFFICIENT_INPUT',
          missing_mandatory_fields: ['comparison_targets'],
          missing_recommended_fields: [],
          conflicted_fields: [],
          clarification_needed: {
            field: 'comparison_targets',
            suggested_question: 'Which hotels would you like me to compare side-by-side?',
            reason: 'At least two hotels are required to perform a side-by-side comparison',
          },
          can_proceed: false,
        };
      }

      return {
        operation,
        status: 'READY',
        missing_mandatory_fields: [],
        missing_recommended_fields: [],
        conflicted_fields: [],
        can_proceed: true,
      };
    }

    default:
      return {
        operation,
        status: 'READY',
        missing_mandatory_fields: [],
        missing_recommended_fields: [],
        conflicted_fields: [],
        can_proceed: true,
      };
  }
}
