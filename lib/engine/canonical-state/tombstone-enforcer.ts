/**
 * HappyTraveler — Canonical Conversation State & Requirement Lifecycle Engine
 * Module: Generic Tombstone Enforcement Utility
 *
 * Implements Section 5 of Phase 2.2 specification.
 * Guarantees that explicitly removed requirements cannot be reintroduced through:
 *  - Historical message extraction
 *  - LLM-generated intent
 *  - Context merging
 *  - Preference inference
 *  - Recommendation preparation
 *
 * Operates generically across ALL travel requirement fields without hardcoded lists.
 */

import { CanonicalConversationState } from './types';
import { ParsedTripIntent } from '../types';

/**
 * Returns the set of all currently tombstoned fields in canonical conversation state.
 * A field is tombstoned if it exists in removed_requirements with status 'REMOVED'
 * and has NOT been subsequently re-added to active_requirements with status 'ACTIVE' or 'DETECTED'.
 */
export function getTombstonedFields(state?: CanonicalConversationState | null): Set<string> {
  const tombstoned = new Set<string>();
  if (!state?.removed_requirements) return tombstoned;

  const activeFields = new Set(
    Object.values(state.active_requirements || {})
      .filter((r) => r.status === 'ACTIVE' || r.status === 'DETECTED')
      .map((r) => r.field)
  );

  const removedReqs = Array.isArray(state.removed_requirements)
    ? state.removed_requirements
    : Object.values(state.removed_requirements || {});

  for (const removed of removedReqs) {
    if (removed?.status === 'REMOVED' && !activeFields.has(removed.field)) {
      tombstoned.add(removed.field);
    }
  }

  return tombstoned;
}

/**
 * Checks whether a specific field is currently tombstoned.
 */
export function isFieldTombstoned(
  field: string,
  state?: CanonicalConversationState | null
): boolean {
  if (!state) return false;
  const tombstoned = getTombstonedFields(state);
  const norm = field.toLowerCase().replace(/[\s_-]+/g, '');
  for (const tf of tombstoned) {
    if (tf.toLowerCase().replace(/[\s_-]+/g, '') === norm) return true;
  }
  return false;
}

/**
 * Generically and authoritatively suppresses any tombstoned requirement from ParsedTripIntent.
 * Operates across ALL fields dynamically, not only a hardcoded list of seven fields.
 */
export function applyGenericTombstoneSuppression<T extends Partial<ParsedTripIntent>>(
  intent: T,
  state?: CanonicalConversationState | null
): T {
  const tombstoned = getTombstonedFields(state);
  if (tombstoned.size === 0) return intent;

  for (const field of tombstoned) {
    const rawField = field.toLowerCase();
    const normalized = rawField.replace(/[\s_-]+/g, '');

    // 1. Destination
    if (rawField === 'destination') {
      intent.destination = null;
    }

    // 2. Budget
    if (rawField === 'budget') {
      intent.maxBudgetPerNight = null;
      intent.hasMandatoryBudget = false;
    }

    // 3. Category / Rating
    if (rawField === 'preferred_category' || rawField === 'category') {
      intent.preferredCategory = null;
    }
    if (rawField === 'rating' || rawField === 'min_rating') {
      intent.minRating = null;
    }

    // 4. Dynamic Boolean Flags on intent (e.g., requiresKitchen, requiresPool, requiresBeachfront, etc.)
    for (const prop of Object.keys(intent)) {
      const lowerProp = prop.toLowerCase();
      if (
        (lowerProp.startsWith('requires') || lowerProp.startsWith('has')) &&
        (lowerProp.includes(normalized) || normalized.includes(lowerProp.replace(/^(requires|has)/, '')))
      ) {
        (intent as any)[prop] = false;
      }
    }
    if (rawField === 'laundry') {
      (intent as any).requiresLaundry = false;
      (intent as any).requiresInSuiteLaundry = false;
      (intent as any).requiresInSuiteWasherDryer = false;
      (intent as any).requiresSharedGuestLaundry = false;
      (intent as any).requiresLaundryService = false;
    }
    if (rawField === 'kitchen') {
      (intent as any).requiresKitchen = false;
      (intent as any).requiresFullKitchen = false;
      (intent as any).requiresFullKitchenOnly = false;
      (intent as any).requiresKitchenetteOrFull = false;
    }
    if (rawField === 'connecting_rooms') {
      (intent as any).requiresConnectingRooms = false;
      (intent as any).requiresGuaranteedConnectingRooms = false;
    }

    // 5. Key Amenities List
    if (Array.isArray(intent.keyAmenities)) {
      intent.keyAmenities = intent.keyAmenities.filter((amenity) => {
        const normAmenity = amenity.toLowerCase().replace(/[\s_-]+/g, '');
        return !normAmenity.includes(normalized) && !normalized.includes(normAmenity);
      });
    }

    // 6. Mandatory Requirements List
    if (Array.isArray(intent.mandatoryRequirements)) {
      intent.mandatoryRequirements = intent.mandatoryRequirements.filter((req) => {
        const normReq = req.toLowerCase().replace(/[\s_-]+/g, '');
        return !normReq.includes(normalized) && !normalized.includes(normReq);
      });
    }

    // 7. Preference Requirements List
    if (Array.isArray(intent.preferenceRequirements)) {
      intent.preferenceRequirements = intent.preferenceRequirements.filter((pref) => {
        const normPref = pref.toLowerCase().replace(/[\s_-]+/g, '');
        return !normPref.includes(normalized) && !normalized.includes(normPref);
      });
    }
  }

  return intent;
}
