/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Public Facade API
 */

export * from './types';
export * from './understanding/semantic-understanding';
export * from './understanding/information-decomposer';
export * from './understanding/intent-classifier';
export * from './extraction/entity-extractor';
export * from './extraction/requirement-extractor';
export * from './context/context-merger';
export * from './requirements/requirement-lifecycle';
export * from './context/context-resolver';

import {
  CanonicalConversationContext,
  ExtractedRequirementItem,
} from './types';
import { CanonicalConversationState, TravelRequirement } from '../engine/canonical-state/types';
import { ParsedTripIntent } from '../engine/types';

/**
 * Adapts CanonicalConversationContext to the existing CanonicalConversationState
 * ensuring 100% backward compatibility with existing persistence and RAG engines.
 */
export function adaptContextToCanonicalState(
  ctx: CanonicalConversationContext
): CanonicalConversationState {
  const activeReqs: Record<string, TravelRequirement> = {};
  const removedReqs: Record<string, TravelRequirement> = {};

  for (const r of ctx.requirements) {
    const travelReq: TravelRequirement = {
      requirement_id: r.id || `req_${r.field}_${Date.now()}`,
      field: r.field,
      value: r.value,
      priority: r.classification,
      status: r.status === 'REMOVED' ? 'REMOVED' : 'ACTIVE',
      provenance: r.source_type.toUpperCase() as any,
      confidence: r.confidence,
      source_message_id: r.source_message_id || null,
      created_at: r.created_at || new Date().toISOString(),
      updated_at: r.updated_at || new Date().toISOString(),
      confirmed_at: r.status === 'CONFIRMED' ? (r.updated_at || new Date().toISOString()) : null,
      removed_at: r.status === 'REMOVED' ? (r.updated_at || new Date().toISOString()) : null,
      supersedes_requirement_id: r.supersedes_id || null,
    };

    if (r.status === 'REMOVED') {
      removedReqs[travelReq.requirement_id] = travelReq;
    } else {
      activeReqs[travelReq.requirement_id] = travelReq;
    }
  }

  // Also bridge entity fields into active requirements if not present
  if (ctx.context.destination) {
    const dId = `req_dest_${ctx.conversation_id}`;
    activeReqs[dId] = {
      requirement_id: dId,
      field: 'destination',
      value: ctx.context.destination.value,
      priority: 'MUST_HAVE',
      status: 'ACTIVE',
      provenance: 'EXPLICIT',
      confidence: ctx.context.destination.confidence,
      source_message_id: ctx.context.destination.source_message_id,
      created_at: ctx.context.destination.updated_at,
      updated_at: ctx.context.destination.updated_at,
      confirmed_at: ctx.context.destination.updated_at,
      removed_at: null,
      supersedes_requirement_id: null,
    };
  }

  if (ctx.context.travelers) {
    const t = ctx.context.travelers.value;
    const aId = `req_adults_${ctx.conversation_id}`;
    activeReqs[aId] = {
      requirement_id: aId,
      field: 'adults_count',
      value: t.adults,
      priority: 'MUST_HAVE',
      status: 'ACTIVE',
      provenance: 'EXPLICIT',
      confidence: ctx.context.travelers.confidence,
      source_message_id: ctx.context.travelers.source_message_id,
      created_at: ctx.context.travelers.updated_at,
      updated_at: ctx.context.travelers.updated_at,
      confirmed_at: ctx.context.travelers.updated_at,
      removed_at: null,
      supersedes_requirement_id: null,
    };

    const cId = `req_children_${ctx.conversation_id}`;
    activeReqs[cId] = {
      requirement_id: cId,
      field: 'children_count',
      value: t.children_count,
      priority: 'MUST_HAVE',
      status: 'ACTIVE',
      provenance: 'EXPLICIT',
      confidence: ctx.context.travelers.confidence,
      source_message_id: ctx.context.travelers.source_message_id,
      created_at: ctx.context.travelers.updated_at,
      updated_at: ctx.context.travelers.updated_at,
      confirmed_at: ctx.context.travelers.updated_at,
      removed_at: null,
      supersedes_requirement_id: null,
    };

    if (t.children.length > 0) {
      const ages = t.children.map(c => c.age).filter((a): a is number => typeof a === 'number');
      if (ages.length > 0) {
        const kId = `req_ages_${ctx.conversation_id}`;
        activeReqs[kId] = {
          requirement_id: kId,
          field: 'kids_ages',
          value: ages,
          priority: 'MUST_HAVE',
          status: 'ACTIVE',
          provenance: 'EXPLICIT',
          confidence: ctx.context.travelers.confidence,
          source_message_id: ctx.context.travelers.source_message_id,
          created_at: ctx.context.travelers.updated_at,
          updated_at: ctx.context.travelers.updated_at,
          confirmed_at: ctx.context.travelers.updated_at,
          removed_at: null,
          supersedes_requirement_id: null,
        };
      }
    }
  }

  if (ctx.context.budget) {
    const b = ctx.context.budget.value;
    const bId = `req_budget_${ctx.conversation_id}`;
    activeReqs[bId] = {
      requirement_id: bId,
      field: 'budget',
      value: b.calculated_per_night || b.amount,
      priority: 'MUST_HAVE',
      status: 'ACTIVE',
      provenance: 'EXPLICIT',
      confidence: ctx.context.budget.confidence,
      source_message_id: ctx.context.budget.source_message_id,
      created_at: ctx.context.budget.updated_at,
      updated_at: ctx.context.budget.updated_at,
      confirmed_at: ctx.context.budget.updated_at,
      removed_at: null,
      supersedes_requirement_id: null,
    };
  }

  if (ctx.context.travel_dates) {
    const d = ctx.context.travel_dates.value;
    const dtId = `req_dates_${ctx.conversation_id}`;
    activeReqs[dtId] = {
      requirement_id: dtId,
      field: 'dates',
      value: `${d.check_in} to ${d.check_out}`,
      priority: 'MUST_HAVE',
      status: 'ACTIVE',
      provenance: 'EXPLICIT',
      confidence: ctx.context.travel_dates.confidence,
      source_message_id: ctx.context.travel_dates.source_message_id,
      created_at: ctx.context.travel_dates.updated_at,
      updated_at: ctx.context.travel_dates.updated_at,
      confirmed_at: ctx.context.travel_dates.updated_at,
      removed_at: null,
      supersedes_requirement_id: null,
    };
  }

  return {
    version: ctx.state_version,
    session_id: ctx.conversation_id,
    active_requirements: activeReqs,
    removed_requirements: removedReqs,
    lifecycle_events: ctx.lifecycle_history.map((h, i) => ({
      event_id: h.event_id || `evt_${i}`,
      requirement_id: `req_${h.field}`,
      field: h.field,
      event: (h.event === 'CONTRADICTION' ? 'CONFLICT_DETECTED' : h.event) as any,
      new_status: 'ACTIVE',
      previous_value: h.previous_value,
      new_value: h.new_value,
      previous_priority: h.previous_priority as any,
      new_priority: h.new_priority as any,
      reason: 'Phase 2 Understanding & Context Layer transition',
      source_message_id: h.source_message_id || null,
      occurred_at: h.occurred_at,
    })),
    clarifications: {},
    turn_count: ctx.state_version,
    last_updated_at: new Date().toISOString(),
    readiness: {
      operation: 'HOTEL_DISCOVERY',
      status: ctx.readiness.status === 'READY' ? 'READY' : ctx.readiness.status === 'INSUFFICIENT_INPUT' ? 'INSUFFICIENT_INPUT' : 'NEEDS_CLARIFICATION',
      missing_mandatory_fields: ctx.readiness.missing_mandatory as any[],
      missing_recommended_fields: [],
      conflicted_fields: ctx.readiness.conflicts as any[],
      can_proceed: ctx.readiness.can_proceed_to_search,
      clarification_needed: ctx.readiness.clarification_needed,
    },
  };
}
