import crypto from 'crypto';

export interface CanonicalRequestParams {
  message: string;
  destination?: string;
  travelStyle?: string;
  familyMembers?: Array<{ relationship?: string; age?: number }>;
}

/**
 * Standard hotel-specific family & age-policy gates.
 * Evaluates in-memory eligibility outcomes across hotel catalog policy boundaries.
 * 
 * Strict Privacy Rule: Exact children's ages MUST NOT be stored in idempotency records.
 * Instead, the eligibility-relevant policy outcome vector is evaluated in memory
 * and deterministically hashed into the canonical request hash.
 */
export const HOTEL_AGE_POLICY_GATES = [
  { id: 'crib_under_2', match: (age: number) => age >= 0 && age < 2 },
  { id: 'infant_daycare_under_3', match: (age: number) => age >= 0 && age < 3 },
  { id: 'toddler_club_2_4', match: (age: number) => age >= 2 && age <= 4 },
  { id: 'preschool_club_3_5', match: (age: number) => age >= 3 && age <= 5 },
  { id: 'kids_club_4_12', match: (age: number) => age >= 4 && age <= 12 },
  { id: 'junior_kids_club_6_12', match: (age: number) => age >= 6 && age <= 12 },
  { id: 'upper_kids_club_8_12', match: (age: number) => age >= 8 && age <= 12 },
  { id: 'tween_program_10_14', match: (age: number) => age >= 10 && age <= 14 },
  { id: 'early_teen_12_15', match: (age: number) => age >= 12 && age <= 15 },
  { id: 'teen_club_13_17', match: (age: number) => age >= 13 && age <= 17 },
  { id: 'senior_teen_14_17', match: (age: number) => age >= 14 && age <= 17 },
] as const;

/**
 * Computes an in-memory policy eligibility signature for a child's age
 * without storing or exposing raw age values.
 */
export function computeChildPolicyOutcomeSignature(age: number): string {
  return HOTEL_AGE_POLICY_GATES.map((gate) => (gate.match(age) ? '1' : '0')).join('');
}

/**
 * Generates a deterministic canonical request hash for idempotency checking.
 * 
 * Guarantees:
 * 1. Behaviorally different hotel searches (different destinations, messages, travel styles,
 *    or children with differing hotel policy eligibility) generate different request hashes.
 * 2. Children of different ages within the same demographic band (e.g. child_4_12) whose
 *    hotel policy outcomes differ (e.g. age 5 vs age 8 for a 6–12 junior club) generate
 *    different request hashes to avoid invalid cache replays.
 * 3. Privacy is preserved: exact ages are evaluated in memory and NEVER stored in long-lived
 *    idempotency records.
 */
export function generateCanonicalRequestHash(params: CanonicalRequestParams): string {
  const normalizedMessage = (params.message || '').trim();
  const normalizedDestination = (params.destination || '').trim().toLowerCase();
  const normalizedTravelStyle = (params.travelStyle || '').trim().toLowerCase();

  let adultCount = 0;
  const childPolicySignatures: string[] = [];

  if (Array.isArray(params.familyMembers)) {
    for (const member of params.familyMembers) {
      const rel = (member.relationship || '').toLowerCase();
      const age = typeof member.age === 'number' ? member.age : -1;
      const isChild =
        rel.includes('child') ||
        rel.includes('son') ||
        rel.includes('daughter') ||
        rel.includes('baby') ||
        rel.includes('kid') ||
        rel.includes('teen') ||
        (age >= 0 && age < 18);

      if (isChild) {
        if (age >= 0) {
          childPolicySignatures.push(computeChildPolicyOutcomeSignature(age));
        } else {
          // Age unknown child: fallback to generic unknown child signature
          childPolicySignatures.push('unknown_age');
        }
      } else {
        adultCount++;
      }
    }
  }

  // Sort child signatures to ensure traveler order invariance
  childPolicySignatures.sort();

  const canonicalPayload = {
    msg: normalizedMessage,
    dest: normalizedDestination,
    style: normalizedTravelStyle,
    adults: adultCount,
    childPolicyOutcomes: childPolicySignatures,
  };

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalPayload))
    .digest('hex');
}
