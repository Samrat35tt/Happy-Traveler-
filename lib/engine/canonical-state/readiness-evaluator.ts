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

function hasUsableValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function clarificationForField(field: RequirementField): string {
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
      `There appears to be a contradiction in your ${fields.map((field) => String(field).replace(/_/g, ' ')).join(' and ')}. Could you clarify?`,
      'Resolving a requirement conflict relevant to this operation'
    );
  }

  const missingMandatory: RequirementField[] = [];
  for (const field of policy.requiredFields) {
    if (field === 'comparison_targets') {
      const minimum = policy.minimumComparisonTargets ?? 2;
      const targets = [...new Set((options?.comparisonTargets || []).map((target) => target.trim()).filter(Boolean))];
      if (targets.length < minimum) missingMandatory.push(field);
      continue;
    }

    const requirement = getActiveRequirementForField(state, field);
    if (!requirement || requirement.status !== 'ACTIVE' || !hasUsableValue(requirement.value)) {
      missingMandatory.push(field);
    }
  }

  const missingRecommended = policy.recommendedFields.filter((field) => {
    const requirement = getActiveRequirementForField(state, field);
    return !requirement || !hasUsableValue(requirement.value);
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
        suggested_question: clarificationForField(firstMissing),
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
