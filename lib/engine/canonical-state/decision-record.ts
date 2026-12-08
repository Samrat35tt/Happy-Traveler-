/**
 * HappyTraveler — Phase 6: Response Intelligence
 * Module: Standard Internal Decision Record
 *
 * Produces the structured per-turn decision audit record defined in Section 8
 * of the Conversation Intelligence & Orchestration Engine blueprint.
 */

import { ParsedTripIntent } from '../types';
import { MeaningValidationResult } from './meaning-validator';
import { AmbiguityDetectionResult } from './ambiguity-detector';
import { BlueprintDecisionAction } from './execution-permission';
import { ConversationProgressState, CanonicalConversationState } from './types';
import { SpecialistEngineId } from './execution-planner';

export interface InternalDecisionRecord {
  conversation_id: string;
  turn_id: string;
  timestamp: string;
  input: {
    original_message: string;
    language: string;
  };
  understanding: {
    meaning: string;
    intent: string;
    intent_confidence: number;
  };
  context: {
    destination: string | null;
    travel_dates: string | null;
    adults: number | null;
    children: number | null;
  };
  requirements: Array<{
    field: string;
    priority: string;
    status: string;
  }>;
  validation: {
    meaningful: boolean;
    intent_clear: boolean;
    ambiguous: boolean;
    conflicts: string[];
    missing_information: string[];
  };
  readiness: {
    operation: string;
    status: string;
    reason: string;
  };
  progress: {
    event: string;
    status: string;
    consecutive_no_progress_turns: number;
  };
  decision: {
    action: BlueprintDecisionAction;
    reason: string;
    database_search_allowed: boolean;
  };
  execution: {
    authorized: boolean;
    engines_invoked: SpecialistEngineId[];
  };
}

export function buildInternalDecisionRecord(input: {
  conversationId: string;
  turnId: string;
  originalMessage: string;
  language: string;
  meaning: string;
  intent: string;
  intentConfidence: number;
  parsedIntent: ParsedTripIntent;
  canonicalState?: CanonicalConversationState | null;
  validation: MeaningValidationResult;
  ambiguity: AmbiguityDetectionResult;
  operation: string;
  readinessStatus: string;
  readinessReason: string;
  progress: ConversationProgressState;
  decisionAction: BlueprintDecisionAction;
  decisionReason: string;
  databaseSearchAllowed: boolean;
  authorized: boolean;
  enginesInvoked: SpecialistEngineId[];
}): InternalDecisionRecord {
  const reqs = input.canonicalState?.active_requirements
    ? Object.values(input.canonicalState.active_requirements).map((r) => ({
        field: r.field,
        priority: r.priority,
        status: r.status,
      }))
    : (input.parsedIntent.mandatoryRequirements || []).map((f) => ({
        field: f,
        priority: 'MUST_HAVE',
        status: 'ACTIVE',
      }));

  return {
    conversation_id: input.conversationId,
    turn_id: input.turnId,
    timestamp: new Date().toISOString(),
    input: {
      original_message: input.originalMessage,
      language: input.language,
    },
    understanding: {
      meaning: input.meaning,
      intent: input.intent,
      intent_confidence: input.intentConfidence,
    },
    context: {
      destination: input.parsedIntent.destination ?? null,
      travel_dates: input.parsedIntent.dates ?? null,
      adults: input.parsedIntent.adultsCount ?? null,
      children: input.parsedIntent.childrenCount ?? null,
    },
    requirements: reqs,
    validation: {
      meaningful: input.validation.meaningful,
      intent_clear: input.validation.intent_clear,
      ambiguous: input.ambiguity.ambiguous,
      conflicts: input.ambiguity.conflicts,
      missing_information: input.validation.missing_information,
    },
    readiness: {
      operation: input.operation,
      status: input.readinessStatus,
      reason: input.readinessReason,
    },
    progress: {
      event: input.progress.event,
      status: input.progress.status,
      consecutive_no_progress_turns: input.progress.consecutive_no_progress_turns,
    },
    decision: {
      action: input.decisionAction,
      reason: input.decisionReason,
      database_search_allowed: input.databaseSearchAllowed,
    },
    execution: {
      authorized: input.authorized,
      engines_invoked: input.enginesInvoked,
    },
  };
}
