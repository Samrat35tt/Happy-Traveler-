/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Core Type Definitions & Standardized Contracts
 */

import type { FieldClarificationRecord } from '../engine/canonical-state/types';

export type PrimaryIntent =
  | 'HOTEL_SEARCH'
  | 'HOTEL_INFORMATION'
  | 'HOTEL_COMPARISON'
  | 'AMENITY_QUESTION'
  | 'REQUIREMENT_UPDATE'
  | 'DESTINATION_UPDATE'
  | 'TRAVELER_UPDATE'
  | 'BUDGET_UPDATE'
  | 'CONTEXT_RECALL'
  | 'GENERAL_QUESTION'
  | 'CLARIFICATION_RESPONSE'
  | 'CORRECTION'
  | 'GREETING'
  | 'THANK_YOU'
  | 'UNSAFE_REQUEST';

export type SecondaryIntent = PrimaryIntent;

export type RequirementClassification =
  | 'MUST_HAVE'
  | 'PREFERRED'
  | 'INFORMATIONAL'
  | 'UNDECIDED';

export type RequirementLifecycleState =
  | 'DETECTED'
  | 'CONFIRMED'
  | 'NEEDS_CLARIFICATION'
  | 'UPDATED'
  | 'REMOVED'
  | 'CONTRADICTED';

export type SourceType = 'explicit' | 'inferred' | 'unknown';
export type ConfirmationStatus = 'detected' | 'confirmed' | 'disputed' | 'pending_confirmation';

export interface EntityMetadata<T> {
  value: T;
  source_message_id: string | null;
  source_type: SourceType;
  confidence: number;
  confirmation_status: ConfirmationStatus;
  updated_at: string; // ISO 8601
}

export type AgeBand =
  | 'infant_0_2'
  | 'toddler_2_4'
  | 'child_4_12'
  | 'teen_13_17'
  | 'adult_18_64'
  | 'senior_65_plus'
  | 'unknown';

export interface ChildTravelerSpec {
  age?: number;
  age_band: AgeBand;
  target_ref?: 'younger' | 'older' | 'first' | 'second';
}

export interface StructuredTravelers {
  adults: number;
  children_count: number;
  children: ChildTravelerSpec[];
}

export interface StructuredDates {
  check_in: string; // YYYY-MM-DD or descriptive
  check_out: string;
  duration_nights?: number;
  is_flexible?: boolean;
  is_contradictory?: boolean;
}

export interface StructuredStayDuration {
  nights: number | null;
  days: number | null;
  source: 'user_explicit';
  status: 'CONFIRMED';
}

export interface StructuredNightlyBudget {
  amount: number;
  currency: string;
  scope: 'per_night';
  is_derived: boolean;
  source: 'calculated_average' | 'user_explicit';
}

export interface StructuredBudget {
  amount: number;
  currency: string;
  scope: 'total_stay' | 'per_night' | 'unspecified';
}

export interface DecomposedInformation {
  facts: string[];
  questions: string[];
  requirements: Array<{
    field: string;
    rawText: string;
    classification: RequirementClassification;
  }>;
  preferences: string[];
  corrections: Array<{
    field: string;
    previousValue?: any;
    newValue: any;
    reason?: string;
  }>;
  rejections: string[];
  references: string[];
}

export interface ExtractedRequirementItem {
  id?: string;
  name: string;
  field: string;
  value: any;
  classification: RequirementClassification;
  source_type: SourceType;
  status: RequirementLifecycleState;
  confidence: number;
  source_message_id?: string | null;
  created_at?: string;
  updated_at?: string;
  supersedes_id?: string | null;
  conflict_with_id?: string | null;
}

export type ContextChangeType =
  | 'DESTINATION_ADDED'
  | 'DESTINATION_UPDATED'
  | 'DATES_ADDED'
  | 'DATES_UPDATED'
  | 'TRAVELERS_ADDED'
  | 'TRAVELERS_UPDATED'
  | 'BUDGET_ADDED'
  | 'BUDGET_UPDATED'
  | 'REQUIREMENTS_ADDED'
  | 'REQUIREMENTS_UPDATED'
  | 'REQUIREMENTS_REMOVED'
  | 'NO_CHANGE'
  | 'CONTRADICTION_DETECTED';

export interface ReadinessEvaluation {
  status: 'READY' | 'NEEDS_CLARIFICATION' | 'INSUFFICIENT_INPUT' | 'CONFLICTED';
  missing_mandatory: string[];
  conflicts: string[];
  can_proceed_to_search: boolean;
  clarification_needed?: {
    field: string;
    suggested_question: string;
    reason: string;
  };
}

export interface RequirementHistoryEntry {
  event_id: string;
  field: string;
  event: 'DETECTED' | 'CONFIRMED' | 'VALUE_CHANGED' | 'PRIORITY_CHANGED' | 'REMOVED' | 'CONTRADICTION';
  previous_value?: any;
  new_value?: any;
  previous_priority?: RequirementClassification;
  new_priority?: RequirementClassification;
  occurred_at: string;
  source_message_id?: string | null;
}

export interface CanonicalConversationContext {
  conversation_id: string;
  turn_id: string;
  state_version: number;
  intent: {
    primary: PrimaryIntent;
    secondary: SecondaryIntent[];
    confidence: number;
  };
  context: {
    destination?: EntityMetadata<string>;
    travel_dates?: EntityMetadata<StructuredDates>;
    stay_duration?: EntityMetadata<StructuredStayDuration>;
    travelers?: EntityMetadata<StructuredTravelers>;
    budget?: EntityMetadata<StructuredBudget>;
    nightly_budget?: EntityMetadata<StructuredNightlyBudget>;
    trip_type?: EntityMetadata<string>;
  };
  requirements: ExtractedRequirementItem[];
  decomposed: DecomposedInformation;
  context_changes: ContextChangeType[];
  readiness: ReadinessEvaluation;
  lifecycle_history: RequirementHistoryEntry[];
  /** Canonical Phase 3 clarification state persisted across API turns. */
  clarifications?: Record<string, FieldClarificationRecord>;
  /** When true, saved profile family/preferences must not be re-injected into this trip. */
  suppress_saved_profile?: boolean;
}
