/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 06: Requirement Classifier & Lifecycle Manager
 *
 * Manages requirement priorities (MUST_HAVE, PREFERRED, INFORMATIONAL, UNDECIDED)
 * and maintains auditable lifecycle transitions (DETECTED, CONFIRMED, UPDATED, REMOVED, CONTRADICTED).
 */

import {
  ExtractedRequirementItem,
  RequirementClassification,
  RequirementHistoryEntry,
} from '../types';

export interface RequirementMergeResult {
  activeRequirements: ExtractedRequirementItem[];
  removedRequirements: ExtractedRequirementItem[];
  historyEntries: RequirementHistoryEntry[];
}

export function mergeRequirementsWithLifecycle(
  existingActive: ExtractedRequirementItem[] = [],
  existingRemoved: ExtractedRequirementItem[] = [],
  freshRequirements: ExtractedRequirementItem[] = [],
  sourceMessageId: string | null = null
): RequirementMergeResult {
  const now = new Date().toISOString();
  const historyEntries: RequirementHistoryEntry[] = [];
  const activeMap = new Map<string, ExtractedRequirementItem>();
  const removedMap = new Map<string, ExtractedRequirementItem>();

  const genId = () => `req_evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  // Populate maps from existing
  for (const r of existingActive) {
    activeMap.set(r.field, { ...r });
  }
  for (const r of existingRemoved) {
    removedMap.set(r.field, { ...r });
  }

  // Process fresh requirements
  for (const fresh of freshRequirements) {
    const existing = activeMap.get(fresh.field);

    if (!existing) {
      // Check if was previously removed (tombstone)
      const wasRemoved = removedMap.get(fresh.field);
      if (wasRemoved) {
        // Explicit re-addition: resurrect from tombstone
        removedMap.delete(fresh.field);
        activeMap.set(fresh.field, {
          ...fresh,
          status: fresh.status || 'CONFIRMED',
          source_message_id: sourceMessageId,
          created_at: now,
          updated_at: now,
        });
        historyEntries.push({
          event_id: genId(),
          field: fresh.field,
          event: 'CONFIRMED',
          previous_value: wasRemoved.value,
          new_value: fresh.value,
          previous_priority: wasRemoved.classification,
          new_priority: fresh.classification,
          occurred_at: now,
          source_message_id: sourceMessageId,
        });
      } else {
        // Brand new requirement
        activeMap.set(fresh.field, {
          ...fresh,
          id: `req_${fresh.field}_${Date.now()}`,
          status: fresh.status || 'CONFIRMED',
          source_message_id: sourceMessageId,
          created_at: now,
          updated_at: now,
        });
        historyEntries.push({
          event_id: genId(),
          field: fresh.field,
          event: 'DETECTED',
          new_value: fresh.value,
          new_priority: fresh.classification,
          occurred_at: now,
          source_message_id: sourceMessageId,
        });
      }
    } else {
      // Existing requirement: check for priority or value change
      const isPriorityChanged = existing.classification !== fresh.classification;
      const isValueChanged = JSON.stringify(existing.value) !== JSON.stringify(fresh.value);

      if (isPriorityChanged || isValueChanged) {
        const prevPriority = existing.classification;
        const prevValue = existing.value;

        activeMap.set(fresh.field, {
          ...existing,
          value: fresh.value,
          classification: fresh.classification,
          status: 'UPDATED',
          confidence: Math.max(existing.confidence, fresh.confidence),
          source_message_id: sourceMessageId,
          updated_at: now,
        });

        historyEntries.push({
          event_id: genId(),
          field: fresh.field,
          event: isPriorityChanged ? 'PRIORITY_CHANGED' : 'VALUE_CHANGED',
          previous_value: prevValue,
          new_value: fresh.value,
          previous_priority: prevPriority,
          new_priority: fresh.classification,
          occurred_at: now,
          source_message_id: sourceMessageId,
        });
      }
    }
  }

  return {
    activeRequirements: Array.from(activeMap.values()),
    removedRequirements: Array.from(removedMap.values()),
    historyEntries,
  };
}

export function removeRequirementWithTombstone(
  activeRequirements: ExtractedRequirementItem[],
  removedRequirements: ExtractedRequirementItem[],
  fieldToRemove: string,
  sourceMessageId: string | null = null
): RequirementMergeResult {
  const now = new Date().toISOString();
  const historyEntries: RequirementHistoryEntry[] = [];
  const active: ExtractedRequirementItem[] = [];
  const removed = [...removedRequirements];

  let found = false;
  for (const r of activeRequirements) {
    if (r.field === fieldToRemove) {
      found = true;
      removed.push({
        ...r,
        status: 'REMOVED',
        updated_at: now,
      });
      historyEntries.push({
        event_id: `rm_evt_${Date.now()}`,
        field: r.field,
        event: 'REMOVED',
        previous_value: r.value,
        previous_priority: r.classification,
        occurred_at: now,
        source_message_id: sourceMessageId,
      });
    } else {
      active.push(r);
    }
  }

  // If requirement wasn't active, still record a tombstone in removed to prevent resurrection
  if (!found && !removed.some((r) => r.field === fieldToRemove)) {
    removed.push({
      id: `req_${fieldToRemove}_tombstone_${Date.now()}`,
      field: fieldToRemove,
      name: fieldToRemove,
      value: null,
      classification: 'INFORMATIONAL',
      status: 'REMOVED',
      confidence: 1.0,
      source_type: 'explicit',
      created_at: now,
      updated_at: now,
    });
    historyEntries.push({
      event_id: `rm_evt_${Date.now()}`,
      field: fieldToRemove,
      event: 'REMOVED',
      previous_value: null,
      previous_priority: 'INFORMATIONAL',
      occurred_at: now,
      source_message_id: sourceMessageId,
    });
  }

  return {
    activeRequirements: active,
    removedRequirements: removed,
    historyEntries,
  };
}
