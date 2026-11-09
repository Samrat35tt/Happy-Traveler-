/**
 * lib/matching/evidence-resolver.ts
 *
 * HappyTraveler Phase 7: Hotel Data & Evidence Resolution Engine (§8)
 *
 * Invariants:
 * - Claim-level evidence resolution with source typing:
 *   OFFICIAL | RESEARCHER | THIRD_PARTY | TRAVELER_EXPERIENCE | PARTNER_SUBMISSION | SYSTEM_DERIVED
 * - Verification status: VERIFIED | SAMPLE_DATA | UNVERIFIED | PENDING | CONFLICTING
 * - Differentiates verified facts from traveler experiences and partner claims
 * - Conflicting evidence resolution: preserves sources and flags material disagreements as CONFLICTING
 * - Freshness assessment and decoupling of Completeness vs Confidence
 */

import { HotelRecord, ClaimProvenance } from '../engine/types';
import {
  calculateClaimProvenance,
  calculateDataCompleteness,
  calculateDataConfidence,
  isSyntheticHotel,
  detectFieldConflict,
} from '../engine/rag-engine';
import { HotelDataQualityAssessment, EvidenceFreshness } from './types';

export interface ResolvedAttributeClaim<T = any> {
  attributeKey: string;
  value: T;
  verificationStatus: 'VERIFIED' | 'SAMPLE_DATA' | 'UNVERIFIED' | 'CONFLICTING' | 'UNKNOWN';
  sourceType: 'OFFICIAL' | 'RESEARCHER' | 'THIRD_PARTY' | 'TRAVELER_EXPERIENCE' | 'PARTNER_SUBMISSION' | 'SYSTEM_DERIVED';
  sourceUrl?: string | null;
  lastVerifiedAt?: string | null;
  confidenceScore: number; // 0.0 - 1.0
  isFresh: boolean;
  conflictNotes?: string;
}

export interface ResolvedHotelEvidence {
  hotelId: string;
  hotelName: string;
  isSynthetic: boolean;
  attributes: Record<string, ResolvedAttributeClaim>;
  dataQuality: HotelDataQualityAssessment;
  claimProvenance: Record<string, ClaimProvenance>;
}

/**
 * Evaluates whether an evidence timestamp is fresh based on configurable age.
 * Amenities / setup: 180 days; Pricing / availability: 30 days.
 */
export function evaluateEvidenceFreshness(
  timestamp?: string | null,
  maxAgeDays: number = 180
): EvidenceFreshness {
  if (!timestamp) return 'UNKNOWN';
  const parsed = Date.parse(timestamp);
  if (isNaN(parsed)) return 'UNKNOWN';

  const ageMs = Date.now() - parsed;
  const maxAgeMs = maxAgeDays * 24 * 60 * 60 * 1000;
  return ageMs <= maxAgeMs ? 'FRESH' : 'STALE';
}

/**
 * Helper to determine strict source typing and verification status conforming to Phase 4 & Phase 7 standards.
 */
