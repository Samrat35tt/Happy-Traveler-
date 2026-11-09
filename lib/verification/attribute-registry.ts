/**
 * HappyTraveler — Canonical Attribute Registry & Non-Equivalence Rules
 * 
 * Enforces:
 * 1. Controlled vocabulary for all hotel attributes.
 * 2. Strict non-equivalence invariants:
 *    - Mini-fridge != Full kitchen
 *    - Laundry service != In-suite washer and dryer
 *    - Kids activities != Supervised infant care
 *    - Elevator access != Wheelchair-accessible room
 *    - Bedroom count != Documented room capacity
 *    - Connecting rooms on request != Guaranteed connecting rooms
 * 3. Type validation and boundary checks.
 */

import { KitchenClassification, LaundryClassification } from '../engine/types';

export const CANONICAL_ATTRIBUTES = [
  'name',
  'destination',
  'location',
  'address',
  'category',
  'starting_price',
  'room_capacity',
  'room_setup',
  'kitchen_type',
  'laundry_type',
  'infant_care_status',
  'kids_club_age_range',
  'connecting_rooms_status',
  'accessibility',
  'pool_features',
  'teen_activities',
  'baby_gear',
  'shuttle_transportation',
  'dining_allergy_info',
  'amenities',
] as const;

export type CanonicalAttributeKey = typeof CANONICAL_ATTRIBUTES[number];

export const VALID_CATEGORIES = new Set([
  'Resort',
  'Hotel',
  'Villa',
  'Boutique',
  'Apartment',
]);

export const VALID_KITCHEN_TYPES = new Set<KitchenClassification>([
  'Full kitchen',
  'Kitchenette',
  'Mini-fridge only',
  'Microwave only',
  'No kitchen',
  'Unknown',
]);

export const VALID_LAUNDRY_TYPES = new Set<LaundryClassification>([
  'In-suite washer and dryer',
  'Shared guest laundry',
  'Laundry service',
  'Not available',
  'Unknown',
]);

export interface NormalizationValidationResult<T = any> {
  isValid: boolean;
  normalizedValue: T;
  rejectionReason?: string;
  isEquivalenceViolation?: boolean;
}

/**
 * Validates and normalizes kitchen claims.
 * Non-equivalence rule: Mini-fridge or Microwave does NOT equal Full kitchen.
 */
export function normalizeKitchenClaim(rawClaim: string): NormalizationValidationResult<KitchenClassification> {
  if (!rawClaim || typeof rawClaim !== 'string') {
    return { isValid: true, normalizedValue: 'Unknown' };
  }

  const lower = rawClaim.toLowerCase().trim();

  // Non-equivalence check: if input claims full kitchen but mentions only fridge or microwave
  if (lower.includes('full kitchen')) {
    if (lower.includes('mini-fridge only') || lower.includes('no stove')) {
      return {
        isValid: false,
        normalizedValue: 'Mini-fridge only',
        rejectionReason: 'Claim violation: Mini-fridge cannot be represented as a full kitchen.',
        isEquivalenceViolation: true,
      };
    }
    return { isValid: true, normalizedValue: 'Full kitchen' };
  }

  if (lower.includes('kitchenette') || lower.includes('wet bar')) {
    return { isValid: true, normalizedValue: 'Kitchenette' };
  }

  if (lower.includes('mini-fridge') || lower.includes('refrigerator') || lower.includes('fridge')) {
    return { isValid: true, normalizedValue: 'Mini-fridge only' };
  }

  if (lower.includes('microwave')) {
    return { isValid: true, normalizedValue: 'Microwave only' };
  }

  if (lower.includes('no kitchen') || lower.includes('none')) {
    return { isValid: true, normalizedValue: 'No kitchen' };
  }

  return { isValid: true, normalizedValue: 'Unknown' };
}

/**
 * Validates and normalizes laundry claims.
 * Non-equivalence rule: Laundry service does NOT equal In-suite washer and dryer.
 */
export function normalizeLaundryClaim(rawClaim: string): NormalizationValidationResult<LaundryClassification> {
  if (!rawClaim || typeof rawClaim !== 'string') {
    return { isValid: true, normalizedValue: 'Unknown' };
  }

  const lower = rawClaim.toLowerCase().trim();

  if (lower.includes('in-suite') || lower.includes('in-room washer') || lower.includes('in-unit washer')) {
    if (lower.includes('valet only') || lower.includes('offsite')) {
      return {
        isValid: false,
        normalizedValue: 'Laundry service',
        rejectionReason: 'Claim violation: Laundry service cannot be represented as an in-suite washer and dryer.',
        isEquivalenceViolation: true,
      };
    }
    return { isValid: true, normalizedValue: 'In-suite washer and dryer' };
  }

  if (lower.includes('shared') || lower.includes('guest laundry') || lower.includes('laundromat') || lower.includes('coin laundry')) {
    return { isValid: true, normalizedValue: 'Shared guest laundry' };
  }

  if (lower.includes('service') || lower.includes('valet laundry') || lower.includes('dry cleaning')) {
    return { isValid: true, normalizedValue: 'Laundry service' };
  }

  if (lower.includes('not available') || lower.includes('none') || lower.includes('no laundry')) {
    return { isValid: true, normalizedValue: 'Not available' };
  }

  return { isValid: true, normalizedValue: 'Unknown' };
}

