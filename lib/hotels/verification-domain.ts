/**
 * Phase 4 verification and research domain contracts.
 *
 * Pure domain helpers only: this module has no database, filesystem, or network
 * dependencies, so callers can validate requests before persistence is wired.
 */

export const EVIDENCE_SOURCE_TYPES = [
  'OFFICIAL_PROPERTY',
  'OFFICIAL_BRAND',
  'BOOKING_PARTNER',
  'GOVERNMENT',
  'MANUAL',
  'OTHER',
] as const;

export type EvidenceSourceType = (typeof EVIDENCE_SOURCE_TYPES)[number];
export type EvidenceStatus = 'SUPPORTS' | 'CONTRADICTS' | 'INCONCLUSIVE';

export const VERIFICATION_STATUSES = [
  'UNVERIFIED',
  'IN_RESEARCH',
  'PENDING_REVIEW',
  'VERIFIED',
  'CONFLICT',
  'EXPIRED',
  'REJECTED',
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export type ResearchTaskStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'BLOCKED'
  | 'COMPLETED'
  | 'CANCELLED';
export type ResearchTaskPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export interface HotelEvidenceDraft {
  hotelId: string;
  attributeKey: string;
  claimValue: unknown;
  sourceType: EvidenceSourceType;
  sourceUrl?: string | null;
  sourceName?: string | null;
  sourcePublishedAt?: string | null;
  excerptOrObservation: string;
  evidenceStatus: EvidenceStatus;
  confidenceScore?: number | null;
}

export interface HotelEvidenceRecord extends HotelEvidenceDraft {
  id: string;
  retrievedAt: string;
  createdAt: string;
  createdBy?: string | null;
}

export interface HotelAttributeVerification {
  hotelId: string;
  attributeKey: string;
  status: VerificationStatus;
  lastVerifiedAt?: string | null;
  nextReviewAt?: string | null;
  verifiedBy?: string | null;
  verificationMethod?: string | null;
  decisionRationale?: string | null;
  updatedAt: string;
}

export interface HotelResearchTask {
  id: string;
  hotelId: string;
  attributeKey?: string | null;
  status: ResearchTaskStatus;
  priority: ResearchTaskPriority;
  reason: string;
  assignedTo?: string | null;
  dueAt?: string | null;
  completionNotes?: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface DomainValidationResult<T> {
  valid: boolean;
  value?: T;
  errors: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const nonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isNullableDate = (value: unknown): boolean =>
  value === undefined || value === null ||
  (typeof value === 'string' && !Number.isNaN(Date.parse(value)));

const isEvidenceSourceType = (value: unknown): value is EvidenceSourceType =>
  typeof value === 'string' &&
  (EVIDENCE_SOURCE_TYPES as readonly string[]).includes(value);

const isEvidenceStatus = (value: unknown): value is EvidenceStatus =>
  value === 'SUPPORTS' || value === 'CONTRADICTS' || value === 'INCONCLUSIVE';

/** Accept only absolute HTTP(S) source URLs; reject javascript:, data:, and relative URLs. */
export function isSafeEvidenceSourceUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') return false;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Validates untrusted request data before it is written to the evidence ledger.
 * This function intentionally does not assign or infer confidence scores.
 */
export function validateHotelEvidenceDraft(
  input: unknown
): DomainValidationResult<HotelEvidenceDraft> {
  if (!isRecord(input)) {
    return { valid: false, errors: ['Evidence payload must be an object.'] };
  }

  const errors: string[] = [];
  if (!nonEmptyString(input.hotelId)) errors.push('hotelId is required.');
  if (!nonEmptyString(input.attributeKey)) errors.push('attributeKey is required.');
  if (input.claimValue === undefined || input.claimValue === null) {
    errors.push('claimValue is required.');
  }
  if (!isEvidenceSourceType(input.sourceType)) errors.push('sourceType is invalid.');
  if (!nonEmptyString(input.excerptOrObservation)) {
    errors.push('excerptOrObservation is required.');
  }
  if (!isEvidenceStatus(input.evidenceStatus)) errors.push('evidenceStatus is invalid.');
  if (input.sourceUrl !== undefined && input.sourceUrl !== null &&
      !isSafeEvidenceSourceUrl(input.sourceUrl)) {
    errors.push('sourceUrl must be an absolute HTTP(S) URL without embedded credentials.');
  }
  if (input.sourcePublishedAt !== undefined &&
      !isNullableDate(input.sourcePublishedAt)) {
    errors.push('sourcePublishedAt must be a valid date or null.');
  }
  if (input.confidenceScore !== undefined && input.confidenceScore !== null &&
      (typeof input.confidenceScore !== 'number' ||
       !Number.isFinite(input.confidenceScore) ||
       input.confidenceScore < 0 ||
       input.confidenceScore > 100)) {
    errors.push('confidenceScore must be a number between 0 and 100, or null.');
  }
  if (input.sourceName !== undefined && input.sourceName !== null &&
      typeof input.sourceName !== 'string') {
    errors.push('sourceName must be a string or null.');
  }

  if (errors.length > 0) return { valid: false, errors };

  return {
    valid: true,
    errors: [],
    value: {
      hotelId: (input.hotelId as string).trim(),
      attributeKey: (input.attributeKey as string).trim(),
      claimValue: input.claimValue,
      sourceType: input.sourceType as EvidenceSourceType,
      sourceUrl: input.sourceUrl == null ? null : (input.sourceUrl as string).trim(),
      sourceName: input.sourceName == null ? null : (input.sourceName as string).trim(),
      sourcePublishedAt: input.sourcePublishedAt == null
        ? null
        : (input.sourcePublishedAt as string),
      excerptOrObservation: (input.excerptOrObservation as string).trim(),
      evidenceStatus: input.evidenceStatus as EvidenceStatus,
      confidenceScore: input.confidenceScore == null
        ? null
        : (input.confidenceScore as number),
    },
  };
}

/** A due review date at or before the supplied clock means the verification is stale. */
export function isVerificationPastDue(
  nextReviewAt: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!nextReviewAt) return false;
  const dueAt = Date.parse(nextReviewAt);
  return !Number.isNaN(dueAt) && dueAt <= now.getTime();
}
