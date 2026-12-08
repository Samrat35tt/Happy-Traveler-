/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 04A: Context Merger
 *
 * Implements strict, deterministic merge rules for combining newly extracted entities
 * with historical conversation context.
 */

import {
  EntityMetadata,
  StructuredDates,
  StructuredTravelers,
  StructuredBudget,
  StructuredStayDuration,
  StructuredNightlyBudget,
  ContextChangeType,
  RequirementHistoryEntry,
} from '../types';
import { ExtractedTripEntities } from '../extraction/entity-extractor';

export interface MergedContextResult {
  destination?: EntityMetadata<string>;
  travel_dates?: EntityMetadata<StructuredDates>;
  stay_duration?: EntityMetadata<StructuredStayDuration>;
  travelers?: EntityMetadata<StructuredTravelers>;
  budget?: EntityMetadata<StructuredBudget>;
  nightly_budget?: EntityMetadata<StructuredNightlyBudget>;
  trip_type?: EntityMetadata<string>;
  changes: ContextChangeType[];
  historyEntries: RequirementHistoryEntry[];
}

export function mergeContextEntities(
  existing: {
    destination?: EntityMetadata<string>;
    travel_dates?: EntityMetadata<StructuredDates>;
    stay_duration?: EntityMetadata<StructuredStayDuration>;
    travelers?: EntityMetadata<StructuredTravelers>;
    budget?: EntityMetadata<StructuredBudget>;
    nightly_budget?: EntityMetadata<StructuredNightlyBudget>;
    trip_type?: EntityMetadata<string>;
  },
  fresh: ExtractedTripEntities,
  turnMessageId: string | null = null,
  userMessage: string = ''
): MergedContextResult {
  const now = new Date().toISOString();
  const changes: ContextChangeType[] = [];
  const historyEntries: RequirementHistoryEntry[] = [];

  // Helper for generating event ID
  const genId = () => `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  // 1. Destination Merge
  let destination = existing.destination;
  if (fresh.destination) {
    if (!existing.destination) {
      destination = fresh.destination;
      changes.push('DESTINATION_ADDED');
      historyEntries.push({
        event_id: genId(),
        field: 'destination',
        event: 'DETECTED',
        new_value: fresh.destination.value,
        occurred_at: now,
        source_message_id: turnMessageId,
      });
    } else if (existing.destination.value.toLowerCase() !== fresh.destination.value.toLowerCase()) {
      // Destination Correction / Update
      const prevVal = existing.destination.value;
      destination = fresh.destination;
      changes.push('DESTINATION_UPDATED');
      historyEntries.push({
        event_id: genId(),
        field: 'destination',
        event: 'VALUE_CHANGED',
        previous_value: prevVal,
        new_value: fresh.destination.value,
        occurred_at: now,
        source_message_id: turnMessageId,
      });
    }
  }

  // 2. Travel Dates Merge
  let travel_dates = existing.travel_dates;
  if (fresh.travel_dates) {
    if (!existing.travel_dates) {
      travel_dates = fresh.travel_dates;
      changes.push('DATES_ADDED');
      historyEntries.push({
        event_id: genId(),
        field: 'dates',
        event: 'DETECTED',
        new_value: fresh.travel_dates.value,
        occurred_at: now,
        source_message_id: turnMessageId,
      });
    } else {
      const eVal = existing.travel_dates.value;
      const fVal = fresh.travel_dates.value;
      const isChanged = eVal.check_in !== fVal.check_in || eVal.check_out !== fVal.check_out;

      if (isChanged) {
        travel_dates = fresh.travel_dates;
        changes.push('DATES_UPDATED');
        historyEntries.push({
          event_id: genId(),
          field: 'dates',
          event: 'VALUE_CHANGED',
          previous_value: eVal,
          new_value: fVal,
          occurred_at: now,
          source_message_id: turnMessageId,
        });
      }
    }
  }

  // 3. Travelers Merge
  let travelers = existing.travelers;
  if (fresh.travelers) {
    if (!existing.travelers) {
      travelers = {
        ...fresh.travelers,
        value: {
          ...fresh.travelers.value,
          adults: fresh.travelers.value.adults > 0 ? fresh.travelers.value.adults : 2,
        },
      };
      changes.push('TRAVELERS_ADDED');
      historyEntries.push({
        event_id: genId(),
        field: 'travelers',
        event: 'DETECTED',
        new_value: travelers.value,
        occurred_at: now,
        source_message_id: turnMessageId,
      });
    } else {
      const eT = existing.travelers.value;
      const fT = fresh.travelers.value;
      const explicitlyZeroChildren = /\b(?:no\s+(?:kids?|children)|zero\s+(?:kids?|children)|0\s*(?:kids?|children)|(?:kids?|children)\s*[:=]\s*0|adults?\s+only|only\s+adults?|without\s+(?:kids?|children)|just\s+(?:the\s+)?adults?|just\s+(?:my\s+)?partner\s+and\s+(?:me|i)|just\s+(?:the\s+)?two\s+of\s+us)\b/i.test(userMessage);
      const isChanged = explicitlyZeroChildren || eT.adults !== fT.adults || eT.children_count !== fT.children_count || JSON.stringify(eT.children) !== JSON.stringify(fT.children);

      if (isChanged) {
        // If fresh only has children or only adults, merge sensibly
        const mergedAdults = fT.adults > 0 ? fT.adults : eT.adults;
        const indexedAgeCorrection = userMessage.match(/\b(first|older|eldest|oldest|second|younger|youngest)\s+child\s+(?:is\s+(?:actually\s+)?|age(?:d)?\s*)([0-9]+)\b/i);
        let mergedChildren = explicitlyZeroChildren ? [] : (fT.children.length > 0 ? fT.children : eT.children);
        let mergedCount = explicitlyZeroChildren ? 0 : (fT.children_count > 0 ? fT.children_count : (fT.children.length > 0 ? fT.children.length : eT.children_count));
        // Keep children array length aligned when user explicitly reduces child count (e.g. 2 children -> 1 child)
        if (!explicitlyZeroChildren && fT.children_count > 0 && mergedChildren.length > mergedCount) {
          mergedChildren = mergedChildren.slice(0, mergedCount);
        }

        // Prefer structured relational references, then explicit natural-language child index corrections.
        const relationalChild = fT.children.find(c => c.target_ref);
        if (relationalChild && eT.children.length > 0) {
          const targetAge = relationalChild.age;
          mergedChildren = [...eT.children];
          let targetIndex = -1;
          if (relationalChild.target_ref === 'younger') {
            targetIndex = mergedChildren.reduce((best, child, index, arr) =>
              (child?.age ?? 999) < (arr[best]?.age ?? 999) ? index : best, 0);
          } else if (relationalChild.target_ref === 'older') {
            targetIndex = mergedChildren.reduce((best, child, index, arr) =>
              (child?.age ?? -1) > (arr[best]?.age ?? -1) ? index : best, 0);
          } else if (relationalChild.target_ref === 'first') targetIndex = 0;
          else if (relationalChild.target_ref === 'second') targetIndex = 1;
          if (targetIndex >= 0 && targetIndex < mergedChildren.length) {
            mergedChildren[targetIndex] = { age: targetAge, age_band: relationalChild.age_band };
          }
          mergedCount = eT.children_count;
        } else if (indexedAgeCorrection && fT.children.length === 1 && eT.children.length > 1) {
          const relation = indexedAgeCorrection[1].toLowerCase();
          const knownAges = eT.children
            .map((child, index) => ({ age: child.age, index }))
            .filter((item): item is { age: number; index: number } => typeof item.age === 'number');
          let childIndex = relation === 'second' ? 1 : 0;
          if (relation === 'younger' || relation === 'youngest') {
            childIndex = knownAges.length
              ? knownAges.reduce((best, item) => item.age < best.age ? item : best).index
              : eT.children.length - 1;
          } else if (relation === 'older' || relation === 'eldest' || relation === 'oldest') {
            childIndex = knownAges.length
              ? knownAges.reduce((best, item) => item.age > best.age ? item : best).index
              : 0;
          }
          mergedChildren = [...eT.children];
          if (childIndex >= 0 && childIndex < mergedChildren.length) {
            mergedChildren[childIndex] = fT.children[0];
          }
          mergedCount = eT.children_count;
        }

        travelers = {
          value: {
            adults: mergedAdults,
            children_count: mergedCount,
            children: mergedChildren,
          },
          source_message_id: turnMessageId,
          source_type: 'explicit',
          confidence: 0.98,
          confirmation_status: 'confirmed',
          updated_at: now,
        };

        changes.push('TRAVELERS_UPDATED');
        historyEntries.push({
          event_id: genId(),
          field: 'travelers',
          event: 'VALUE_CHANGED',
          previous_value: eT,
          new_value: travelers.value,
          occurred_at: now,
          source_message_id: turnMessageId,
        });
      }
    }
  }

  // 4. Independent Stay Duration Merge (supports explicit corrections).
  let stay_duration = existing.stay_duration;
  if (fresh.stay_duration) {
    const incoming = fresh.stay_duration.value;
    const previous = existing.stay_duration?.value;
    const changed = !previous || previous.nights !== incoming.nights || previous.days !== incoming.days;
    if (changed) {
      stay_duration = fresh.stay_duration;
      changes.push(previous ? 'DATES_UPDATED' : 'DATES_ADDED');
      historyEntries.push({
        event_id: genId(), field: 'stay_duration',
        event: previous ? 'VALUE_CHANGED' : 'DETECTED',
        previous_value: previous, new_value: incoming,
        occurred_at: now, source_message_id: turnMessageId,
      });
    }
  }

  // 4. Budget Merge
  let budget = existing.budget;
  if (fresh.budget) {
    if (!existing.budget) {
      budget = {
        ...fresh.budget,
        value: {
          ...fresh.budget.value,
        },
      };
      changes.push('BUDGET_ADDED');
      historyEntries.push({
        event_id: genId(),
        field: 'budget',
        event: 'DETECTED',
        new_value: budget.value,
        occurred_at: now,
        source_message_id: turnMessageId,
      });
    } else {
      const eB = existing.budget.value;
      const fB = fresh.budget.value;
      // Budget corrections must preserve the original scope unless explicitly overridden
      const resolvedScope = fB.scope !== 'unspecified' ? fB.scope : (eB.scope || fB.scope);
      const mergedBudgetValue: StructuredBudget = {
        amount: fB.amount,
        currency: fB.currency || eB.currency || 'USD',
        scope: resolvedScope,
      };

      if (eB.amount !== fB.amount || eB.scope !== resolvedScope) {
        budget = {
          value: mergedBudgetValue,
          source_message_id: turnMessageId,
          source_type: 'explicit',
          confidence: 0.98,
          confirmation_status: 'confirmed',
          updated_at: now,
        };
        changes.push('BUDGET_UPDATED');
        historyEntries.push({
          event_id: genId(),
          field: 'budget',
          event: 'VALUE_CHANGED',
          previous_value: eB,
          new_value: mergedBudgetValue,
          occurred_at: now,
          source_message_id: turnMessageId,
        });
      }
    }
  }

  // Derived/explicit nightly budget is a separate canonical entity; never write it into budget.value.
  let nightly_budget = existing.nightly_budget;
  if (budget) {
    const scope = budget.value.scope;
    if (scope === 'total_stay') {
      // Prefer an explicit stay duration; otherwise use the nights derived from check-in/check-out dates.
      const nights = stay_duration?.value.nights ?? travel_dates?.value.duration_nights;
      nightly_budget = nights && nights > 0 ? {
        value: {
          amount: Math.round((budget.value.amount / nights) * 100) / 100,
          currency: budget.value.currency || 'USD',
          scope: 'per_night',
          is_derived: true,
          source: 'calculated_average',
        },
        source_message_id: turnMessageId,
        source_type: 'inferred',
        confidence: 1,
        confirmation_status: 'detected',
        updated_at: now,
      } : undefined;
    } else if (scope === 'per_night') {
      nightly_budget = {
        value: {
          amount: budget.value.amount,
          currency: budget.value.currency || 'USD',
          scope: 'per_night',
          is_derived: false,
          source: 'user_explicit',
        },
        source_message_id: budget.source_message_id,
        source_type: 'explicit',
        confidence: budget.confidence,
        confirmation_status: budget.confirmation_status,
        updated_at: now,
      };
    } else {
      nightly_budget = undefined;
    }
  }

  if (changes.length === 0) {
    changes.push('NO_CHANGE');
  }

  return {
    destination,
    travel_dates,
    travelers,
    budget,
    nightly_budget,
    stay_duration,
    trip_type: existing.trip_type,
    changes,
    historyEntries,
  };
}
