import crypto from 'crypto';

export interface CanonicalRequestParams {
  message: string;
  destination?: string;
  travelStyle?: string;
  familyMembers?: Array<{ relationship?: string; age?: number }>;
}

/**
 * Generates a deterministic canonical request hash for idempotency checking.
 * Strict Privacy Rule: Exact children's ages MUST NOT be stored in idempotency records.
 * Only aggregate traveler counts (e.g. childCount, adultCount) are included.
 */
export function generateCanonicalRequestHash(params: CanonicalRequestParams): string {
  const normalizedMessage = (params.message || '').trim();
  const normalizedDestination = (params.destination || '').trim().toLowerCase();
  const normalizedTravelStyle = (params.travelStyle || '').trim().toLowerCase();

  let childCount = 0;
  let adultCount = 0;

  if (Array.isArray(params.familyMembers)) {
    for (const member of params.familyMembers) {
      const rel = (member.relationship || '').toLowerCase();
      const age = typeof member.age === 'number' ? member.age : -1;
      if (rel.includes('child') || rel.includes('son') || rel.includes('daughter') || rel.includes('baby') || (age >= 0 && age < 18)) {
        childCount++;
      } else {
        adultCount++;
      }
    }
  }

  const canonicalPayload = {
    msg: normalizedMessage,
    dest: normalizedDestination,
    style: normalizedTravelStyle,
    adults: adultCount,
    children: childCount,
  };

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalPayload))
    .digest('hex');
}
