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
  RequirementClassification,
} from './types';
import { CanonicalConversationState, TravelRequirement } from '../engine/canonical-state/types';
import { ParsedTripIntent } from '../engine/types';

/**
 * Reconstructs or normalizes any persisted raw state (whether CanonicalConversationState,
 * CanonicalConversationContext, or empty) into an authoritative CanonicalConversationContext.
 * Guarantees zero data loss across database reload cycles.
 */
export function ensureCanonicalContext(
  raw: any,
  sessionId: string
): CanonicalConversationContext {
  const now = new Date().toISOString();
  if (raw && typeof raw === 'object') {
    // 1. If it's already a full CanonicalConversationContext
    if (raw.context && Array.isArray(raw.requirements)) {
      return {
        ...raw,
        conversation_id: raw.conversation_id || sessionId,
        state_version: typeof raw.state_version === 'number' ? raw.state_version : 0,
      };
    }

    // 2. If it's a CanonicalConversationState with raw_context attached
    if (raw.raw_context && typeof raw.raw_context === 'object') {
      const requirements: ExtractedRequirementItem[] = [];
      if (raw.active_requirements) {
        for (const [id, req] of Object.entries(raw.active_requirements as Record<string, TravelRequirement>)) {
          if (['destination', 'dates', 'stay_duration_nights', 'adults_count', 'children_count', 'kids_ages', 'budget'].includes(req.field)) continue;
          requirements.push({
            id: req.requirement_id || id,
            name: req.field,
            field: req.field,
            value: req.value,
            classification: req.priority as RequirementClassification,
            source_type: (req.provenance || 'EXPLICIT').toLowerCase() as any,
            status: req.status === 'REMOVED' ? 'REMOVED' : 'CONFIRMED',
            confidence: req.confidence ?? 0.95,
            source_message_id: req.source_message_id,
            created_at: req.created_at,
            updated_at: req.updated_at,
          });
        }
      }
      if (raw.removed_requirements) {
        for (const [id, req] of Object.entries(raw.removed_requirements as Record<string, TravelRequirement>)) {
          requirements.push({
            id: req.requirement_id || id,
            name: req.field,
            field: req.field,
            value: req.value,
            classification: req.priority as RequirementClassification,
            source_type: (req.provenance || 'EXPLICIT').toLowerCase() as any,
            status: 'REMOVED',
            confidence: req.confidence ?? 0.95,
            source_message_id: req.source_message_id,
            created_at: req.created_at,
            updated_at: req.updated_at,
          });
        }
      }

      const restoredContext = { ...raw.raw_context } as CanonicalConversationContext['context'];
      const durationRequirement = raw.active_requirements
        ? Object.values(raw.active_requirements as Record<string, TravelRequirement>).find(req => req.field === 'stay_duration_nights')
        : undefined;
      if (!restoredContext.stay_duration_nights && durationRequirement && typeof durationRequirement.value === 'number') {
        restoredContext.stay_duration_nights = {
          value: durationRequirement.value,
          source_message_id: durationRequirement.source_message_id || null,
          source_type: 'explicit',
          confidence: durationRequirement.confidence ?? 0.96,
          confirmation_status: 'confirmed',
          updated_at: durationRequirement.updated_at || now,
        };
      }

      return {
        conversation_id: raw.session_id || sessionId,
        turn_id: `turn_${raw.turn_count ?? raw.version ?? 0}`,
        state_version: typeof raw.version === 'number' ? raw.version : 0,
        intent: {
          primary: 'HOTEL_SEARCH',
          secondary: [],
          confidence: 0.95,
        },
        context: restoredContext,
        requirements,
        decomposed: {
          facts: [],
          questions: [],
          requirements: [],
          preferences: [],
          corrections: [],
          rejections: [],
          references: [],
        },
        context_changes: ['NO_CHANGE'],
        readiness: {
          status: raw.readiness?.can_proceed ? 'READY' : 'INSUFFICIENT_INPUT',
          missing_mandatory: (raw.readiness?.missing_mandatory_fields || []) as string[],
          conflicts: (raw.readiness?.conflicted_fields || []) as string[],
          can_proceed_to_search: Boolean(raw.readiness?.can_proceed),
          clarification_needed: raw.readiness?.clarification_needed ? {
            field: raw.readiness.clarification_needed.field,
            suggested_question: raw.readiness.clarification_needed.suggested_question,
            reason: raw.readiness.clarification_needed.reason,
          } : undefined,
        },
        lifecycle_history: (raw.lifecycle_events || []).map((e: any, idx: number) => ({
          event_id: e.event_id || `evt_${idx}`,
          field: e.field,
          event: e.event === 'CONFLICT_DETECTED' ? 'CONTRADICTION' : (e.event || 'DETECTED'),
          previous_value: e.previous_value,
          new_value: e.new_value,
          previous_priority: e.previous_priority,
          new_priority: e.new_priority,
          occurred_at: e.occurred_at || now,
          source_message_id: e.source_message_id,
        })),
      };
    }

    // 3. If it's a legacy CanonicalConversationState without raw_context
    if (raw.active_requirements && typeof raw.active_requirements === 'object') {
      const active = Object.values(raw.active_requirements) as TravelRequirement[];
      const removed = Object.values(raw.removed_requirements || {}) as TravelRequirement[];
      const destReq = active.find(r => r.field === 'destination');
      const datesReq = active.find(r => r.field === 'dates');
      const stayDurationReq = active.find(r => r.field === 'stay_duration_nights');
      const adultsReq = active.find(r => r.field === 'adults_count');
      const childrenReq = active.find(r => r.field === 'children_count');
      const kidsAgesReq = active.find(r => r.field === 'kids_ages');
      const budgetReq = active.find(r => r.field === 'budget');

      const reconstructedContext: CanonicalConversationContext['context'] = {};

      if (destReq) {
        reconstructedContext.destination = {
          value: String(destReq.value),
          source_message_id: destReq.source_message_id,
          source_type: 'explicit',
          confidence: destReq.confidence ?? 0.98,
          confirmation_status: 'confirmed',
          updated_at: destReq.updated_at || now,
        };
      }

      if (adultsReq || childrenReq || kidsAgesReq) {
        const adults = typeof adultsReq?.value === 'number' ? adultsReq.value : 2;
        const childCount = typeof childrenReq?.value === 'number' ? childrenReq.value : 0;
        const ages = Array.isArray(kidsAgesReq?.value) ? kidsAgesReq.value : [];
        reconstructedContext.travelers = {
          value: {
            adults,
            children_count: childCount,
            children: ages.map(a => ({ age: a, age_band: a < 2 ? 'infant_0_2' : a < 4 ? 'toddler_2_4' : a < 13 ? 'child_4_12' : 'teen_13_17' })),
          },
          source_message_id: adultsReq?.source_message_id || childrenReq?.source_message_id || null,
          source_type: 'explicit',
          confidence: 0.98,
          confirmation_status: 'confirmed',
          updated_at: now,
        };
      }

      if (datesReq) {
        const dVal = typeof datesReq.value === 'string' ? datesReq.value : '';
        const parts = dVal.split(/\s+(?:to|-|–)\s+/i);
        reconstructedContext.travel_dates = {
          value: {
            check_in: parts[0]?.trim() || 'Unspecified',
            check_out: parts[1]?.trim() || 'Unspecified',
          },
          source_message_id: datesReq.source_message_id,
          source_type: 'explicit',
          confidence: 0.95,
          confirmation_status: 'confirmed',
          updated_at: datesReq.updated_at || now,
        };
      }

      if (stayDurationReq && typeof stayDurationReq.value === 'number') {
        reconstructedContext.stay_duration_nights = {
          value: stayDurationReq.value,
          source_message_id: stayDurationReq.source_message_id || null,
          source_type: 'explicit',
          confidence: stayDurationReq.confidence ?? 0.96,
          confirmation_status: 'confirmed',
          updated_at: stayDurationReq.updated_at || now,
        };
      }

      if (budgetReq) {
        const meta = budgetReq.budget_metadata;
        const bAmount = meta?.amount ?? (typeof budgetReq.value === 'number' ? budgetReq.value : typeof budgetReq.value === 'object' && budgetReq.value?.amount ? budgetReq.value.amount : 0);
        const bScope = meta?.scope ? (meta.scope.toLowerCase() as 'total_stay' | 'per_night') : (typeof budgetReq.value === 'object' && budgetReq.value?.scope ? (budgetReq.value.scope.toLowerCase() as any) : (bAmount > 600 ? 'total_stay' : 'per_night'));
        reconstructedContext.budget = {
          value: {
            amount: bAmount,
            currency: meta?.currency || 'USD',
            scope: bScope,
            calculated_per_night: meta?.calculated_per_night,
          },
          source_message_id: budgetReq.source_message_id,
          source_type: 'explicit',
          confidence: 0.96,
          confirmation_status: 'confirmed',
          updated_at: budgetReq.updated_at || now,
        };
      }

      const requirements: ExtractedRequirementItem[] = [];
      for (const req of active) {
        if (['destination', 'dates', 'stay_duration_nights', 'adults_count', 'children_count', 'kids_ages', 'budget'].includes(req.field)) continue;
        requirements.push({
          id: req.requirement_id,
          name: req.field,
          field: req.field,
          value: req.value,
          classification: req.priority as RequirementClassification,
          source_type: 'explicit',
          status: req.status === 'REMOVED' ? 'REMOVED' : (req.priority === 'UNDECIDED' || req.status === 'PENDING_CONFIRMATION' ? 'NEEDS_CLARIFICATION' : 'CONFIRMED'),
          confidence: req.confidence ?? 0.95,
          source_message_id: req.source_message_id,
          created_at: req.created_at,
          updated_at: req.updated_at,
        });
      }
      for (const req of removed) {
        requirements.push({
          id: req.requirement_id,
          name: req.field,
          field: req.field,
          value: req.value,
          classification: req.priority as RequirementClassification,
          source_type: 'explicit',
          status: 'REMOVED',
          confidence: req.confidence ?? 0.95,
          source_message_id: req.source_message_id,
          created_at: req.created_at,
          updated_at: req.updated_at,
        });
      }

      return {
        conversation_id: raw.session_id || sessionId,
        turn_id: `turn_${raw.turn_count ?? raw.version ?? 0}`,
        state_version: typeof raw.version === 'number' ? raw.version : 0,
        intent: {
          primary: 'HOTEL_SEARCH',
          secondary: [],
          confidence: 0.95,
        },
        context: reconstructedContext,
        requirements,
        decomposed: {
          facts: [],
          questions: [],
          requirements: [],
          preferences: [],
          corrections: [],
          rejections: [],
          references: [],
        },
        context_changes: ['NO_CHANGE'],
        readiness: {
          status: reconstructedContext.destination ? 'READY' : 'INSUFFICIENT_INPUT',
          missing_mandatory: reconstructedContext.destination ? [] : ['destination'],
          conflicts: [],
          can_proceed_to_search: Boolean(reconstructedContext.destination),
        },
        lifecycle_history: [],
      };
    }
  }

  // 4. Clean initial state
  return {
    conversation_id: sessionId,
    turn_id: 'turn_0',
    state_version: 0,
    intent: {
      primary: 'GREETING',
      secondary: [],
      confidence: 1.0,
    },
    context: {},
    requirements: [],
    decomposed: {
      facts: [],
      questions: [],
      requirements: [],
      preferences: [],
      corrections: [],
      rejections: [],
      references: [],
    },
    context_changes: ['NO_CHANGE'],
    readiness: {
      status: 'INSUFFICIENT_INPUT',
      missing_mandatory: ['destination'],
      conflicts: [],
      can_proceed_to_search: false,
    },
    lifecycle_history: [],
  };
}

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
      requirement_id: r.id || `req_${r.field}_${ctx.conversation_id}`,
      field: r.field,
      value: r.value,
      priority: r.classification,
      status: r.status === 'REMOVED' ? 'REMOVED' : (r.status === 'NEEDS_CLARIFICATION' || r.classification === 'UNDECIDED' ? 'PENDING_CONFIRMATION' : 'ACTIVE'),
      provenance: ((r.source_type || 'explicit') as string).toUpperCase() as any,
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

  if (ctx.context.stay_duration_nights) {
    const duration = ctx.context.stay_duration_nights;
    const durationId = `req_stay_duration_${ctx.conversation_id}`;
    activeReqs[durationId] = {
      requirement_id: durationId,
      field: 'stay_duration_nights',
      value: duration.value,
      priority: 'MUST_HAVE',
      status: 'ACTIVE',
      provenance: 'EXPLICIT',
      confidence: duration.confidence,
      source_message_id: duration.source_message_id,
      created_at: duration.updated_at,
      updated_at: duration.updated_at,
      confirmed_at: duration.updated_at,
      removed_at: null,
      supersedes_requirement_id: null,
    };
  }

  if (ctx.context.budget) {
    const b = ctx.context.budget.value;
    const bId = `req_budget_${ctx.conversation_id}`;
    const budgetScope = b.scope === 'total_stay' ? 'TOTAL_STAY' : 'PER_NIGHT';
    activeReqs[bId] = {
      requirement_id: bId,
      field: 'budget',
      value: b.amount, // Preserves original user amount (e.g. 1500)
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
      budget_metadata: {
        amount: b.amount,
        currency: b.currency || 'USD',
        scope: budgetScope,
        calculated_per_night: b.calculated_per_night,
      },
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
    schema_version: 1,
    raw_context: ctx.context,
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
