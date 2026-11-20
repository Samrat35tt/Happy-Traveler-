/**
 * Phase 3 — Audited operation registry.
 *
 * This is the single policy catalogue for operation support, required inputs,
 * recommended inputs, and conflict relevance. It does not grant execution
 * permission; dispatch authorization is a later Phase 3 work package.
 */
import { RequirementField, TravelOperation } from './types';

export type OperationExecutionKind =
  | 'ANSWER'
  | 'DESTINATION_DISCOVERY'
  | 'DATABASE_SEARCH'
  | 'COMPARISON'
  | 'UNSUPPORTED';

export interface OperationPolicy {
  readonly supported: boolean;
  readonly executionKind: OperationExecutionKind;
  readonly requiredFields: readonly RequirementField[];
  readonly recommendedFields: readonly RequirementField[];
  readonly relevantConflictFields: readonly RequirementField[];
  readonly minimumComparisonTargets?: number;
  readonly unsupportedReason?: string;
}

const HOTEL_MATCHING_FIELDS: readonly RequirementField[] = [
  'destination',
  'adults_count',
  'children_count',
  'kids_ages',
  'party_composition',
  'budget',
  'budget_per_night',
  'budget_total_stay',
  'room_type',
  'connecting_rooms',
  'kitchen',
  'laundry',
  'pool',
  'parking',
  'kids_club',
  'infant_care',
  'accessibility',
  'pet_friendly',
  'beachfront',
];

export const OPERATION_REGISTRY: Readonly<Record<TravelOperation, OperationPolicy>> = {
  GENERAL_TRAVEL_QUESTION: {
    supported: true,
    executionKind: 'ANSWER',
    requiredFields: [],
    recommendedFields: [],
    relevantConflictFields: [],
  },
  DESTINATION_DISCOVERY: {
    supported: true,
    executionKind: 'DESTINATION_DISCOVERY',
    requiredFields: [],
    recommendedFields: [],
    relevantConflictFields: [],
  },
  HOTEL_DISCOVERY: {
    supported: true,
    executionKind: 'DATABASE_SEARCH',
    requiredFields: ['destination'],
    recommendedFields: ['adults_count'],
    relevantConflictFields: HOTEL_MATCHING_FIELDS,
  },
  HOTEL_INFORMATION: {
    supported: true,
    executionKind: 'ANSWER',
    requiredFields: [],
    recommendedFields: [],
    relevantConflictFields: [],
  },
  HOTEL_COMPARISON: {
    supported: true,
    executionKind: 'COMPARISON',
    requiredFields: ['comparison_targets'],
    recommendedFields: [],
    relevantConflictFields: ['comparison_targets'],
    minimumComparisonTargets: 2,
  },
  LIVE_AVAILABILITY: {
    supported: false,
    executionKind: 'UNSUPPORTED',
    requiredFields: [],
    recommendedFields: [],
    relevantConflictFields: [],
    unsupportedReason:
      'Live availability is not wired to a provider in the current chat execution path.',
  },
};

export function getOperationPolicy(operation: string): OperationPolicy | undefined {
  if (!Object.prototype.hasOwnProperty.call(OPERATION_REGISTRY, operation)) {
    return undefined;
  }
  return OPERATION_REGISTRY[operation as TravelOperation];
}

export function isSupportedOperation(operation: string): operation is TravelOperation {
  return getOperationPolicy(operation)?.supported === true;
}
