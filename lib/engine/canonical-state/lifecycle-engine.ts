/**
 * HappyTraveler — Canonical Conversation State & Requirement Lifecycle Engine
 * Module: Lifecycle Engine
 *
 * Implements Section 3, Section 4, Section 5, Section 6, and Safety Invariants.
 */

import crypto from 'crypto';
import {
  CanonicalConversationState,
  TravelRequirement,
  RequirementLifecycleEvent,
  RequirementPriority,
  RequirementStatus,
  RequirementProvenance,
  RequirementTransitionEvent,
  RequirementField,
} from './types';

export function createEmptyCanonicalState(sessionId: string = 'default_session'): CanonicalConversationState {
  const now = new Date().toISOString();
  return {
    version: 0,
    session_id: sessionId,
    active_requirements: {},
    nightly_budget: null,
    removed_requirements: {},
    lifecycle_events: [],
    clarifications: {},
    last_updated_at: now,
    turn_count: 0,
  };
}

export interface TransitionRequirementInput {
  field: RequirementField;
  value: any;
  budget_metadata?: TravelRequirement['budget_metadata'];
  priority?: RequirementPriority;
  provenance: RequirementProvenance;
  confidence?: number;
  source_message_id?: string | null;
  reason: string;
  isCorrection?: boolean;
  isRemoval?: boolean;
  isConfirmation?: boolean;
}

/**
 * Finds the currently active requirement for a field, if any.
 */
export function getActiveRequirementForField(
  state: CanonicalConversationState,
  field: RequirementField
): TravelRequirement | undefined {
  return Object.values(state?.active_requirements || {}).find(
    (req) => req.field === field && (req.status === 'ACTIVE' || req.status === 'DETECTED' || req.status === 'PENDING_CONFIRMATION' || req.status === 'CONFLICTED')
  );
}

/**
 * Finds any removed requirement (tombstone) for a field, if any.
 */
export function getRemovedRequirementForField(
  state: CanonicalConversationState,
  field: RequirementField
): TravelRequirement | undefined {
  const removedValues = state?.removed_requirements
    ? (Array.isArray(state.removed_requirements) ? state.removed_requirements : Object.values(state.removed_requirements))
    : [];
  return removedValues.find(
    (req) => req.field === field && req.status === 'REMOVED'
  );
}

/**
 * Applies a deterministic lifecycle transition to the canonical state.
 * Generates an immutable lifecycle event and updates state atomically.
 */
