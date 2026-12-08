/**
 * HappyTraveler — Canonical Conversation State & Requirement Lifecycle Engine
 * Module: Types & Data Models
 *
 * Implements Section 3, Section 4, Section 5, Section 7, and Section 8.
 */

export type RequirementPriority =
  | 'MUST_HAVE'
  | 'PREFERRED'
  | 'INFORMATIONAL'
  | 'UNDECIDED';

export type RequirementProvenance =
  | 'EXPLICIT'
  | 'INFERRED'
  | 'UNKNOWN';

export type RequirementStatus =
  | 'DETECTED'
  | 'PENDING_CONFIRMATION'
  | 'ACTIVE'
  | 'REMOVED'
  | 'CONFLICTED';

export type RequirementTransitionEvent =
  | 'DETECTED'
  | 'CONFIRMED'
  | 'VALUE_CHANGED'
  | 'PRIORITY_CHANGED'
  | 'REMOVED'
  | 'RE_ADDED'
  | 'CONFLICT_DETECTED'
  | 'CONFLICT_RESOLVED';

export type ContextChangeType =
  | 'NEW_INFORMATION'
  | 'EXISTING_INFORMATION'
  | 'FOLLOW_UP_ANSWER'
  | 'CORRECTION'
  | 'ADDITION'
  | 'REMOVAL'
  | 'CONTRADICTION';

export type TravelOperation =
  | 'GENERAL_TRAVEL_QUESTION'
  | 'DESTINATION_DISCOVERY'
  | 'HOTEL_DISCOVERY'
  | 'HOTEL_INFORMATION'
  | 'HOTEL_COMPARISON'
  | 'LIVE_AVAILABILITY';

export type ReadinessStatus =
  | 'READY'
  | 'NEEDS_CLARIFICATION'
  | 'INSUFFICIENT_INPUT'
  | 'CONFLICTED'
  | 'UNSUPPORTED_OPERATION';

export type ClarificationStatus =
  | 'PENDING'
  | 'ANSWERED'
  | 'ABANDONED';

/**
 * Standard requirement fields recognized by the travel domain.
 */
export type RequirementField =
  | 'destination'
  | 'dates'
  | 'adults_count'
  | 'children_count'
  | 'kids_ages'
  | 'budget'
  | 'room_type'
  | 'connecting_rooms'
  | 'kitchen'
  | 'laundry'
  | 'pool'
  | 'parking'
  | 'kids_club'
  | 'infant_care'
  | 'accessibility'
  | 'pet_friendly'
  | 'beachfront'
  | 'comparison_targets'
  | string;

/**
 * Individual requirement entity following the Section 3 data model.
 */
export interface TravelRequirement {
  requirement_id: string;
  field: RequirementField;
  value: any;
  priority: RequirementPriority;
  status: RequirementStatus;
  provenance: RequirementProvenance;
  confidence: number; // 0.0 to 1.0
  source_message_id: string | null;
  created_at: string; // ISO 8601
  updated_at: string; // ISO 8601
  confirmed_at: string | null; // ISO 8601
  removed_at: string | null; // ISO 8601 (tombstone marker)
  supersedes_requirement_id: string | null;
  conflict_with_id?: string | null;
  /** Incoming value retained separately while a field is conflicted. */
  conflicting_value?: any;
  conflicting_budget_metadata?: {
    amount: number;
    currency: string;
    scope: 'TOTAL_STAY' | 'PER_NIGHT' | 'UNSPECIFIED';
  };
  notes?: string;
  budget_metadata?: {
    amount: number;
    currency: string;
    scope: 'TOTAL_STAY' | 'PER_NIGHT' | 'UNSPECIFIED';
  };
}

/**
 * Durable log entry for a lifecycle transition event.
 */
export interface RequirementLifecycleEvent {
  event_id: string;
  requirement_id: string;
  field: RequirementField;
  event: RequirementTransitionEvent;
  previous_status?: RequirementStatus;
  new_status: RequirementStatus;
  previous_value?: any;
  new_value?: any;
  previous_priority?: RequirementPriority;
  new_priority?: RequirementPriority;
  reason: string;
  source_message_id: string | null;
  occurred_at: string; // ISO 8601
}

/**
 * Per-field clarification tracker following Section 8.
 */
export type ClarificationResponseType =
  | 'ANSWER'
  | 'UNCERTAIN'
  | 'SKIPPED'
  | 'FLEXIBLE'
  | 'LOW_CONFIDENCE';

export interface FieldClarificationRecord {
  field: RequirementField;
  reason: string;
  ask_count: number;
  previous_question: string | null;
  previous_customer_response: string | null;
  status: ClarificationStatus;
  created_at: string;
  updated_at: string;
  /** Stable identity for the currently pending question. */
  question_id?: string;
  /** Operation whose readiness check required this clarification. */
  operation?: string;
  /** Conversation turn when the latest question was emitted. */
  last_asked_turn?: number;
  /** Classification of the latest response, used for safe re-asking. */
  last_response_type?: ClarificationResponseType;
  resolved_at?: string | null;
  response_message_id?: string | null;
}

/**
 * Result of evaluating operational readiness following Section 7.
 */
export interface OperationReadinessResult {
  operation: string;
  status: ReadinessStatus;
  missing_mandatory_fields: RequirementField[];
  missing_recommended_fields: RequirementField[];
  conflicted_fields: RequirementField[];
  clarification_needed?: {
    field: RequirementField;
    suggested_question: string;
    reason: string;
  };
  can_proceed: boolean;
}

/**
 * Root canonical conversation state object persisted with versioning.
 */
export interface CanonicalNightlyBudget {
  amount: number;
  currency: string;
  scope: 'PER_NIGHT';
  is_derived: boolean;
  source: 'calculated_average' | 'user_explicit';
}

export type ProgressEvent =
  | 'INFORMATION_ADDED'
  | 'INFORMATION_CORRECTED'
  | 'INTENT_CLARIFIED'
  | 'REQUIREMENT_UPDATED'
  | 'OPERATION_COMPLETED'
  | 'DIRECTION_CHANGED'
  | 'NO_MEANINGFUL_PROGRESS';

export interface ConversationProgressState {
  event: ProgressEvent;
  status: 'PROGRESSING' | 'STALLED' | 'COMPLETED';
  consecutive_no_progress_turns: number;
  last_meaningful_turn_at?: string;
}

export interface LoopControlState {
  last_execution_signature?: string;
  last_question_asked?: string;
  recent_questions?: string[];
  tool_calls_this_turn?: number;
  orchestration_depth?: number;
}

export interface CanonicalConversationState {
  version: number;
  session_id: string;
  active_requirements: Record<string, TravelRequirement>; // keyed by requirement_id
  nightly_budget?: CanonicalNightlyBudget | null;
  removed_requirements: Record<string, TravelRequirement>; // tombstones keyed by requirement_id
  lifecycle_events: RequirementLifecycleEvent[];
  clarifications: Record<string, FieldClarificationRecord>; // keyed by field
  last_operation?: TravelOperation;
  last_readiness?: Record<TravelOperation, OperationReadinessResult>;
  readiness?: OperationReadinessResult;
  conversation_progress?: ConversationProgressState;
  loop_control?: LoopControlState;
  last_updated_at: string;
  turn_count: number;
  schema_version?: number; // Explicit JSONB versioning (defaults to 1)
  raw_context?: any; // Preserves complete Phase 2 structured entity metadata across DB round-trips
  suppress_saved_profile?: boolean; // Persists new-trip / no-saved-profile isolation across turns
}
