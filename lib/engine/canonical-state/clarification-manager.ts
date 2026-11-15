/**
 * HappyTraveler — Canonical Conversation State & Requirement Lifecycle Engine
 * Module: Clarification Manager
 *
 * Implements Section 8: Per-field Clarification Tracking & Loop Prevention.
 */

import {
  CanonicalConversationState,
  FieldClarificationRecord,
  RequirementField,
} from './types';

export interface RecordQuestionInput {
  field: RequirementField;
  question: string;
  reason: string;
}

export interface RecordCustomerResponseInput {
  field: RequirementField;
  response: string;
  isResolved: boolean;
}

/**
 * Checks whether user response indicates inability or reluctance to answer
 * (e.g., "I don't know", "Not sure", "Doesn't matter", "Flexible", "Skip").
 */
export function isUncertainOrSkipResponse(text: string): boolean {
  const lower = (text || '').toLowerCase().trim();
  return /\b(?:i\s+don'?t\s+know|not\s+sure|no\s+idea|doesn'?t\s+matter|flexible|any|either|skip|later|anywhere)\b/i.test(lower);
}

/**
 * Records an outgoing clarification question for a specific field.
 * Prevents identical repeated questions and detects question loops.
 */
export function recordClarificationQuestion(
  state: CanonicalConversationState,
  input: RecordQuestionInput
): {
  updatedState: CanonicalConversationState;
  shouldAsk: boolean;
  alternativeNextStep?: string;
} {
  const now = new Date().toISOString();
  const existing = state.clarifications[input.field];
  const nextClarifications = { ...state.clarifications };

  // If already abandoned / dismissed, do NOT trap user in repeated questions
  if (existing && existing.status === 'ABANDONED') {
    return {
      updatedState: state,
      shouldAsk: false,
      alternativeNextStep: `We'll keep ${input.field} open and flexible for now so you can explore recommendations directly.`,
    };
  }

  // Loop prevention: If asked 2 or more times already, mark as ABANDONED and offer reasonable next step
  if (existing && existing.ask_count >= 2) {
    const abandonedRecord: FieldClarificationRecord = {
      ...existing,
      status: 'ABANDONED',
      updated_at: now,
    };
    nextClarifications[input.field] = abandonedRecord;

    return {
      updatedState: {
        ...state,
        clarifications: nextClarifications,
        last_updated_at: now,
      },
      shouldAsk: false,
      alternativeNextStep: `No problem at all! We won't restrict by ${input.field} right now. Let's look at our most popular family resort options first.`,
    };
  }

  const record: FieldClarificationRecord = {
    field: input.field,
    reason: input.reason,
    ask_count: (existing?.ask_count || 0) + 1,
    previous_question: input.question,
    previous_customer_response: existing?.previous_customer_response || null,
    status: 'PENDING',
    created_at: existing?.created_at || now,
    updated_at: now,
  };

  nextClarifications[input.field] = record;

  return {
    updatedState: {
      ...state,
      clarifications: nextClarifications,
      last_updated_at: now,
    },
    shouldAsk: true,
  };
}

/**
 * Records customer response to a pending clarification.
 * If customer expresses uncertainty, avoids infinite questioning loops.
 */
export function recordClarificationResponse(
  state: CanonicalConversationState,
  input: RecordCustomerResponseInput
): CanonicalConversationState {
  const now = new Date().toISOString();
  const existing = state.clarifications[input.field];
  if (!existing) return state;

  const nextClarifications = { ...state.clarifications };
  const isUncertain = isUncertainOrSkipResponse(input.response);

  if (input.isResolved) {
    nextClarifications[input.field] = {
      ...existing,
      previous_customer_response: input.response,
      status: 'ANSWERED',
      updated_at: now,
    };
  } else if (isUncertain && existing.ask_count >= 2) {
    nextClarifications[input.field] = {
      ...existing,
      previous_customer_response: input.response,
      status: 'ABANDONED',
      updated_at: now,
    };
  } else {
    nextClarifications[input.field] = {
      ...existing,
      previous_customer_response: input.response,
      status: 'PENDING',
      updated_at: now,
    };
  }

  return {
    ...state,
    clarifications: nextClarifications,
    last_updated_at: now,
  };
}
