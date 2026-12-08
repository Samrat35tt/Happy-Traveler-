/**
 * HappyTraveler — Phase 4: Progress & Loop Prevention
 * Module: Conversation Progress Intelligence
 *
 * Evaluates meaningful conversation progress after every turn and keeps
 * conversation_progress strictly independent from operation_readiness.
 */

import { Phase6Intent } from '../types';
import {
  CanonicalConversationState,
  ConversationProgressState,
  ProgressEvent,
} from './types';

export interface ProgressEvaluationInput {
  intent: Phase6Intent;
  previousState?: CanonicalConversationState | null;
  contextChanges?: string[];
  operationCompleted?: boolean;
  meaningful?: boolean;
}

export function evaluateConversationProgress(
  input: ProgressEvaluationInput
): ConversationProgressState {
  const {
    intent,
    previousState,
    contextChanges = [],
    operationCompleted = false,
    meaningful = true,
  } = input;

  const prevNoProgress =
    previousState?.conversation_progress?.consecutive_no_progress_turns ?? 0;
  const now = new Date().toISOString();

  let event: ProgressEvent = 'NO_MEANINGFUL_PROGRESS';

  if (operationCompleted) {
    event = 'OPERATION_COMPLETED';
  } else if (
    intent === 'DESTINATION_CHANGE' ||
    contextChanges.includes('NEW_TRIP_RESET')
  ) {
    event = 'DIRECTION_CHANGED';
  } else if (
    intent === 'CORRECTION' ||
    intent === 'BUDGET_CHANGE' ||
    intent === 'DATE_CHANGE' ||
    intent === 'FAMILY_COMPOSITION_CHANGE' ||
    contextChanges.some((c) => /_UPDATED$|_CORRECTED$/i.test(c))
  ) {
    event = 'INFORMATION_CORRECTED';
  } else if (
    intent === 'RETRACTION' ||
    contextChanges.some((c) => /REQUIREMENTS?_(?:ADDED|UPDATED|REMOVED)/i.test(c))
  ) {
    event = 'REQUIREMENT_UPDATED';
  } else if (intent === 'CLARIFICATION_RESPONSE' && meaningful) {
    event = 'INTENT_CLARIFIED';
  } else if (
    meaningful &&
    (contextChanges.length > 0 ||
      intent === 'NEW_TRAVEL_SEARCH' ||
      intent === 'FOLLOW_UP_SEARCH' ||
      intent === 'HOTEL_INFORMATION_QUERY' ||
      intent === 'HOTEL_POLICY_QUERY' ||
      intent === 'RESULT_COMPARISON' ||
      intent === 'GENERAL_TRAVEL_QUESTION')
  ) {
    event = 'INFORMATION_ADDED';
  }

  if (event === 'NO_MEANINGFUL_PROGRESS') {
    const nextNoProgress = prevNoProgress + 1;
    return {
      event,
      status: nextNoProgress >= 2 ? 'STALLED' : 'PROGRESSING',
      consecutive_no_progress_turns: nextNoProgress,
      last_meaningful_turn_at:
        previousState?.conversation_progress?.last_meaningful_turn_at,
    };
  }

  return {
    event,
    status: event === 'OPERATION_COMPLETED' ? 'COMPLETED' : 'PROGRESSING',
    consecutive_no_progress_turns: 0,
    last_meaningful_turn_at: now,
  };
}
