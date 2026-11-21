/**
 * HappyTraveler — Operation-Specific Readiness Evaluator
 *
 * Readiness is derived from the audited operation registry. Unsupported and
 * unknown operations fail closed. This module does not issue execution permission.
 */
import {
  CanonicalConversationState,
  OperationReadinessResult,
  RequirementField,
} from './types';
import { getActiveRequirementForField } from './lifecycle-engine';
import { getOperationPolicy } from './operation-registry';

export interface ReadinessOptions {
  comparisonTargets?: string[];
}

function hasUsableValue(field: RequirementField, value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (field === 'destination') {
    return typeof value === 'string' && value.trim().length > 0;
  }
  if (field === 'adults_count') {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1;
  }
  if (field === 'children_count') {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0;
  }
  if (field === 'kids_ages') {
    return Array.isArray(value) && value.length > 0 &&
      value.every((age) => typeof age === 'number' && Number.isInteger(age) && age >= 0 && age <= 17);
  }
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0;
  if (Array.isArray(value)) {
    return value.length > 0 && value.every((item) =>
      item !== null && item !== undefined &&
      (typeof item !== 'string' || item.trim().length > 0)
    );
  }
  if (typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>).length > 0;
  }
  return typeof value === 'boolean';
}

function formatRequirementValue(field: RequirementField, value: unknown): string {
  if (value === null || value === undefined) return 'not specified';
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ');
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.amount === 'number') {
      const scope = record.scope === 'PER_NIGHT' || record.scope === 'per_night' ? ' per night' : ' total for the stay';
      return `${record.amount}${scope}`;
    }
    if (typeof record.nights === 'number') return `${record.nights} nights`;
    if (record.checkIn || record.checkOut) return `${String(record.checkIn || 'unknown check-in')} to ${String(record.checkOut || 'unknown check-out')}`;
    return JSON.stringify(value) || String(value);
  }
  if (field === 'adults_count') return `${String(value)} adults`;
  if (field === 'children_count') return `${String(value)} children`;
  return String(value);
}

function clarificationForField(field: RequirementField, requirement?: ReturnType<typeof getActiveRequirementForField>): string {
  if (requirement?.status === 'PENDING_CONFIRMATION') {
    return `I understood your ${String(field).replace(/_/g, ' ')} as ${formatRequirementValue(field, requirement.value)}. Is that correct?`;
  }
  switch (field) {
    case 'destination':
      return 'Which city or destination are you planning to visit?';
    case 'comparison_targets':
      return 'Which two or more hotels would you like me to compare?';
    case 'dates':
      return 'What are your check-in and check-out dates?';
    case 'adults_count':
      return 'How many adults will be staying?';
    default:
      return `Could you clarify your requirement for ${String(field).replace(/_/g, ' ')}?`;
  }
}

function conflictClarification(state: CanonicalConversationState, field: RequirementField): string {
  const requirement = getActiveRequirementForField(state, field);
  if (!requirement) return `I found conflicting information about ${String(field).replace(/_/g, ' ')}. Which version should I use?`;
  const previous = formatRequirementValue(field, requirement.value);
  const incoming = formatRequirementValue(field, requirement.conflicting_value);
  return `I have two different values for your ${String(field).replace(/_/g, ' ')}: ${previous} and ${incoming}. Which one should I use?`;
}

function blockedResult(
  operation: string,
  status: OperationReadinessResult['status'],
  fields: RequirementField[],
  question: string,
  reason: string
): OperationReadinessResult {
  return {
    operation,
    status,
    missing_mandatory_fields: status === 'INSUFFICIENT_INPUT' ? fields : [],
    missing_recommended_fields: [],
    conflicted_fields: status === 'CONFLICTED' ? fields : [],
    clarification_needed: fields.length > 0
      ? { field: fields[0], suggested_question: question, reason }
      : undefined,
    can_proceed: false,
  };
}

/**
 * Evaluates readiness for a specific operation against canonical state.
 * Only conflicts relevant to that operation can block it.
 */
export function evaluateOperationReadiness(
  state: CanonicalConversationState,
  operation: string,
  options?: ReadinessOptions
): OperationReadinessResult {
  const policy = getOperationPolicy(operation);

  if (!policy || !policy.supported) {
    return {
      operation,
      status: 'UNSUPPORTED_OPERATION',
      missing_mandatory_fields: [],
      missing_recommended_fields: [],
      conflicted_fields: [],
      can_proceed: false,
      clarification_needed: undefined,
    };
  }

  const activeReqs = Object.values(state?.active_requirements || {});
  const relevantConflicts = activeReqs.filter(
    (requirement) =>
      requirement.status === 'CONFLICTED' &&
      policy.relevantConflictFields.includes(requirement.field)
  );
  if (relevantConflicts.length > 0) {
    const fields = [...new Set(relevantConflicts.map((requirement) => requirement.field))];
    return blockedResult(
      operation,
      'CONFLICTED',
      fields,
      conflictClarification(state, fields[0]),
      'Resolving a requirement conflict relevant to this operation'
    );
  }

  const missingMandatory: RequirementField[] = [];
  for (const field of policy.requiredFields) {
    if (field === 'comparison_targets') {
      const minimum = policy.minimumComparisonTargets ?? 2;
      const targets = [...new Set((options?.comparisonTargets || [])
        .filter((target): target is string => typeof target === 'string')
        .map((target) => target.trim())
        .filter(Boolean))];
      if (targets.length < minimum) missingMandatory.push(field);
      continue;
    }

    const requirement = getActiveRequirementForField(state, field);
    if (!requirement || requirement.status !== 'ACTIVE' || !hasUsableValue(field, requirement.value)) {
      missingMandatory.push(field);
    }
  }

  const missingRecommended = policy.recommendedFields.filter((field) => {
    const requirement = getActiveRequirementForField(state, field);
    return !requirement || !hasUsableValue(field, requirement.value);
  });

  if (missingMandatory.length > 0) {
    const firstMissing = missingMandatory[0];
    return {
      operation,
      status: 'INSUFFICIENT_INPUT',
      missing_mandatory_fields: missingMandatory,
      missing_recommended_fields: missingRecommended,
      conflicted_fields: [],
      clarification_needed: {
        field: firstMissing,
        suggested_question: clarificationForField(firstMissing, getActiveRequirementForField(state, firstMissing)),
        reason: `${String(firstMissing).replace(/_/g, ' ')} is required for ${operation}`,
      },
      can_proceed: false,
    };
  }

  return {
    operation,
    status: 'READY',
    missing_mandatory_fields: [],
    missing_recommended_fields: missingRecommended,
    conflicted_fields: [],
    can_proceed: true,
  };
}