export function determineAttributeSourceAndStatus(
  hotel: HotelRecord,
  hasValue: boolean,
  hasConflict: boolean,
  isSynthetic: boolean,
  attributeKey: string
): {
  sourceType: 'OFFICIAL' | 'RESEARCHER' | 'THIRD_PARTY' | 'TRAVELER_EXPERIENCE' | 'PARTNER_SUBMISSION' | 'SYSTEM_DERIVED';
  verificationStatus: 'VERIFIED' | 'SAMPLE_DATA' | 'UNVERIFIED' | 'CONFLICTING' | 'UNKNOWN';
  confidenceScore: number;
} {
  if (hasConflict) {
    return {
      sourceType: isSynthetic ? 'SYSTEM_DERIVED' : (hotel.official_source_url ? 'OFFICIAL' : 'THIRD_PARTY'),
      verificationStatus: 'CONFLICTING',
      confidenceScore: 0.2,
    };
  }

  if (!hasValue) {
    return {
      sourceType: isSynthetic ? 'SYSTEM_DERIVED' : 'THIRD_PARTY',
      verificationStatus: 'UNKNOWN',
      confidenceScore: 0.0,
    };
  }

  // Invariant 1: Synthetic / sample data never qualifies as production verification evidence
  // Invariant 2: SYSTEM_DERIVED information never automatically becomes VERIFIED
  if (isSynthetic || hotel.source === 'SYSTEM_DERIVED' || hotel.verification_status === 'SYNTHETIC') {
    return {
      sourceType: 'SYSTEM_DERIVED',
      verificationStatus: 'SAMPLE_DATA',
      confidenceScore: 0.5,
    };
  }

  // Invariant 3: Traveler experiences must remain separate from official hotel facts
  if (hotel.source === 'TRAVELER_EXPERIENCE' || hotel.source === 'USER_REVIEW') {
    return {
      sourceType: 'TRAVELER_EXPERIENCE',
      verificationStatus: 'UNVERIFIED',
      confidenceScore: 0.35,
    };
  }

  // Invariant 4: Partner submissions without explicit publication/approval remain UNVERIFIED
  if (hotel.source === 'PARTNER_SUBMISSION') {
    return {
      sourceType: 'PARTNER_SUBMISSION',
      verificationStatus: 'UNVERIFIED',
      confidenceScore: 0.45,
    };
  }

  // Invariant 5: Official domain ownership alone must not prove every claim unless verified and fresh
  const isFresh = evaluateEvidenceFreshness(hotel.last_verified_at) === 'FRESH';
  const isExplicitlyVerified = hotel.verification_status === 'VERIFIED' || hotel.verification_status === 'PUBLISHED';

  if (isExplicitlyVerified && isFresh) {
    return {
      sourceType: hotel.official_source_url ? 'OFFICIAL' : 'RESEARCHER',
      verificationStatus: 'VERIFIED',
      confidenceScore: 0.95,
    };
  }

  if (hotel.official_source_url) {
    return {
      sourceType: 'OFFICIAL',
      verificationStatus: isExplicitlyVerified ? 'VERIFIED' : 'UNVERIFIED',
      confidenceScore: isExplicitlyVerified ? 0.9 : 0.6,
    };
  }

  return {
    sourceType: 'THIRD_PARTY',
    verificationStatus: 'UNVERIFIED',
    confidenceScore: 0.5,
  };
}

/**
 * Resolves comprehensive evidence claims and data quality for a hotel candidate.
 */