export function applyRequirementTransition(
  state: CanonicalConversationState,
  input: TransitionRequirementInput
): {
  updatedState: CanonicalConversationState;
  event: RequirementLifecycleEvent;
  requirement: TravelRequirement;
} {
  const now = new Date().toISOString();
  const existingActive = getActiveRequirementForField(state, input.field);
  const existingRemoved = getRemovedRequirementForField(state, input.field);

  // Deep clone state to ensure pure immutability during turn processing
  const nextActive = { ...(state?.active_requirements || {}) };
  const nextRemoved = { ...(state?.removed_requirements || {}) };
  const nextEvents = [...(state?.lifecycle_events || [])];
  const nextClarifications = { ...(state?.clarifications || {}) };

  let eventType: RequirementTransitionEvent;
  let newStatus: RequirementStatus;
  let requirement: TravelRequirement;

  // ─── 1. EXPLICIT REMOVAL ──────────────────────────────────────────────────────
  if (input.isRemoval) {
    eventType = 'REMOVED';
    newStatus = 'REMOVED';

    const reqId = existingActive?.requirement_id || crypto.randomUUID();
    const prevStatus = existingActive?.status || 'ACTIVE';
    const prevValue = existingActive?.value ?? input.value;
    const prevPriority = existingActive?.priority ?? (input.priority || 'MUST_HAVE');

    requirement = {
      requirement_id: reqId,
      field: input.field,
      value: prevValue,
      priority: prevPriority,
      status: 'REMOVED',
      provenance: input.provenance,
      confidence: input.confidence ?? 1.0,
      source_message_id: input.source_message_id || null,
      created_at: existingActive?.created_at || now,
      updated_at: now,
      confirmed_at: existingActive?.confirmed_at || null,
      removed_at: now, // Tombstone marker
      supersedes_requirement_id: existingActive?.supersedes_requirement_id || null,
      notes: input.reason,
    };

    if (existingActive) {
      delete nextActive[existingActive.requirement_id];
    }
    nextRemoved[requirement.requirement_id] = requirement;

    const event: RequirementLifecycleEvent = {
      event_id: crypto.randomUUID(),
      requirement_id: requirement.requirement_id,
      field: input.field,
      event: 'REMOVED',
      previous_status: prevStatus,
      new_status: 'REMOVED',
      previous_value: prevValue,
      new_value: prevValue,
      previous_priority: prevPriority,
      new_priority: prevPriority,
      reason: input.reason,
      source_message_id: input.source_message_id || null,
      occurred_at: now,
    };

    nextEvents.push(event);

    return {
      updatedState: {
        ...state,
        active_requirements: nextActive,
        removed_requirements: nextRemoved,
        lifecycle_events: nextEvents,
        clarifications: nextClarifications,
        last_updated_at: now,
      },
      event,
      requirement,
    };
  }

  // ─── 2. RE-ADDITION OF PREVIOUSLY REMOVED REQUIREMENT ────────────────────────
  if (existingRemoved && !existingActive && input.provenance === 'EXPLICIT') {
    eventType = 'RE_ADDED';
    newStatus = (input.confidence ?? 1.0) >= 0.8 ? 'ACTIVE' : 'PENDING_CONFIRMATION';

    requirement = {
      requirement_id: crypto.randomUUID(),
      field: input.field,
      value: input.value,
      budget_metadata: input.budget_metadata,
      priority: input.priority || existingRemoved.priority || 'MUST_HAVE',
      status: newStatus,
      provenance: 'EXPLICIT',
      confidence: input.confidence ?? 1.0,
      source_message_id: input.source_message_id || null,
      created_at: now,
      updated_at: now,
      confirmed_at: newStatus === 'ACTIVE' ? now : null,
      removed_at: null,
      supersedes_requirement_id: existingRemoved.requirement_id,
      notes: `Re-added after prior removal: ${input.reason}`,
    };

    nextActive[requirement.requirement_id] = requirement;
    // Archive previous removed requirement to retain complete history
    delete nextRemoved[existingRemoved.requirement_id];

    const event: RequirementLifecycleEvent = {
      event_id: crypto.randomUUID(),
      requirement_id: requirement.requirement_id,
      field: input.field,
      event: 'RE_ADDED',
      previous_status: 'REMOVED',
      new_status: newStatus,
      previous_value: existingRemoved.value,
      new_value: input.value,
      previous_priority: existingRemoved.priority,
      new_priority: requirement.priority,
      reason: input.reason,
      source_message_id: input.source_message_id || null,
      occurred_at: now,
    };

    nextEvents.push(event);

    return {
      updatedState: {
        ...state,
        active_requirements: nextActive,
        removed_requirements: nextRemoved,
        lifecycle_events: nextEvents,
        clarifications: nextClarifications,
        last_updated_at: now,
      },
      event,
      requirement,
    };
  }

  // ─── 3. TOMBSTONE PROTECTION (Old history cannot resurrect removed requirement) ──
  // If requirement is in removed_requirements and incoming provenance is NOT explicit,
  // do NOT resurrect it.
  if (existingRemoved && !existingActive && input.provenance !== 'EXPLICIT') {
    // Return tombstone unchanged with a no-op event
    const noOpEvent: RequirementLifecycleEvent = {
      event_id: crypto.randomUUID(),
      requirement_id: existingRemoved.requirement_id,
      field: input.field,
      event: 'REMOVED',
      previous_status: 'REMOVED',
      new_status: 'REMOVED',
      previous_value: existingRemoved.value,
      new_value: existingRemoved.value,
      reason: 'Tombstone invariant preserved: non-explicit incoming signal rejected for removed requirement',
      source_message_id: input.source_message_id || null,
      occurred_at: now,
    };

    return {
      updatedState: state,
      event: noOpEvent,
      requirement: existingRemoved,
    };
  }

  // ─── 4. CONFLICT RESOLUTION (Customer Clarifies a Conflicted Requirement) ────
  if (existingActive && existingActive.status === 'CONFLICTED' && input.provenance === 'EXPLICIT' && (input.confidence ?? 1.0) >= 0.8) {
    eventType = 'CONFLICT_RESOLVED';
    newStatus = 'ACTIVE';

    requirement = {
      ...existingActive,
      status: 'ACTIVE',
      value: input.value,
      budget_metadata: input.budget_metadata ?? existingActive.budget_metadata,
      priority: input.priority || existingActive.priority || 'MUST_HAVE',
      provenance: 'EXPLICIT',
      confidence: 1.0,
      confirmed_at: now,
      updated_at: now,
      conflict_with_id: null,
      conflicting_value: undefined,
      notes: `Conflict resolved: ${input.reason}`,
    };

    nextActive[requirement.requirement_id] = requirement;

    const event: RequirementLifecycleEvent = {
      event_id: crypto.randomUUID(),
      requirement_id: requirement.requirement_id,
      field: input.field,
      event: 'CONFLICT_RESOLVED',
      previous_status: 'CONFLICTED',
      new_status: 'ACTIVE',
      previous_value: existingActive.value,
      new_value: input.value,
      previous_priority: existingActive.priority,
      new_priority: requirement.priority,
      reason: input.reason,
      source_message_id: input.source_message_id || null,
      occurred_at: now,
    };

    nextEvents.push(event);

    return {
      updatedState: {
        ...state,
        active_requirements: nextActive,
        removed_requirements: nextRemoved,
        lifecycle_events: nextEvents,
        clarifications: nextClarifications,
        last_updated_at: now,
      },
      event,
      requirement,
    };
  }

  // ─── 5. EXPLICIT CORRECTION (Replacing Existing Active Value) ────────────────
  if (existingActive && input.isCorrection) {
    eventType = 'VALUE_CHANGED';
    newStatus = input.provenance === 'EXPLICIT' && (input.confidence ?? 1.0) >= 0.8 ? 'ACTIVE' : 'PENDING_CONFIRMATION';

    // Invalidate old requirement as superseded
    const supersededId = existingActive.requirement_id;
    delete nextActive[supersededId];

    requirement = {
      requirement_id: crypto.randomUUID(),
      field: input.field,
      value: input.value,
      budget_metadata: input.budget_metadata,
      priority: input.priority || existingActive.priority,
      status: newStatus,
      provenance: input.provenance,
      confidence: input.confidence ?? (input.provenance === 'EXPLICIT' ? 1.0 : 0.8),
      source_message_id: input.source_message_id || null,
      created_at: now,
      updated_at: now,
      confirmed_at: newStatus === 'ACTIVE' ? now : null,
      removed_at: null,
      supersedes_requirement_id: supersededId,
      notes: `Corrected from ${JSON.stringify(existingActive.value)}: ${input.reason}`,
    };

    nextActive[requirement.requirement_id] = requirement;

    const event: RequirementLifecycleEvent = {
      event_id: crypto.randomUUID(),
      requirement_id: requirement.requirement_id,
      field: input.field,
      event: 'VALUE_CHANGED',
      previous_status: existingActive.status,
      new_status: newStatus,
      previous_value: existingActive.value,
      new_value: input.value,
      previous_priority: existingActive.priority,
      new_priority: requirement.priority,
      reason: input.reason,
      source_message_id: input.source_message_id || null,
      occurred_at: now,
    };

    nextEvents.push(event);

    return {
      updatedState: {
        ...state,
        active_requirements: nextActive,
        removed_requirements: nextRemoved,
        lifecycle_events: nextEvents,
        clarifications: nextClarifications,
        last_updated_at: now,
      },
      event,
      requirement,
    };
  }

  // ─── 5. CONFIRMATION OF PENDING REQUIREMENT ───────────────────────────────────
  if (existingActive && input.isConfirmation && input.provenance === 'EXPLICIT' && (input.confidence ?? 1.0) >= 0.8) {
    eventType = 'CONFIRMED';
    newStatus = 'ACTIVE';

    requirement = {
      ...existingActive,
      status: 'ACTIVE',
      provenance: 'EXPLICIT', // Confirmed by user becomes explicit
      confirmed_at: now,
      updated_at: now,
      notes: input.reason,
    };

    nextActive[requirement.requirement_id] = requirement;

    const event: RequirementLifecycleEvent = {
      event_id: crypto.randomUUID(),
      requirement_id: requirement.requirement_id,
      field: input.field,
      event: 'CONFIRMED',
      previous_status: existingActive.status,
      new_status: 'ACTIVE',
      previous_value: existingActive.value,
      new_value: existingActive.value,
      previous_priority: existingActive.priority,
      new_priority: existingActive.priority,
      reason: input.reason,
      source_message_id: input.source_message_id || null,
      occurred_at: now,
    };

    nextEvents.push(event);

    return {
      updatedState: {
        ...state,
        active_requirements: nextActive,
        removed_requirements: nextRemoved,
        lifecycle_events: nextEvents,
        clarifications: nextClarifications,
        last_updated_at: now,
      },
      event,
      requirement,
    };
  }

  // ─── 6. PRIORITY UPGRADE OR DOWNGRADE ─────────────────────────────────────────
  if (existingActive && input.priority && input.priority !== existingActive.priority && JSON.stringify(existingActive.value) === JSON.stringify(input.value)) {
    eventType = 'PRIORITY_CHANGED';
    newStatus = existingActive.status;

    requirement = {
      ...existingActive,
      priority: input.priority,
      updated_at: now,
      notes: input.reason,
    };

    nextActive[requirement.requirement_id] = requirement;

    const event: RequirementLifecycleEvent = {
      event_id: crypto.randomUUID(),
      requirement_id: requirement.requirement_id,
      field: input.field,
      event: 'PRIORITY_CHANGED',
      previous_status: existingActive.status,
      new_status: existingActive.status,
      previous_value: existingActive.value,
      new_value: existingActive.value,
      previous_priority: existingActive.priority,
      new_priority: input.priority,
      reason: input.reason,
      source_message_id: input.source_message_id || null,
      occurred_at: now,
    };

    nextEvents.push(event);

    return {
      updatedState: {
        ...state,
        active_requirements: nextActive,
        removed_requirements: nextRemoved,
        lifecycle_events: nextEvents,
        clarifications: nextClarifications,
        last_updated_at: now,
      },
      event,
      requirement,
    };
  }

  // ─── 7. NEW REQUIREMENT DETECTION ────────────────────────────────────────────
  if (!existingActive) {
    eventType = 'DETECTED';
    // Provenance rule: INFERRED or UNKNOWN must NEVER silently become ACTIVE or CONFIRMED
    newStatus = input.provenance === 'EXPLICIT' && (input.confidence ?? 1.0) >= 0.8 ? 'ACTIVE' : 'PENDING_CONFIRMATION';

    requirement = {
      requirement_id: crypto.randomUUID(),
      field: input.field,
      value: input.value,
      budget_metadata: input.budget_metadata,
      priority: input.priority || (input.provenance === 'EXPLICIT' ? 'MUST_HAVE' : 'PREFERRED'),
      status: newStatus,
      provenance: input.provenance,
      confidence: input.confidence ?? (input.provenance === 'EXPLICIT' ? 1.0 : 0.7),
      source_message_id: input.source_message_id || null,
      created_at: now,
      updated_at: now,
      confirmed_at: newStatus === 'ACTIVE' ? now : null,
      removed_at: null,
      supersedes_requirement_id: null,
      notes: input.reason,
    };

    nextActive[requirement.requirement_id] = requirement;

    const event: RequirementLifecycleEvent = {
      event_id: crypto.randomUUID(),
      requirement_id: requirement.requirement_id,
      field: input.field,
      event: 'DETECTED',
      new_status: newStatus,
      new_value: input.value,
      new_priority: requirement.priority,
      reason: input.reason,
      source_message_id: input.source_message_id || null,
      occurred_at: now,
    };

    nextEvents.push(event);

    return {
      updatedState: {
        ...state,
        active_requirements: nextActive,
        removed_requirements: nextRemoved,
        lifecycle_events: nextEvents,
        clarifications: nextClarifications,
        last_updated_at: now,
      },
      event,
      requirement,
    };
  }

  // ─── 8. EXISTING INFORMATION (Idempotent Re-assertion) ────────────────────────
  // Value and priority are identical; no state change needed
  const existingEvent: RequirementLifecycleEvent = {
    event_id: crypto.randomUUID(),
    requirement_id: existingActive.requirement_id,
    field: input.field,
    event: 'CONFIRMED',
    previous_status: existingActive.status,
    new_status: existingActive.status,
    previous_value: existingActive.value,
    new_value: existingActive.value,
    reason: 'Idempotent re-assertion of existing information',
    source_message_id: input.source_message_id || null,
    occurred_at: now,
  };

  return {
    updatedState: state,
    event: existingEvent,
    requirement: existingActive,
  };
}

