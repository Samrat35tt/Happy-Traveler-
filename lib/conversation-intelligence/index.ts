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
function confirmationStatusForRequirement(status: TravelRequirement['status']): 'detected' | 'confirmed' | 'disputed' | 'pending_confirmation' {
  if (status === 'CONFLICTED') return 'disputed';
  if (status === 'PENDING_CONFIRMATION') return 'pending_confirmation';
  if (status === 'DETECTED') return 'detected';
  return 'confirmed';
}

function canonicalStatusForConfirmation(status: 'detected' | 'confirmed' | 'disputed' | 'pending_confirmation'): TravelRequirement['status'] {
  if (status === 'disputed') return 'CONFLICTED';
  if (status === 'pending_confirmation') return 'PENDING_CONFIRMATION';
  if (status === 'detected') return 'DETECTED';
  return 'ACTIVE';
}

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
          if (['destination', 'dates', 'adults_count', 'children_count', 'kids_ages', 'budget', 'stay_duration'].includes(req.field)) continue;
          requirements.push({
            id: req.requirement_id || id,
            name: req.field,
            field: req.field,
            value: req.value,
            classification: req.priority as RequirementClassification,
            source_type: (req.provenance || 'EXPLICIT').toLowerCase() as any,
            status: req.status === 'REMOVED' ? 'REMOVED'
              : req.status === 'CONFLICTED' ? 'CONTRADICTED'
              : req.status === 'PENDING_CONFIRMATION' ? 'NEEDS_CLARIFICATION'
              : req.status === 'DETECTED' ? 'DETECTED'
              : 'CONFIRMED',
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

      const reconstructedContext: CanonicalConversationContext['context'] = { ...raw.raw_context };
      const activeForContext = Object.values(raw.active_requirements || {}) as TravelRequirement[];
      const activeBudget = activeForContext.find(req => req.field === 'budget');
      const activeDuration = activeForContext.find(req => req.field === 'stay_duration');
      const activeDates = activeForContext.find(req => req.field === 'dates');
      const activeDestination = activeForContext.find(req => req.field === 'destination');
      const activeAdults = activeForContext.find(req => req.field === 'adults_count');
      const activeChildren = activeForContext.find(req => req.field === 'children_count');
      const activeKidsAges = activeForContext.find(req => req.field === 'kids_ages');

      if (activeDestination) {
        reconstructedContext.destination = {
          value: String(activeDestination.value),
          source_message_id: activeDestination.source_message_id,
          source_type: (activeDestination.provenance || 'EXPLICIT').toLowerCase() as any,
          confidence: activeDestination.confidence ?? 0.98,
          confirmation_status: confirmationStatusForRequirement(activeDestination.status),
          updated_at: activeDestination.updated_at || now,
        };
      }

      const travelerRequirements = [activeAdults, activeChildren, activeKidsAges].filter(Boolean) as TravelRequirement[];
      if (reconstructedContext.travelers && travelerRequirements.length > 0) {
        const lifecycleStatus = travelerRequirements.some(req => req.status === 'CONFLICTED') ? 'disputed'
          : travelerRequirements.some(req => req.status === 'PENDING_CONFIRMATION') ? 'pending_confirmation'
          : travelerRequirements.some(req => req.status === 'DETECTED') ? 'detected'
          : 'confirmed';
        reconstructedContext.travelers = {
          ...reconstructedContext.travelers,
          confirmation_status: lifecycleStatus,
          source_message_id: activeAdults?.source_message_id || activeChildren?.source_message_id || activeKidsAges?.source_message_id || reconstructedContext.travelers.source_message_id,
          confidence: Math.min(...travelerRequirements.map(req => req.confidence ?? 0.95)),
          updated_at: travelerRequirements.map(req => req.updated_at || now).sort().at(-1) || now,
        };
      }

      if (activeDuration) {
        reconstructedContext.stay_duration = {
          value: {
            nights: typeof activeDuration.value?.nights === 'number' ? activeDuration.value.nights : null,
            days: typeof activeDuration.value?.days === 'number' ? activeDuration.value.days : null,
            source: 'user_explicit',
            status: 'CONFIRMED',
          },
          source_message_id: activeDuration.source_message_id,
          source_type: 'explicit',
          confidence: activeDuration.confidence ?? 0.98,
          confirmation_status: confirmationStatusForRequirement(activeDuration.status),
          updated_at: activeDuration.updated_at || now,
        };
      }

      if (activeDates) {
        const value = activeDates.value;
        const parts = typeof value === 'string' ? value.split(/\s+(?:to|-|–)\s+/i) : [];
        const checkIn = typeof value === 'object' ? (value.checkIn || value.check_in) : parts[0]?.trim();
        const checkOut = typeof value === 'object' ? (value.checkOut || value.check_out) : parts[1]?.trim();
        if (checkIn || checkOut) {
          const storedDurationNights = typeof value === 'object' && value !== null && typeof value.duration_nights === 'number'
            ? value.duration_nights
            : reconstructedContext.travel_dates?.value?.duration_nights;
          reconstructedContext.travel_dates = {
            value: {
              check_in: checkIn || '',
              check_out: checkOut || '',
              ...(typeof storedDurationNights === 'number' ? { duration_nights: storedDurationNights } : {}),
            },
            source_message_id: activeDates.source_message_id,
            source_type: 'explicit',
            confidence: activeDates.confidence ?? 0.95,
            confirmation_status: confirmationStatusForRequirement(activeDates.status),
            updated_at: activeDates.updated_at || now,
          };
        }
      }

      if (activeBudget) {
        const value = activeBudget.value;
        const meta = activeBudget.budget_metadata;
        const amount = typeof value === 'object' && value !== null && typeof value.amount === 'number'
          ? value.amount
          : (typeof value === 'number' ? value : meta?.amount ?? 0);
        const rawScope = typeof value === 'object' && value !== null ? value.scope : meta?.scope;
        const scope = rawScope ? String(rawScope).toLowerCase() : 'unspecified';
        const currency = (typeof value === 'object' && value !== null ? value.currency : null) || meta?.currency || 'USD';
        reconstructedContext.budget = {
          value: { amount, currency, scope: scope === 'total_stay' || scope === 'per_night' ? scope : 'unspecified' },
          source_message_id: activeBudget.source_message_id,
          source_type: 'explicit',
          confidence: activeBudget.confidence ?? 0.96,
          confirmation_status: confirmationStatusForRequirement(activeBudget.status),
          updated_at: activeBudget.updated_at || now,
        };

        const canonicalNightly = raw.nightly_budget;
        const nights = activeDuration?.value?.nights;
        if (canonicalNightly && typeof canonicalNightly.amount === 'number') {
          reconstructedContext.nightly_budget = {
            value: {
              amount: canonicalNightly.amount,
              currency: canonicalNightly.currency || currency,
              scope: 'per_night',
              is_derived: Boolean(canonicalNightly.is_derived),
              source: canonicalNightly.source || (canonicalNightly.is_derived ? 'calculated_average' : 'user_explicit'),
            },
            source_message_id: activeBudget.source_message_id,
            source_type: canonicalNightly.is_derived ? 'inferred' : 'explicit',
            confidence: 1,
            confirmation_status: canonicalNightly.is_derived ? 'detected' : 'confirmed',
            updated_at: now,
          };
        } else if (scope === 'per_night' && amount > 0) {
          reconstructedContext.nightly_budget = {
            value: { amount, currency, scope: 'per_night', is_derived: false, source: 'user_explicit' },
            source_message_id: activeBudget.source_message_id,
            source_type: 'explicit',
            confidence: activeBudget.confidence ?? 0.96,
            confirmation_status: 'confirmed',
            updated_at: now,
          };
        } else if (scope === 'total_stay' && amount > 0 && typeof nights === 'number' && nights > 0) {
          reconstructedContext.nightly_budget = {
            value: { amount: Math.round((amount / nights) * 100) / 100, currency, scope: 'per_night', is_derived: true, source: 'calculated_average' },
            source_message_id: activeBudget.source_message_id,
            source_type: 'inferred',
            confidence: 1,
            confirmation_status: 'detected',
            updated_at: now,
          };
        } else {
          delete reconstructedContext.nightly_budget;
        }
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
        clarifications: raw.clarifications || {},
        suppress_saved_profile: Boolean(raw.suppress_saved_profile),
      };
    }

    // 3. If it's a legacy CanonicalConversationState without raw_context
    if (raw.active_requirements && typeof raw.active_requirements === 'object') {
      const active = Object.values(raw.active_requirements) as TravelRequirement[];
      const removed = Object.values(raw.removed_requirements || {}) as TravelRequirement[];
      const destReq = active.find(r => r.field === 'destination');
      const datesReq = active.find(r => r.field === 'dates');
      const adultsReq = active.find(r => r.field === 'adults_count');
      const childrenReq = active.find(r => r.field === 'children_count');
      const kidsAgesReq = active.find(r => r.field === 'kids_ages');
      const budgetReq = active.find(r => r.field === 'budget');
      const stayDurationReq = active.find(r => r.field === 'stay_duration');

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
        const dVal = datesReq.value;
        const parts = typeof dVal === 'string' ? dVal.split(/\s+(?:to|-|–)\s+/i) : [];
        const checkIn = typeof dVal === 'object' ? (dVal.checkIn || dVal.check_in) : parts[0]?.trim();
        const checkOut = typeof dVal === 'object' ? (dVal.checkOut || dVal.check_out) : parts[1]?.trim();
        if (checkIn || checkOut) {
          reconstructedContext.travel_dates = {
            value: { check_in: checkIn || '', check_out: checkOut || '' },
            source_message_id: datesReq.source_message_id,
            source_type: 'explicit',
            confidence: 0.95,
            confirmation_status: 'confirmed',
            updated_at: datesReq.updated_at || now,
          };
        }
      }

      if (stayDurationReq) {
        reconstructedContext.stay_duration = {
          value: {
            nights: typeof stayDurationReq.value?.nights === 'number' ? stayDurationReq.value.nights : null,
            days: typeof stayDurationReq.value?.days === 'number' ? stayDurationReq.value.days : null,
            source: 'user_explicit',
            status: 'CONFIRMED',
          },
          source_message_id: stayDurationReq.source_message_id,
          source_type: 'explicit',
          confidence: stayDurationReq.confidence ?? 0.98,
          confirmation_status: 'confirmed',
          updated_at: stayDurationReq.updated_at || now,
        };
      }

      if (budgetReq) {
        const meta = budgetReq.budget_metadata;
        const value = budgetReq.value;
        const bAmount = typeof value === 'object' && value !== null && typeof value.amount === 'number'
          ? value.amount
          : (typeof value === 'number' ? value : meta?.amount ?? 0);
        const rawScope = typeof value === 'object' && value !== null ? value.scope : meta?.scope;
        const bScope = rawScope ? String(rawScope).toLowerCase() : 'unspecified';
        const bCurrency = (typeof value === 'object' && value !== null ? value.currency : null) || meta?.currency || 'USD';
        reconstructedContext.budget = {
          value: {
            amount: bAmount,
            currency: bCurrency,
            scope: bScope === 'total_stay' || bScope === 'per_night' ? bScope : 'unspecified',
          },
          source_message_id: budgetReq.source_message_id,
          source_type: 'explicit',
          confidence: budgetReq.confidence ?? 0.96,
          confirmation_status: 'confirmed',
          updated_at: budgetReq.updated_at || now,
        };

        const canonicalNightly = raw.nightly_budget;
        const nights = stayDurationReq?.value?.nights;
        if (canonicalNightly && typeof canonicalNightly.amount === 'number') {
          reconstructedContext.nightly_budget = {
            value: {
              amount: canonicalNightly.amount,
              currency: canonicalNightly.currency || bCurrency,
              scope: 'per_night',
              is_derived: Boolean(canonicalNightly.is_derived),
              source: canonicalNightly.source || (canonicalNightly.is_derived ? 'calculated_average' : 'user_explicit'),
            },
            source_message_id: budgetReq.source_message_id,
            source_type: canonicalNightly.is_derived ? 'inferred' : 'explicit',
            confidence: 1,
            confirmation_status: canonicalNightly.is_derived ? 'detected' : 'confirmed',
            updated_at: now,
          };
        } else if (bScope === 'per_night' && bAmount > 0) {
          reconstructedContext.nightly_budget = {
            value: { amount: bAmount, currency: bCurrency, scope: 'per_night', is_derived: false, source: 'user_explicit' },
            source_message_id: budgetReq.source_message_id,
            source_type: 'explicit',
            confidence: budgetReq.confidence ?? 0.96,
            confirmation_status: 'confirmed',
            updated_at: now,
          };
        } else if (bScope === 'total_stay' && bAmount > 0 && typeof nights === 'number' && nights > 0) {
          reconstructedContext.nightly_budget = {
            value: { amount: Math.round((bAmount / nights) * 100) / 100, currency: bCurrency, scope: 'per_night', is_derived: true, source: 'calculated_average' },
            source_message_id: budgetReq.source_message_id,
            source_type: 'inferred',
            confidence: 1,
            confirmation_status: 'detected',
            updated_at: now,
          };
        }
      }

      const requirements: ExtractedRequirementItem[] = [];
      for (const req of active) {
        if (['destination', 'dates', 'adults_count', 'children_count', 'kids_ages', 'budget', 'stay_duration'].includes(req.field)) continue;
        requirements.push({
          id: req.requirement_id,
          name: req.field,
          field: req.field,
          value: req.value,
          classification: req.priority as RequirementClassification,
          source_type: 'explicit',
          status: req.status === 'REMOVED' ? 'REMOVED'
            : (req.priority === 'UNDECIDED' || req.status === 'PENDING_CONFIRMATION') ? 'NEEDS_CLARIFICATION'
            : req.status === 'DETECTED' ? 'DETECTED'
            : req.status === 'CONFLICTED' ? 'CONTRADICTED'
            : 'CONFIRMED',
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
        clarifications: raw.clarifications || {},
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
    clarifications: {},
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
      requirement_id: r.id || `req_${r.field}_${r.source_message_id || r.created_at || 'legacy'}`,
      field: r.field,
      value: r.value,
      priority: r.classification,
      status: r.status === 'REMOVED' ? 'REMOVED'
        : r.status === 'NEEDS_CLARIFICATION' ? 'PENDING_CONFIRMATION'
        : r.status === 'DETECTED' ? 'DETECTED'
        : r.status === 'CONTRADICTED' ? 'CONFLICTED'
        : 'ACTIVE',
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
      status: canonicalStatusForConfirmation(ctx.context.destination.confirmation_status),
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
      status: canonicalStatusForConfirmation(ctx.context.travelers.confirmation_status),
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
    const budgetScope = b.scope === 'total_stay' ? 'TOTAL_STAY'
      : b.scope === 'per_night' ? 'PER_NIGHT' : 'UNSPECIFIED';
    const bId = `req_budget_${ctx.conversation_id}`;
    activeReqs[bId] = {
      requirement_id: bId,
      field: 'budget',
      value: { amount: b.amount, currency: b.currency || 'USD', scope: budgetScope },
      priority: 'MUST_HAVE',
      status: canonicalStatusForConfirmation(ctx.context.budget.confirmation_status),
      provenance: 'EXPLICIT',
      confidence: ctx.context.budget.confidence,
      source_message_id: ctx.context.budget.source_message_id,
      created_at: ctx.context.budget.updated_at,
      updated_at: ctx.context.budget.updated_at,
      confirmed_at: ctx.context.budget.updated_at,
      removed_at: null,
      supersedes_requirement_id: null,
      ...(budgetScope !== 'UNSPECIFIED' ? {
        budget_metadata: {
          amount: b.amount,
          currency: b.currency || 'USD',
          scope: budgetScope,
        },
      } : {}),
    };
  }

  if (ctx.context.stay_duration) {
    const duration = ctx.context.stay_duration.value;
    const durationId = `req_stay_duration_${ctx.conversation_id}`;
    activeReqs[durationId] = {
      requirement_id: durationId,
      field: 'stay_duration',
      value: {
        nights: duration.nights,
        days: duration.days,
        source: 'user_explicit',
        status: 'CONFIRMED',
      },
      priority: 'MUST_HAVE',
      status: canonicalStatusForConfirmation(ctx.context.stay_duration.confirmation_status),
      provenance: 'EXPLICIT',
      confidence: ctx.context.stay_duration.confidence,
      source_message_id: ctx.context.stay_duration.source_message_id,
      created_at: ctx.context.stay_duration.updated_at,
      updated_at: ctx.context.stay_duration.updated_at,
      confirmed_at: ctx.context.stay_duration.updated_at,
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
      value: {
        checkIn: d.check_in,
        checkOut: d.check_out,
        ...(typeof d.duration_nights === 'number' ? { duration_nights: d.duration_nights } : {}),
        formatted: d.check_in && d.check_out ? `${d.check_in} to ${d.check_out}` : undefined,
      },
      priority: 'MUST_HAVE',
      status: canonicalStatusForConfirmation(ctx.context.travel_dates.confirmation_status),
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
    nightly_budget: ctx.context.nightly_budget ? {
      amount: ctx.context.nightly_budget.value.amount,
      currency: ctx.context.nightly_budget.value.currency,
      scope: 'PER_NIGHT',
      is_derived: ctx.context.nightly_budget.value.is_derived,
      source: ctx.context.nightly_budget.value.source,
    } : null,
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
    clarifications: ctx.clarifications || {},
    suppress_saved_profile: Boolean(ctx.suppress_saved_profile),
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