export function resolveHotelEvidence(hotel: HotelRecord): ResolvedHotelEvidence {
  const isSynthetic = isSyntheticHotel(hotel);
  const claimProvenance = calculateClaimProvenance(hotel, isSynthetic);
  const completeness = calculateDataCompleteness(hotel);
  const confidence = calculateDataConfidence(hotel, isSynthetic);

  const attributes: Record<string, ResolvedAttributeClaim> = {};
  let conflictingEvidenceCount = 0;
  let verifiedCount = 0;
  let totalEvaluatedAttributes = 0;

  // 1. Room Setup & Capacity
  const hasCapacityConflict = detectFieldConflict(
    hotel.room_setup,
    [hotel.best_for],
    hotel.must_confirm_checklist || []
  );
  if (hasCapacityConflict) conflictingEvidenceCount++;

  const roomStatus = determineAttributeSourceAndStatus(
    hotel,
    Boolean(hotel.room_setup),
    hasCapacityConflict,
    isSynthetic,
    'room_setup'
  );

  const roomSetupClaim: ResolvedAttributeClaim = {
    attributeKey: 'room_setup',
    value: hotel.room_setup || null,
    verificationStatus: roomStatus.verificationStatus,
    sourceType: roomStatus.sourceType,
    sourceUrl: hotel.official_source_url || null,
    lastVerifiedAt: hotel.last_verified_at || null,
    confidenceScore: roomStatus.confidenceScore,
    isFresh: evaluateEvidenceFreshness(hotel.last_verified_at) === 'FRESH',
    conflictNotes: hasCapacityConflict ? 'Discrepancy detected between catalog descriptions' : undefined,
  };
  attributes['room_setup'] = roomSetupClaim;
  totalEvaluatedAttributes++;
  if (roomSetupClaim.verificationStatus === 'VERIFIED') verifiedCount++;

  // 2. Kitchen Facilities
  const hasKitchenConflict = detectFieldConflict(
    hotel.kitchen_type,
    [],
    hotel.must_confirm_checklist || []
  );
  if (hasKitchenConflict) conflictingEvidenceCount++;

  const kitchenStatus = determineAttributeSourceAndStatus(
    hotel,
    Boolean(hotel.kitchen_type),
    hasKitchenConflict,
    isSynthetic,
    'kitchen_type'
  );

  const kitchenClaim: ResolvedAttributeClaim = {
    attributeKey: 'kitchen_type',
    value: hotel.kitchen_type || null,
    verificationStatus: kitchenStatus.verificationStatus,
    sourceType: kitchenStatus.sourceType,
    sourceUrl: hotel.official_source_url || null,
    lastVerifiedAt: hotel.last_verified_at || null,
    confidenceScore: kitchenStatus.confidenceScore,
    isFresh: evaluateEvidenceFreshness(hotel.last_verified_at) === 'FRESH',
    conflictNotes: hasKitchenConflict ? 'Discrepancy detected in kitchen facility records' : undefined,
  };
  attributes['kitchen_type'] = kitchenClaim;
  totalEvaluatedAttributes++;
  if (kitchenClaim.verificationStatus === 'VERIFIED') verifiedCount++;

  // 3. Laundry Facilities
  const hasLaundryConflict = detectFieldConflict(
    hotel.laundry_type,
    [],
    hotel.must_confirm_checklist || []
  );
  if (hasLaundryConflict) conflictingEvidenceCount++;

  const laundryStatus = determineAttributeSourceAndStatus(
    hotel,
    Boolean(hotel.laundry_type),
    hasLaundryConflict,
    isSynthetic,
    'laundry_type'
  );

  const laundryClaim: ResolvedAttributeClaim = {
    attributeKey: 'laundry_type',
    value: hotel.laundry_type || null,
    verificationStatus: laundryStatus.verificationStatus,
    sourceType: laundryStatus.sourceType,
    sourceUrl: hotel.official_source_url || null,
    lastVerifiedAt: hotel.last_verified_at || null,
    confidenceScore: laundryStatus.confidenceScore,
    isFresh: evaluateEvidenceFreshness(hotel.last_verified_at) === 'FRESH',
    conflictNotes: hasLaundryConflict ? 'Discrepancy detected in laundry facility records' : undefined,
  };
  attributes['laundry_type'] = laundryClaim;
  totalEvaluatedAttributes++;
  if (laundryClaim.verificationStatus === 'VERIFIED') verifiedCount++;

  // 4. Connecting Rooms
  const hasConnectingConflict = detectFieldConflict(
    hotel.connecting_rooms_status,
    [],
    hotel.must_confirm_checklist || []
  );
  if (hasConnectingConflict) conflictingEvidenceCount++;

  const connectingStatus = determineAttributeSourceAndStatus(
    hotel,
    Boolean(hotel.connecting_rooms_status),
    hasConnectingConflict,
    isSynthetic,
    'connecting_rooms_status'
  );

  const isGuaranteed = hotel.connecting_rooms_status?.toLowerCase().includes('guaranteed');

  const connectingClaim: ResolvedAttributeClaim = {
    attributeKey: 'connecting_rooms_status',
    value: hotel.connecting_rooms_status || null,
    verificationStatus: hasConnectingConflict
      ? 'CONFLICTING'
      : (hotel.connecting_rooms_status
          ? (isGuaranteed ? connectingStatus.verificationStatus : 'UNVERIFIED')
          : 'UNKNOWN'),
    sourceType: connectingStatus.sourceType,
    sourceUrl: hotel.official_source_url || null,
    lastVerifiedAt: hotel.last_verified_at || null,
    confidenceScore: isGuaranteed ? connectingStatus.confidenceScore : 0.4,
    isFresh: evaluateEvidenceFreshness(hotel.last_verified_at) === 'FRESH',
    conflictNotes: hasConnectingConflict ? 'Contradictory connecting room policies recorded' : undefined,
  };
  attributes['connecting_rooms_status'] = connectingClaim;
  totalEvaluatedAttributes++;
  if (connectingClaim.verificationStatus === 'VERIFIED') verifiedCount++;

  // 5. Infant Care & Gear
  const hasInfantConflict = detectFieldConflict(
    hotel.infant_care_status,
    [],
    hotel.must_confirm_checklist || []
  );
  if (hasInfantConflict) conflictingEvidenceCount++;

  const infantStatus = determineAttributeSourceAndStatus(
    hotel,
    Boolean(hotel.infant_care_status),
    hasInfantConflict,
    isSynthetic,
    'infant_care_status'
  );

  const infantClaim: ResolvedAttributeClaim = {
    attributeKey: 'infant_care_status',
    value: hotel.infant_care_status || null,
    verificationStatus: infantStatus.verificationStatus,
    sourceType: infantStatus.sourceType,
    sourceUrl: hotel.official_source_url || null,
    lastVerifiedAt: hotel.last_verified_at || null,
    confidenceScore: infantStatus.confidenceScore,
    isFresh: evaluateEvidenceFreshness(hotel.last_verified_at) === 'FRESH',
    conflictNotes: hasInfantConflict ? 'Contradictory infant care policies recorded' : undefined,
  };
  attributes['infant_care_status'] = infantClaim;
  totalEvaluatedAttributes++;
  if (infantClaim.verificationStatus === 'VERIFIED') verifiedCount++;

  // 6. Kids Club & Activities
  const kidsClubStatus = determineAttributeSourceAndStatus(
    hotel,
    Boolean(hotel.kids_club_age_range),
    false,
    isSynthetic,
    'kids_club_age_range'
  );

  const kidsClubClaim: ResolvedAttributeClaim = {
    attributeKey: 'kids_club_age_range',
    value: hotel.kids_club_age_range || null,
    verificationStatus: kidsClubStatus.verificationStatus,
    sourceType: kidsClubStatus.sourceType,
    sourceUrl: hotel.official_source_url || null,
    lastVerifiedAt: hotel.last_verified_at || null,
    confidenceScore: kidsClubStatus.confidenceScore,
    isFresh: evaluateEvidenceFreshness(hotel.last_verified_at) === 'FRESH',
  };
  attributes['kids_club_age_range'] = kidsClubClaim;
  totalEvaluatedAttributes++;
  if (kidsClubClaim.verificationStatus === 'VERIFIED') verifiedCount++;

  // 7. Accessibility
  const accessStatus = determineAttributeSourceAndStatus(
    hotel,
    Boolean(hotel.accessibility),
    false,
    isSynthetic,
    'accessibility'
  );

  const accessibilityClaim: ResolvedAttributeClaim = {
    attributeKey: 'accessibility',
    value: hotel.accessibility || null,
    verificationStatus: accessStatus.verificationStatus,
    sourceType: accessStatus.sourceType,
    sourceUrl: hotel.official_source_url || null,
    lastVerifiedAt: hotel.last_verified_at || null,
    confidenceScore: accessStatus.confidenceScore,
    isFresh: evaluateEvidenceFreshness(hotel.last_verified_at) === 'FRESH',
  };
  attributes['accessibility'] = accessibilityClaim;
  totalEvaluatedAttributes++;
  if (accessibilityClaim.verificationStatus === 'VERIFIED') verifiedCount++;

  const verificationCoverage = totalEvaluatedAttributes > 0 ? (verifiedCount / totalEvaluatedAttributes) : 0.0;
  const freshnessStatus = evaluateEvidenceFreshness(hotel.last_verified_at);

  const dataQuality: HotelDataQualityAssessment = {
    evidenceCompleteness: Number((completeness.score / 100).toFixed(2)),
    dataConfidence: confidence,
    verificationCoverage: Number(verificationCoverage.toFixed(2)),
    conflictingEvidenceCount,
    unknownMandatoryCount: 0, // Populated during eligibility evaluation
    unknownPreferredCount: 0,
    freshnessStatus,
    lastVerifiedAt: hotel.last_verified_at || null,
    officialSourceUrl: hotel.official_source_url || null,
    isSynthetic,
  };

  return {
    hotelId: hotel.id,
    hotelName: hotel.name,
    isSynthetic,
    attributes,
    dataQuality,
    claimProvenance,
  };
}
