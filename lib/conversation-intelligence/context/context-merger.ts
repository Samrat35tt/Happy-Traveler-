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
  ContextChangeType,
  RequirementHistoryEntry,
} from '../types';
import { ExtractedTripEntities } from '../extraction/entity-extractor';

export interface MergedContextResult {
  destination?: EntityMetadata<string>;
  travel_dates?: EntityMetadata<StructuredDates>;
  stay_duration_nights?: EntityMetadata<number>;
  travelers?: EntityMetadata<StructuredTravelers>;
  budget?: EntityMetadata<StructuredBudget>;
  trip_type?: EntityMetadata<string>;
  changes: ContextChangeType[];
  historyEntries: RequirementHistoryEntry[];
}

export function mergeContextEntities(
  existing: {
    destination?: EntityMetadata<string>;
    travel_dates?: EntityMetadata<StructuredDates>;
    stay_duration_nights?: EntityMetadata<number>;
    travelers?: EntityMetadata<StructuredTravelers>;
    budget?: EntityMetadata<StructuredBudget>;
    trip_type?: EntityMetadata<string>;
  },
  fresh: ExtractedTripEntities,
  turnMessageId: string | null = null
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

  // 3. Stay Duration Merge (independent from calendar dates)
  let stay_duration_nights = existing.stay_duration_nights;
  if (fresh.stay_duration_nights) {
    const previousNights = existing.stay_duration_nights?.value;
    const nextNights = fresh.stay_duration_nights.value;
    if (previousNights !== nextNights) {
      stay_duration_nights = fresh.stay_duration_nights;
      changes.push(previousNights === undefined ? 'DURATION_ADDED' : 'DURATION_UPDATED');
      historyEntries.push({
        event_id: genId(),
        field: 'stay_duration_nights',
        event: previousNights === undefined ? 'DETECTED' : 'VALUE_CHANGED',
        previous_value: previousNights,
        new_value: nextNights,
        occurred_at: now,
        source_message_id: turnMessageId,
      });
    }
  }

  // 4. Travelers Merge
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
      const isChanged = eT.adults !== fT.adults || eT.children_count !== fT.children_count || JSON.stringify(eT.children) !== JSON.stringify(fT.children);

      if (isChanged) {
        const mergedAdults = fT.adults > 0 ? fT.adults : (eT.adults > 0 ? eT.adults : 2);
        let mergedChildren = [...eT.children];
        let mergedCount = eT.children_count;

        const relationalChild = fT.children.find(c => c.target_ref);

        if (relationalChild && eT.children.length > 0) {
          const targetAge = relationalChild.age;
          if (relationalChild.target_ref === 'younger') {
            // Find index of youngest child
            let minIdx = 0;
            let minAge = mergedChildren[0]?.age ?? 999;
            for (let i = 1; i < mergedChildren.length; i++) {
              if ((mergedChildren[i]?.age ?? 999) < minAge) {
                minAge = mergedChildren[i]?.age ?? 999;
                minIdx = i;
              }
            }
            mergedChildren[minIdx] = {
              age: targetAge,
              age_band: relationalChild.age_band,
            };
          } else if (relationalChild.target_ref === 'older') {
            // Find index of oldest child
            let maxIdx = 0;
            let maxAge = mergedChildren[0]?.age ?? -1;
            for (let i = 1; i < mergedChildren.length; i++) {
              if ((mergedChildren[i]?.age ?? -1) > maxAge) {
                maxAge = mergedChildren[i]?.age ?? -1;
                maxIdx = i;
              }
            }
            mergedChildren[maxIdx] = {
              age: targetAge,
              age_band: relationalChild.age_band,
            };
          } else if (relationalChild.target_ref === 'first' && mergedChildren.length > 0) {
            mergedChildren[0] = {
              age: targetAge,
              age_band: relationalChild.age_band,
            };
          } else if (relationalChild.target_ref === 'second' && mergedChildren.length > 1) {
            mergedChildren[1] = {
              age: targetAge,
              age_band: relationalChild.age_band,
            };
          }
          mergedCount = eT.children_count;
        } else if (fT.children.length > 0) {
          if (fT.children_count > 0 && fT.children_count !== eT.children_count) {
            mergedChildren = fT.children;
            mergedCount = fT.children_count;
          } else if (fT.children.length === eT.children.length) {
            mergedChildren = fT.children;
            mergedCount = fT.children_count > 0 ? fT.children_count : eT.children_count;
          } else if (fT.children.length === 1 && eT.children.length > 1) {
            // Partial single child update: preserve untouched children
            const singleFresh = fT.children[0];
            let closestIdx = 0;
            let minDiff = 999;
            for (let i = 0; i < mergedChildren.length; i++) {
              const diff = Math.abs((mergedChildren[i]?.age ?? 0) - (singleFresh.age ?? 0));
              if (diff < minDiff) {
                minDiff = diff;
                closestIdx = i;
              }
            }
            mergedChildren[closestIdx] = singleFresh;
            mergedCount = eT.children_count;
          } else {
            mergedChildren = fT.children;
            mergedCount = fT.children_count > 0 ? fT.children_count : fT.children.length;
          }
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

  // 5. Budget Merge
  let budget = existing.budget;
  if (fresh.budget) {
    if (!existing.budget) {
      const duration = stay_duration_nights?.value ?? travel_dates?.value.duration_nights;
      const calculatedPerNight = fresh.budget.value.scope === 'total_stay'
        ? (duration && duration > 0 ? Math.round((fresh.budget.value.amount / duration) * 100) / 100 : undefined)
        : fresh.budget.value.amount;

      budget = {
        ...fresh.budget,
        value: {
          ...fresh.budget.value,
          calculated_per_night: calculatedPerNight,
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
      const resolvedScope = eB.scope || fB.scope;
      const resolvedDuration = stay_duration_nights?.value ?? travel_dates?.value.duration_nights;
      const calculatedPerNight = resolvedScope === 'total_stay'
        ? (resolvedDuration && resolvedDuration > 0 ? Math.round((fB.amount / resolvedDuration) * 100) / 100 : undefined)
        : fB.amount;

      const mergedBudgetValue: StructuredBudget = {
        amount: fB.amount,
        currency: fB.currency || eB.currency || 'USD',
        scope: resolvedScope,
        calculated_per_night: calculatedPerNight,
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

  // Recalculate derived nightly average whenever duration changes, even if budget did not.
  if (budget?.value.scope === 'total_stay') {
    const duration = stay_duration_nights?.value ?? travel_dates?.value.duration_nights;
    const recalculated = duration && duration > 0
      ? Math.round((budget.value.amount / duration) * 100) / 100
      : undefined;
    if (budget.value.calculated_per_night !== recalculated) {
      budget = {
        ...budget,
        value: { ...budget.value, calculated_per_night: recalculated },
        updated_at: now,
      };
    }
  }

  if (changes.length === 0) {
    changes.push('NO_CHANGE');
  }

  return {
    destination,
    travel_dates,
    stay_duration_nights,
    travelers,
    budget,
    trip_type: existing.trip_type,
    changes,
    historyEntries,
  };
}
