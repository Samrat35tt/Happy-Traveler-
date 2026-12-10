/**
 * HappyTraveler — Canonical Review Field Definitions & Validation
 *
 * Aligns user review observations with the existing Admin Portal & Phase 4
 * canonical attribute keys (`lib/verification/attribute-registry.ts`), and
 * enforces strict non-inference across independent accessibility features.
 */

import type { ObservationAnswer, ObservationDomain, ReviewObservationDraft, ReviewSubmissionPayload } from './types';

export interface CanonicalReviewFieldSpec {
  domain: ObservationDomain;
  attributeKey: string;
  /** Maps to `hotel_attribute_verifications.attribute_key` / `hotels` column family */
  canonicalHotelAttribute: string;
  label: string;
  description: string;
}

export const ACCESSIBILITY_OBSERVATION_FIELDS: readonly CanonicalReviewFieldSpec[] = [
  {
    domain: 'accessibility',
    attributeKey: 'wheelchair_entrance',
    canonicalHotelAttribute: 'accessibility',
    label: 'Wheelchair-Accessible Entrance',
    description: 'Step-free or ramped main entrance with sufficient door width.',
  },
  {
    domain: 'accessibility',
    attributeKey: 'wheelchair_routes',
    canonicalHotelAttribute: 'accessibility',
    label: 'Wheelchair-Accessible Routes',
    description: 'Continuous smooth, wide paths through lobby, hallways, and dining.',
  },
  {
    domain: 'accessibility',
    attributeKey: 'step_free_areas',
    canonicalHotelAttribute: 'accessibility',
    label: 'Step-Free Public Areas',
    description: 'Public spaces (lobby, pool deck, restaurants) navigable without stairs.',
  },
  {
    domain: 'accessibility',
    attributeKey: 'accessible_bathroom',
    canonicalHotelAttribute: 'accessibility',
    label: 'Accessible Bathrooms',
    description: 'Roll-in shower or tub transfer, grab bars, and turning clearance.',
  },
  {
    domain: 'accessibility',
    attributeKey: 'elevator_access',
    canonicalHotelAttribute: 'accessibility',
    label: 'Elevator Access',
    description: 'Working elevators reaching guest floors and key amenities.',
  },
  {
    domain: 'accessibility',
    attributeKey: 'accessible_room',
    canonicalHotelAttribute: 'accessibility',
    label: 'Accessible Guest Rooms',
    description: 'Room layout, bed clearance, and doorways suitable for mobility devices.',
  },
  {
    domain: 'accessibility',
    attributeKey: 'accessible_parking',
    canonicalHotelAttribute: 'accessibility',
    label: 'Accessible Parking',
    description: 'Designated accessible parking spaces or step-free valet drop-off.',
  },
] as const;

export const FAMILY_AMENITY_OBSERVATION_FIELDS: readonly CanonicalReviewFieldSpec[] = [
  {
    domain: 'family_amenity',
    attributeKey: 'baby_gear',
    canonicalHotelAttribute: 'baby_gear',
    label: 'Cribs & Baby Cots',
    description: 'Crib, Pack \'n Play, or baby cot availability as requested.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'room_setup',
    canonicalHotelAttribute: 'room_setup',
    label: 'Family Rooms & Suite Capacity',
    description: 'Spacious family rooms/suites matching advertised guest capacity.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'connecting_rooms_status',
    canonicalHotelAttribute: 'connecting_rooms_status',
    label: 'Connecting Rooms',
    description: 'True interior connecting doors vs. adjacent rooms.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'kitchen_type',
    canonicalHotelAttribute: 'kitchen_type',
    label: 'Kitchen Facilities',
    description: 'Full kitchen vs. kitchenette vs. mini-fridge/microwave only.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'laundry_type',
    canonicalHotelAttribute: 'laundry_type',
    label: 'Laundry Facilities',
    description: 'In-suite washer/dryer vs. shared guest laundry vs. laundry service.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'pool_features',
    canonicalHotelAttribute: 'pool_features',
    label: 'Swimming Pools',
    description: 'Pool condition, heating, shallow/splash areas, or lifeguard presence.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'kids_club_age_range',
    canonicalHotelAttribute: 'kids_club_age_range',
    label: "Kids' Facilities & Club",
    description: 'Kids club, supervised activities, and observed age restrictions.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'parking',
    canonicalHotelAttribute: 'amenities',
    label: 'Parking',
    description: 'On-site self-parking or valet availability and clarity of fees.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'shuttle_transportation',
    canonicalHotelAttribute: 'shuttle_transportation',
    label: 'Transportation & Shuttles',
    description: 'Airport or attraction shuttle reliability and schedule.',
  },
  {
    domain: 'family_amenity',
    attributeKey: 'dining_allergy_info',
    canonicalHotelAttribute: 'dining_allergy_info',
    label: 'Dining & Allergy Facilities',
    description: 'On-site dining options and allergy/dietary accommodations.',
  },
] as const;

