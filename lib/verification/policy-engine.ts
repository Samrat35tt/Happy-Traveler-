/**
 * HappyTraveler — Verification Policy Engine
 * 
 * Implements attribute-specific verification policies:
 * - Room capacity: requires official website / room description, authority >= 90, manual review, TTL 180d
 * - Accessibility: requires official policy or verified stay, authority >= 85, manual review, TTL 180d
 * - Infant care: requires official policy, authority >= 85, manual review, TTL 120d
 * - Connecting rooms: requires official policy, authority >= 90, manual review, TTL 90d
 * - Kitchen / Laundry: authority >= 75, TTL 180d
 * - Starting price: authority >= 80, TTL 30d (highly dynamic!)
 * - General amenities: authority >= 70, TTL 180d
 */

import {
  AttributeVerificationPolicy,
  EvidenceRecord,
  EvidenceSourceType,
  SOURCE_AUTHORITY_WEIGHTS,
} from './types';

export const ATTRIBUTE_VERIFICATION_POLICIES: Record<string, AttributeVerificationPolicy> = {
  room_capacity: {
    attributeKey: 'room_capacity',
    acceptedSourceTypes: ['official_policy_page', 'official_website', 'room_description'],
    minimumSourceAuthority: 90,
    freshnessTtlDays: 180,
    requiresManualReview: true,
    allowTravelerOverride: false,
    description: 'Room capacity requires official property documentation with room-level occupancy limits.',
  },
  accessibility: {
    attributeKey: 'accessibility',
    acceptedSourceTypes: ['official_policy_page', 'official_website', 'facility_document', 'verified_stay'],
    minimumSourceAuthority: 85,
    freshnessTtlDays: 180,
    requiresManualReview: true,
    allowTravelerOverride: false,
    description: 'Wheelchair accessibility and ADA features require certified facility documentation or official policy.',
  },
  infant_care_status: {
    attributeKey: 'infant_care_status',
    acceptedSourceTypes: ['official_policy_page', 'official_website', 'facility_document'],
    minimumSourceAuthority: 85,
    freshnessTtlDays: 120,
    requiresManualReview: true,
    allowTravelerOverride: false,
    description: 'Infant care, cribs, and babysitting require verified property policy with age specifications.',
  },
  connecting_rooms_status: {
    attributeKey: 'connecting_rooms_status',
    acceptedSourceTypes: ['official_policy_page', 'official_website'],
    minimumSourceAuthority: 90,
    freshnessTtlDays: 90,
    requiresManualReview: true,
    allowTravelerOverride: false,
    description: 'Connecting room guarantees require direct official booking policy statements.',
  },
  kitchen_type: {
    attributeKey: 'kitchen_type',
    acceptedSourceTypes: ['official_policy_page', 'official_website', 'room_description', 'partner_submission'],
    minimumSourceAuthority: 75,
    freshnessTtlDays: 180,
    requiresManualReview: false,
    allowTravelerOverride: false,
    description: 'Kitchen equipment specifications require room description or partner confirmation.',
  },
  laundry_type: {
    attributeKey: 'laundry_type',
    acceptedSourceTypes: ['official_policy_page', 'official_website', 'room_description', 'partner_submission'],
    minimumSourceAuthority: 75,
    freshnessTtlDays: 180,
    requiresManualReview: false,
    allowTravelerOverride: false,
    description: 'In-suite washer vs guest laundry requires room description or official property amenities.',
  },
  starting_price: {
    attributeKey: 'starting_price',
    acceptedSourceTypes: ['official_website', 'partner_submission', 'trusted_third_party'],
    minimumSourceAuthority: 80,
    freshnessTtlDays: 30, // Dynamic pricing expires after 30 days
    requiresManualReview: false,
    allowTravelerOverride: false,
    description: 'Price rates are dynamic and require frequent reverification (30-day TTL).',
  },
  amenities: {
    attributeKey: 'amenities',
    acceptedSourceTypes: ['official_website', 'facility_document', 'partner_submission', 'trusted_third_party'],
    minimumSourceAuthority: 70,
    freshnessTtlDays: 180,
    requiresManualReview: false,
    allowTravelerOverride: false,
    description: 'General amenities (pools, fitness, parking) require trusted catalog or partner verification.',
  },
};

export const DEFAULT_FALLBACK_POLICY: AttributeVerificationPolicy = {
  attributeKey: 'default',
  acceptedSourceTypes: ['official_website', 'official_policy_page', 'partner_submission', 'research_team'],
  minimumSourceAuthority: 75,
  freshnessTtlDays: 180,
  requiresManualReview: false,
  allowTravelerOverride: false,
  description: 'Standard baseline attribute verification policy.',
};

export function getVerificationPolicy(attributeKey: string): AttributeVerificationPolicy {
  return ATTRIBUTE_VERIFICATION_POLICIES[attributeKey] || {
    ...DEFAULT_FALLBACK_POLICY,
    attributeKey,
  };
}

export interface PolicyEvaluationResult {
  isPolicySatisfied: boolean;
  policy: AttributeVerificationPolicy;
  failureReasons: string[];
  requiresManualReview: boolean;
}

/**
 * Deterministically evaluates an evidence record against its specific attribute policy.
 */
export function evaluateEvidenceAgainstPolicy(evidence: EvidenceRecord): PolicyEvaluationResult {
  const policy = getVerificationPolicy(evidence.attributeKey);
  const failureReasons: string[] = [];

  // 1. Check Source Type Acceptance
  if (!policy.acceptedSourceTypes.includes(evidence.sourceType)) {
    failureReasons.push(
      `Source type '${evidence.sourceType}' is not accepted for attribute '${evidence.attributeKey}'. Accepted types: ${policy.acceptedSourceTypes.join(', ')}`
    );
  }

  // 2. Check Source Authority Threshold
  const actualAuthority = evidence.sourceAuthority || SOURCE_AUTHORITY_WEIGHTS[evidence.sourceType] || 0;
  if (actualAuthority < policy.minimumSourceAuthority) {
    failureReasons.push(
      `Source authority score ${actualAuthority} is below minimum requirement ${policy.minimumSourceAuthority} for '${evidence.attributeKey}'.`
    );
  }

  // 3. Check Traveler Experience Override Invariant
  if (evidence.sourceType === 'traveler_experience' && !policy.allowTravelerOverride) {
    failureReasons.push(
      `Traveler experience source cannot establish positive verified claims for '${evidence.attributeKey}'.`
    );
  }

  // 4. Check Mandatory Raw Excerpt Provenance
  if (!evidence.rawExcerpt || evidence.rawExcerpt.trim().length < 5) {
    failureReasons.push('Evidence record is missing verifiable source excerpt or reference text.');
  }

  return {
    isPolicySatisfied: failureReasons.length === 0,
    policy,
    failureReasons,
    requiresManualReview: policy.requiresManualReview,
  };
}
