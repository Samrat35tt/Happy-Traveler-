import { createHash } from 'crypto';
import { CanonicalConversationState, ContextChangeType, TravelOperation } from './types';

export type ConversationProgressEvent =
  | 'INFORMATION_ADDED'
  | 'INFORMATION_CORRECTED'
  | 'INTENT_CLARIFIED'
  | 'REQUIREMENT_UPDATED'
  | 'OPERATION_COMPLETED'
  | 'DIRECTION_CHANGED'
  | 'NO_MEANINGFUL_PROGRESS';

export type ConversationRecoveryStage = 'NORMAL' | 'RECOVERING' | 'PAUSE_SUGGESTED';

export interface ConversationProgressState {
  turn_count: number;
  consecutive_no_progress_turns: number;
  last_event: ConversationProgressEvent;
  last_input_fingerprint: string | null;
  repeated_input_count: number;
  recent_input_fingerprints: string[];
  last_progress_at: string | null;
  recovery_stage: ConversationRecoveryStage;
}

const MAX_RECENT_FINGERPRINTS = 8;

function fingerprintMessage(message: string): string {
  const normalized = (message || '').toLowerCase().trim().replace(/\s+/g, ' ');
  return createHash('sha256').update(normalized).digest('hex');
}

function eventForSignals(signals: Array<{ changeType: ContextChangeType }>): ConversationProgressEvent {
  const changes = signals.map((signal) => signal.changeType);
  if (changes.includes('CORRECTION')) return 'INFORMATION_CORRECTED';
  if (changes.includes('FOLLOW_UP_ANSWER')) return 'INTENT_CLARIFIED';
  if (changes.includes('REMOVAL') || changes.includes('ADDITION')) return 'REQUIREMENT_UPDATED';
  if (changes.includes('NEW_INFORMATION')) return 'INFORMATION_ADDED';
  return 'NO_MEANINGFUL_PROGRESS';
}

/**
 * Tracks whether each customer turn moves the active goal forward.
 * This is observational: it never changes requirements or authorizes execution.
 */
export function recordConversationProgress(
  state: CanonicalConversationState,
  input: {
    userMessage: string;
    signals: Array<{ changeType: ContextChangeType }>;
    operation?: TravelOperation;
  }
): CanonicalConversationState {
  const previous = state.progress;
  const fingerprint = fingerprintMessage(input.userMessage);
  const recent = previous?.recent_input_fingerprints || [];
  const repeated = recent.includes(fingerprint);
  let event = eventForSignals(input.signals || []);

  if (
    event === 'NO_MEANINGFUL_PROGRESS' &&
    input.operation &&
    input.operation !== 'GENERAL_TRAVEL_QUESTION' &&
    state.last_operation &&
    input.operation !== state.last_operation
  ) {
    event = 'DIRECTION_CHANGED';
  }

  const isProgress = event !== 'NO_MEANINGFUL_PROGRESS';
  const consecutive = isProgress ? 0 : (previous?.consecutive_no_progress_turns || 0) + 1;
  const repeatedInputCount = repeated
    ? (previous?.repeated_input_count || 0) + 1
    : 0;
  const recoveryStage: ConversationRecoveryStage = consecutive >= 3
    ? 'PAUSE_SUGGESTED'
    : consecutive >= 2
      ? 'RECOVERING'
      : 'NORMAL';
  const now = new Date().toISOString();

  const progress: ConversationProgressState = {
    turn_count: (previous?.turn_count || 0) + 1,
    consecutive_no_progress_turns: consecutive,
    last_event: event,
    last_input_fingerprint: fingerprint,
    repeated_input_count: repeatedInputCount,
    recent_input_fingerprints: [...recent, fingerprint].slice(-MAX_RECENT_FINGERPRINTS),
    last_progress_at: isProgress ? now : (previous?.last_progress_at || null),
    recovery_stage: recoveryStage,
  };

  return {
    ...state,
    progress,
    ...(input.operation ? { last_operation: input.operation } : {}),
    last_updated_at: now,
  };
}