/**
 * Validates connecting room claims.
 * Non-equivalence rule: "On request" does NOT equal "Guaranteed".
 */
export function normalizeConnectingRoomsClaim(rawClaim: string): NormalizationValidationResult<string> {
  if (!rawClaim || typeof rawClaim !== 'string') {
    return { isValid: true, normalizedValue: 'Unknown' };
  }

  const lower = rawClaim.toLowerCase().trim();

  if (lower.includes('guaranteed') || lower.includes('confirmed at booking')) {
    if (lower.includes('subject to availability') || lower.includes('on request') || lower.includes('not guaranteed')) {
      return {
        isValid: false,
        normalizedValue: 'Available on request (Not guaranteed)',
        rejectionReason: 'Claim violation: Connecting rooms on request cannot be represented as guaranteed.',
        isEquivalenceViolation: true,
      };
    }
    return { isValid: true, normalizedValue: 'Guaranteed connecting rooms' };
  }

  if (lower.includes('on request') || lower.includes('upon request') || lower.includes('subject to availability')) {
    return { isValid: true, normalizedValue: 'Available on request (Not guaranteed)' };
  }

  if (lower.includes('not available') || lower.includes('no connecting') || lower.includes('none')) {
    return { isValid: true, normalizedValue: 'Not available' };
  }

  return { isValid: true, normalizedValue: 'Unknown' };
}

/**
 * Validates infant care claims.
 * Non-equivalence rule: General kids activities do NOT equal supervised infant care.
 */
export function normalizeInfantCareClaim(rawClaim: string): NormalizationValidationResult<string> {
  if (!rawClaim || typeof rawClaim !== 'string') {
    return { isValid: true, normalizedValue: 'Unknown' };
  }

  const lower = rawClaim.toLowerCase().trim();

  if (lower.includes('supervised infant care') || lower.includes('nursery') || lower.includes('creche')) {
    return { isValid: true, normalizedValue: 'Supervised infant care available' };
  }

  if (lower.includes('babysitting') || lower.includes('childcare on request')) {
    return { isValid: true, normalizedValue: 'Babysitting on request' };
  }

  // Non-equivalence check: kids activities or pool is NOT infant care
  if (lower.includes('kids club') || lower.includes('activities') || lower.includes('crafts')) {
    return {
      isValid: false,
      normalizedValue: 'Children activities only (No infant care)',
      rejectionReason: 'Claim violation: General kids activities do not establish infant care or nursery services.',
      isEquivalenceViolation: true,
    };
  }

  if (lower.includes('not available') || lower.includes('none')) {
    return { isValid: true, normalizedValue: 'Not available' };
  }

  return { isValid: true, normalizedValue: 'Unknown' };
}

/**
 * Validates accessibility claims.
 * Non-equivalence rule: Elevator access does NOT establish a wheelchair-accessible room or roll-in shower.
 */
export function normalizeAccessibilityClaim(rawClaim: string): NormalizationValidationResult<string> {
  if (!rawClaim || typeof rawClaim !== 'string') {
    return { isValid: true, normalizedValue: 'Unknown' };
  }

  const lower = rawClaim.toLowerCase().trim();

  if (lower.includes('wheelchair-accessible room') || lower.includes('roll-in shower') || lower.includes('ada compliant room')) {
    return { isValid: true, normalizedValue: 'Documented wheelchair-accessible rooms' };
  }

  if (lower.includes('elevator only') || lower.includes('elevator access')) {
    return {
      isValid: false,
      normalizedValue: 'Elevator access only',
      rejectionReason: 'Claim violation: Elevator access alone does not establish room-level wheelchair accessibility.',
      isEquivalenceViolation: true,
    };
  }

  if (lower.includes('step-free public areas')) {
    return { isValid: true, normalizedValue: 'Step-free public areas only' };
  }

  return { isValid: true, normalizedValue: 'Unknown' };
}

/**
 * Validates room capacity claims.
 * Non-equivalence rule: Bedroom count does NOT establish documented room capacity.
 */
export function normalizeCapacityClaim(capacity: number | null | undefined, notes?: string): NormalizationValidationResult<number | null> {
  if (capacity === null || capacity === undefined || isNaN(capacity) || capacity <= 0) {
    return { isValid: true, normalizedValue: null };
  }

  if (notes) {
    const lower = notes.toLowerCase();
    if (
      (lower.includes('bedroom') && (lower.includes('estimated') || lower.includes('inferred') || lower.includes('count'))) ||
      lower.includes('bed count') ||
      lower.includes('estimated from bedrooms')
    ) {
      return {
        isValid: false,
        normalizedValue: null,
        rejectionReason: 'Claim violation: Bedroom count or bed estimates do not establish documented room capacity.',
        isEquivalenceViolation: true,
      };
    }
  }

  if (capacity > 30) {
    return {
      isValid: false,
      normalizedValue: null,
      rejectionReason: 'Validation error: Documented single-unit room capacity exceeds realistic boundary (max 30).',
    };
  }

  return { isValid: true, normalizedValue: Math.floor(capacity) };
}