/**
 * Transitions conflicting requirements into CONFLICTED state.
 * Never silently resolves conflicts by LLM preference.
 */
export function markRequirementConflict(
  state: CanonicalConversationState,
  field: RequirementField,
  conflictingValue: any,
  reason: string,
  sourceMessageId?: string | null,
  conflictingBudgetMetadata?: TravelRequirement['budget_metadata']
): {
  updatedState: CanonicalConversationState;
  event: RequirementLifecycleEvent;
} {
  const now = new Date().toISOString();
  const existing = getActiveRequirementForField(state, field);
  const nextActive = { ...state.active_requirements };
  const nextEvents = [...state.lifecycle_events];

  const reqId = existing?.requirement_id || crypto.randomUUID();
  const prevStatus = existing?.status || 'DETECTED';

  const conflictedReq: TravelRequirement = {
    requirement_id: reqId,
    field,
    // Preserve the previously accepted value; retain the new incompatible value separately.
    value: existing?.value ?? null,
    conflicting_value: conflictingValue,
    conflicting_budget_metadata: conflictingBudgetMetadata,
    budget_metadata: existing?.budget_metadata,
    priority: existing?.priority || 'MUST_HAVE',
    status: 'CONFLICTED',
    provenance: existing?.provenance || 'UNKNOWN',
    confidence: existing?.confidence ?? 0.5,
    source_message_id: sourceMessageId || null,
    created_at: existing?.created_at || now,
    updated_at: now,
    confirmed_at: null,
    removed_at: null,
    supersedes_requirement_id: existing?.supersedes_requirement_id || null,
    conflict_with_id: existing?.conflict_with_id || null,
    notes: `Conflict detected: ${reason}`,
  };

  nextActive[reqId] = conflictedReq;

  const event: RequirementLifecycleEvent = {
    event_id: crypto.randomUUID(),
    requirement_id: reqId,
    field,
    event: 'CONFLICT_DETECTED',
    previous_status: prevStatus,
    new_status: 'CONFLICTED',
    previous_value: existing?.value,
    new_value: conflictingValue,
    reason,
    source_message_id: sourceMessageId || null,
    occurred_at: now,
  };

  nextEvents.push(event);

  return {
    updatedState: {
      ...state,
      active_requirements: nextActive,
      lifecycle_events: nextEvents,
      last_updated_at: now,
    },
    event,
  };
}
