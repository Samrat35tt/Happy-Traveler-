/**
 * HappyTraveler — Phase 6: Response Intelligence
 * Module: Result Validator
 *
 * Validates specialist engine results before presenting them to the customer:
 *  - Ensures mandatory criteria were deterministically evaluated
 *  - Rejects synthetic records or unqualified hotels when mandatory criteria exist
 *  - Preserves unknown-evidence disclosures rather than inventing claims
 */

import { RecommendedHotel } from '../types';

export interface ResultValidationReport {
  valid: boolean;
  issues: string[];
  sanitizedHotels: RecommendedHotel[];
  unknownDisclosures: string[];
}

export function validateSpecialistResults(input: {
  hotels: RecommendedHotel[];
  hasMandatoryConstraints: boolean;
}): ResultValidationReport {
  const { hotels = [], hasMandatoryConstraints } = input;
  const issues: string[] = [];
  const unknownDisclosures: string[] = [];
  const sanitizedHotels: RecommendedHotel[] = [];

  for (const h of hotels) {
    if (!h || !h.id || !h.name) {
      issues.push('Dropped hotel record missing id or name.');
      continue;
    }
    if ((h as any).isSynthetic || (h as any).evaluationDetail?.isSynthetic) {
      issues.push(`Dropped synthetic hotel record: ${h.name}`);
      continue;
    }
    if (hasMandatoryConstraints) {
      const detail = h.evaluationDetail;
      if (!detail || detail.overallQualified !== true || detail.overallEligibilityStatus !== 'PASS') {
        issues.push(`Dropped unqualified hotel under mandatory constraints: ${h.name}`);
        continue;
      }
      if (Array.isArray(detail.requirementsNotMet) && detail.requirementsNotMet.length > 0) {
        issues.push(`Dropped hotel with failed mandatory requirements: ${h.name}`);
        continue;
      }
      if (Array.isArray(detail.requirementsConflict) && detail.requirementsConflict.length > 0) {
        issues.push(`Dropped hotel with conflicted evidence: ${h.name}`);
        continue;
      }
    }
    if (Array.isArray(h.evaluationDetail?.requirementsUnknown) && h.evaluationDetail.requirementsUnknown.length > 0) {
      unknownDisclosures.push(
        `${h.name}: ${h.evaluationDetail.requirementsUnknown.join('; ')}`
      );
    }
    sanitizedHotels.push(h);
  }

  return {
    valid: issues.length === 0,
    issues,
    sanitizedHotels,
    unknownDisclosures,
  };
}
