/**
 * HappyTraveler — Canonical Conversation State & Requirement Lifecycle Engine
 * Module: Clarification Manager
 *
 * Tracks field-scoped clarification questions, links answers to the active
 * question, and prevents repeated or irrelevant clarification loops.
 */

import {
  CanonicalConversationState,
  ClarificationResponseType,
  FieldClarificationRecord,
  OperationReadinessResult,
  RequirementField,
} from './types';

export interface RecordQuestionInput {
  field: RequirementField;
  question: string;
  reason: string;
  operation?: string;
}

export interface RecordCustomerResponseInput {
  field: RequirementField;
  response: string;
  isResolved: boolean;
  questionId?: string;
  responseType?: ClarificationResponseType;
  sourceMessageId?: string | null;
}

export interface RecordQuestionResult {
  updatedState: CanonicalConversationState;
  shouldAsk: boolean;
  prompt?: string;
  questionId?: string;
  alternativeNextStep?: string;
}

export type ClarificationResponseClassification = ClarificationResponseType;

const MAX_ASKS_PER_ISSUE = 2;

export function classifyClarificationResponse(text: string): ClarificationResponseClassification {
  const lower = (text || '').toLowerCase().trim();
  if (!lower) return 'UNCERTAIN';

  if (/\b(?:skip|pass|later|rather\s+not|prefer\s+not|don't\s+want\s+to\s+answer|do\s+not\s+want\s+to\s+answer)\b|(?:এটা\s+বাদ|বাদ\s+দিন|পরে\s+বলব|বলতে\s+চাই\s+না)/i.test(lower)) {
    return 'SKIPPED';
  }
  if (/\b(?:flexible|no\s+preference|doesn't\s+matter|does\s+not\s+matter|any|either|whatever|open\s+to\s+anything)\b|(?:যেকোনো?|কোনো\s+পছন্দ\s+নেই|যা\s+খুশি|সবই\s+চলবে)/i.test(lower)) {
    return 'FLEXIBLE';
  }
  if (/\b(?:i\s+don't\s+know|i\s+do\s+not\s+know|not\s+sure|no\s+idea|unsure|haven't\s+decided|have\s+not\s+decided|don't\s+know\s+yet)\b|(?:জানি\s+না|নিশ্চিত\s+নই|এখনো\s+ঠিক\s+করিনি)/i.test(lower)) {
    return 'UNCERTAIN';
  }
  return 'ANSWER';
}

/**
 * Backwards-compatible predicate used by older callers.
 */
export function isUncertainOrSkipResponse(text: string): boolean {
  return classifyClarificationResponse(text) !== 'ANSWER';
}

function fieldLabel(field: RequirementField): string {
  return String(field).replace(/_/g, ' ');
}

function reminderForField(field: RequirementField): string {
  switch (field) {
    case 'destination':
      return 'You can share a city whenever you are ready, or ask me to help explore destinations first.';
    case 'comparison_targets':
      return 'You can name another hotel whenever you are ready; I can also summarize the hotel you already mentioned.';
    case 'dates':
      return 'We can keep dates flexible for general discovery. Exact availability and live pricing will need dates later.';
    default:
      return `I’ll keep ${fieldLabel(field)} open for now. You can add it whenever it becomes important.`;
  }
}

function alternativeAfterAbandonment(field: RequirementField, operation?: string): string {
  switch (field) {
    case 'destination':
      return 'No problem — I’ll leave the destination open. We can explore destination ideas first, then narrow down hotels.';
    case 'comparison_targets':
      return 'No problem — I’ll pause the comparison until you choose another hotel. I can still summarize the hotel you mentioned.';
    case 'dates':
      return 'No problem — I’ll keep dates flexible for general discovery. Exact availability and live pricing can be checked when you have dates.';
    case 'adults_count':
    case 'children_count':
      return 'No problem — I won’t apply a strict occupancy filter yet. Share the party size whenever you’re ready.';
    default:
      return operation
        ? `No problem — I’ll leave ${fieldLabel(field)} flexible for this ${operation.replace(/_/g, ' ').toLowerCase()}.`
        : `No problem — I’ll leave ${fieldLabel(field)} flexible for now.`;
  }
}

function rephraseQuestion(field: RequirementField, question: string): string {
  switch (field) {
    case 'destination':
      return 'Just to narrow things down, which city or destination should I use?';
    case 'comparison_targets':
      return 'Which other hotel should I include alongside the first one?';
    case 'dates':
      return 'Could you share the check-in and check-out dates, even if they are approximate?';
    case 'adults_count':
      return 'To make sure the room details are right, how many adults will be staying?';
    default:
      return `I may have missed that — could you confirm your ${fieldLabel(field)}? ${question}`;
  }
}

/**
 * Records an outgoing clarification question.
 *
 * The same pending issue is never emitted twice without a meaningful customer
 * response. One rephrased retry is allowed after uncertainty/low confidence;
 * after two actual asks the issue is abandoned with a useful next step.
 */
export function recordClarificationQuestion(
  state: CanonicalConversationState,
  input: RecordQuestionInput
): RecordQuestionResult {
  const now = new Date().toISOString();
  const existing = state.clarifications[input.field];
  const operation = input.operation || existing?.operation;
  const sameIssue = Boolean(
    existing &&
    existing.reason === input.reason &&
    (existing.operation || undefined) === (operation || undefined)
  );

  if (existing?.status === 'ABANDONED' && sameIssue) {
    return {
      updatedState: state,
      shouldAsk: false,
      alternativeNextStep: alternativeAfterAbandonment(input.field, operation),
    };
  }

  if (existing?.status === 'PENDING' && sameIssue) {
    const needsRephrase = existing.last_response_type === 'UNCERTAIN' ||
      existing.last_response_type === 'LOW_CONFIDENCE';

    if (!needsRephrase && existing.previous_question === input.question) {
      return {
        updatedState: state,
        shouldAsk: false,
        alternativeNextStep: reminderForField(input.field),
      };
    }

    if (existing.ask_count >= MAX_ASKS_PER_ISSUE) {
      const nextClarifications = {
        ...state.clarifications,
        [input.field]: { ...existing, status: 'ABANDONED' as const, updated_at: now },
      };
      return {
        updatedState: { ...state, clarifications: nextClarifications, last_updated_at: now },
        shouldAsk: false,
        alternativeNextStep: alternativeAfterAbandonment(input.field, operation),
      };
    }
  }

  const askCount = sameIssue && existing?.status === 'PENDING'
    ? existing.ask_count + 1
    : 1;
  const prompt = sameIssue && existing?.status === 'PENDING' &&
    (existing.last_response_type === 'UNCERTAIN' || existing.last_response_type === 'LOW_CONFIDENCE')
      ? rephraseQuestion(input.field, input.question)
      : input.question;
  const questionId = `clarification:${String(input.field)}:${state.turn_count}:${askCount}`;

  const record: FieldClarificationRecord = {
    field: input.field,
    reason: input.reason,
    ask_count: askCount,
    previous_question: prompt,
    previous_customer_response: existing?.previous_customer_response || null,
    status: 'PENDING',
    created_at: sameIssue && existing ? existing.created_at : now,
    updated_at: now,
    question_id: questionId,
    operation,
    last_asked_turn: state.turn_count,
    last_response_type: undefined,
    resolved_at: null,
    response_message_id: null,
  };

  return {
    updatedState: {
      ...state,
      clarifications: { ...state.clarifications, [input.field]: record },
      last_updated_at: now,
    },
    shouldAsk: true,
    prompt,
    questionId,
  };
}

/**
 * Records a response only against the currently pending question. A stale
 * question ID cannot resolve a newer clarification for the same field.
 */
export function recordClarificationResponse(
  state: CanonicalConversationState,
  input: RecordCustomerResponseInput
): CanonicalConversationState {
  const now = new Date().toISOString();
  const existing = state.clarifications[input.field];
  if (!existing || existing.status !== 'PENDING') return state;
  // Require the active question ID whenever one exists; omission must not bypass stale-response protection.
  if (existing.question_id && input.questionId !== existing.question_id) return state;

  const responseType = input.responseType || classifyClarificationResponse(input.response);
  let status: FieldClarificationRecord['status'] = 'PENDING';
  let resolvedAt: string | null = null;

  if (input.isResolved && responseType === 'ANSWER') {
    status = 'ANSWERED';
    resolvedAt = now;
  } else if (responseType === 'SKIPPED' || responseType === 'FLEXIBLE') {
    status = 'ABANDONED';
  } else if (responseType === 'UNCERTAIN' && existing.ask_count >= MAX_ASKS_PER_ISSUE) {
    status = 'ABANDONED';
  }

  const nextClarifications = {
    ...state.clarifications,
    [input.field]: {
      ...existing,
      previous_customer_response: input.response,
      last_response_type: responseType,
      response_message_id: input.sourceMessageId || null,
      status,
      resolved_at: resolvedAt,
      updated_at: now,
    },
  };

  return {
    ...state,
    clarifications: nextClarifications,
    last_updated_at: now,
  };
}

/**
 * Applies clarification response/question lifecycle to an already-computed
 * operation readiness result. Used by both the canonical engine and the
 * Phase 2 API adapter path, so persisted API turns do not bypass tracking.
 */
export function manageClarificationForReadiness(
  state: CanonicalConversationState,
  input: {
    userMessage: string;
    readiness: OperationReadinessResult;
    operation?: string;
    sourceMessageId?: string | null;
    signals?: Array<{
      field: RequirementField;
      changeType: string;
      provenance: string;
      confidence: number;
    }>;
  }
): { updatedState: CanonicalConversationState; clarificationPrompt?: string } {
  let nextState = state;
  const signals = input.signals || [];
  const responseType = classifyClarificationResponse(input.userMessage);
  const pendingEntries = Object.entries(nextState.clarifications)
    .filter(([, clarification]) => clarification.status === 'PENDING')
    .sort(([, left], [, right]) => (right.last_asked_turn ?? 0) - (left.last_asked_turn ?? 0));
  const latestPendingField = pendingEntries[0]?.[0];

  for (const [field, clarification] of pendingEntries) {
    const matchingSignal = signals.find((signal) =>
      signal.field === field &&
      signal.changeType !== 'CONTRADICTION' &&
      signal.provenance === 'EXPLICIT' &&
      signal.confidence >= 0.8
    );

    const stillRequired = input.readiness.missing_mandatory_fields.includes(field) ||
      input.readiness.conflicted_fields.includes(field);

    if (matchingSignal && !stillRequired) {
      nextState = recordClarificationResponse(nextState, {
        field,
        response: input.userMessage,
        isResolved: true,
        questionId: clarification.question_id,
        sourceMessageId: input.sourceMessageId,
        responseType: 'ANSWER',
      });
    } else if (matchingSignal && stillRequired) {
      nextState = recordClarificationResponse(nextState, {
        field,
        response: input.userMessage,
        isResolved: false,
        questionId: clarification.question_id,
        sourceMessageId: input.sourceMessageId,
        responseType: 'LOW_CONFIDENCE',
      });
    } else if (
      field === latestPendingField &&
      signals.length === 0 &&
      (responseType === 'UNCERTAIN' || responseType === 'SKIPPED' || responseType === 'FLEXIBLE')
    ) {
      nextState = recordClarificationResponse(nextState, {
        field,
        response: input.userMessage,
        isResolved: false,
        questionId: clarification.question_id,
        sourceMessageId: input.sourceMessageId,
        responseType,
      });
    } else if (signals.some((signal) => signal.field === field && signal.confidence < 0.8)) {
      nextState = recordClarificationResponse(nextState, {
        field,
        response: input.userMessage,
        isResolved: false,
        questionId: clarification.question_id,
        sourceMessageId: input.sourceMessageId,
        responseType: 'LOW_CONFIDENCE',
      });
    }
  }

  const needsClarification = ['INSUFFICIENT_INPUT', 'CONFLICTED', 'NEEDS_CLARIFICATION'].includes(input.readiness.status);
  const needed = input.readiness.clarification_needed;
  if (!needsClarification || !needed) {
    return { updatedState: nextState };
  }

  const result = recordClarificationQuestion(nextState, {
    field: needed.field,
    question: needed.suggested_question,
    reason: needed.reason,
    operation: input.operation || input.readiness.operation,
  });
  nextState = result.updatedState;

  return {
    updatedState: nextState,
    clarificationPrompt: result.prompt || result.alternativeNextStep,
  };
}