export const ALL_CANONICAL_REVIEW_FIELDS = [
  ...ACCESSIBILITY_OBSERVATION_FIELDS,
  ...FAMILY_AMENITY_OBSERVATION_FIELDS,
] as const;

const VALID_ANSWERS = new Set<ObservationAnswer>([
  'yes',
  'no',
  'not_sure',
  'not_applicable',
  'not_personally_checked',
]);

export function findCanonicalReviewField(
  domain: ObservationDomain,
  attributeKey: string
): CanonicalReviewFieldSpec | undefined {
  return ALL_CANONICAL_REVIEW_FIELDS.find(
    (f) => f.domain === domain && f.attributeKey === attributeKey
  );
}

/**
 * Validates that observations map strictly to canonical fields and never infer
 * one accessibility feature from another. Returns only explicitly supplied observations.
 */
export function sanitizeReviewObservations(
  observations: ReviewObservationDraft[] = []
): ReviewObservationDraft[] {
  const seen = new Set<string>();
  const clean: ReviewObservationDraft[] = [];

  for (const obs of observations) {
    if (!obs || !findCanonicalReviewField(obs.domain, obs.attributeKey)) continue;
    if (!VALID_ANSWERS.has(obs.answer)) continue;
    const key = `${obs.domain}:${obs.attributeKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push({
      domain: obs.domain,
      attributeKey: obs.attributeKey,
      answer: obs.answer,
      comment: typeof obs.comment === 'string' && obs.comment.trim() ? obs.comment.trim().slice(0, 1000) : null,
    });
  }

  return clean;
}

export function validateReviewSubmissionPayload(
  payload: ReviewSubmissionPayload
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!payload.hotelId && (!payload.suggestedHotelName || !payload.suggestedHotelName.trim())) {
    errors.push('Select an existing hotel or provide a suggested hotel name.');
  }
  if (!['Family', 'Couple', 'Solo', 'Business', 'Other'].includes(payload.travelType)) {
    errors.push('Travel type must be Family, Couple, Solo, Business, or Other.');
  }
  if (!Number.isInteger(payload.adultsCount) || payload.adultsCount < 1 || payload.adultsCount > 20) {
    errors.push('Adults count must be between 1 and 20.');
  }
  if (!Number.isInteger(payload.childrenCount) || payload.childrenCount < 0 || payload.childrenCount > 20) {
    errors.push('Children count must be between 0 and 20.');
  }

  const checkInMs = Date.parse(payload.checkInDate);
  const checkOutMs = Date.parse(payload.checkOutDate);
  if (Number.isNaN(checkInMs) || Number.isNaN(checkOutMs) || checkOutMs <= checkInMs) {
    errors.push('Check-out date must be after check-in date.');
  }

  if (!Number.isInteger(payload.overallRating) || payload.overallRating < 1 || payload.overallRating > 5) {
    errors.push('Overall rating must be an integer between 1 and 5.');
  }

  const subRatings = [
    payload.cleanlinessRating,
    payload.comfortRating,
    payload.staffRating,
    payload.valueRating,
    payload.locationRating,
  ];
  for (const r of subRatings) {
    if (r !== undefined && r !== null && (!Number.isInteger(r) || r < 1 || r > 5)) {
      errors.push('Optional sub-ratings must be integers between 1 and 5.');
      break;
    }
  }

  if (payload.submitMode === 'submit') {
    if (!payload.likedText || payload.likedText.trim().length < 10) {
      errors.push('Please share at least 10 characters describing your stay experience.');
    }
    if (!payload.consents?.confirmedOwnExperience) {
      errors.push('You must confirm this review reflects your own firsthand experience.');
    }
    if (!payload.consents?.acceptedGuidelines) {
      errors.push('You must accept the review guidelines before submitting.');
    }
  }

  return { valid: errors.length === 0, errors };
}
