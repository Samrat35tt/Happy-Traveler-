/**
 * lib/family/context-api.ts
 *
 * Family Context API Contract for Downstream Engines (§9)
 *
 * Provides a structured, privacy-minimized family context payload to:
 * - Orchestration & Context Engine (§16)
 * - Knowledge & RAG Engine (§16)
 * - Recommendation & Eligibility Engine (§16)
 *
 * Enforces:
 * - Zero credentials, tokens, or private account fields exposed to LLM.
 * - Separation between confirmed traveler info, reusable preferences, and trip overrides.
 * - Minimum data principle.
 */

import {
  FamilyContextPayload,
  FamilyPreferences,
  PreferenceLevel,
  TripRecord,
} from './types';
import { evaluateFamilyComposition } from './composition-engine';
import { getFamilyById, listTrips } from './family-service';

export interface BuildContextOptions {
  tripId?: string;
  travelStartDate?: string | Date | null;
  tripSpecificOverrides?: FamilyPreferences;
}

/**
 * Builds the canonical FamilyContextPayload for a given family and optional trip.
 */
export async function buildFamilyContext(
  familyId: string,
  requestingUserId: string,
  options: BuildContextOptions = {},
  supabaseClient?: any
): Promise<FamilyContextPayload> {
  const family = await getFamilyById(familyId, requestingUserId, supabaseClient);
  if (!family) {
    throw new Error(`Family ${familyId} not found or access denied.`);
  }

  // 1. Resolve trip if tripId is provided
  let trip: TripRecord | null = null;
  if (options.tripId) {
    const trips = await listTrips(requestingUserId, familyId, supabaseClient);
    trip = trips.find(t => t.id === options.tripId) || null;
  }

  // 2. Resolve travel date: Trip start date takes precedence
  const travelStartDate = trip?.startDate || options.travelStartDate || null;

  // 3. Resolve active travelers:
  // If trip has specific travelerIds, filter to those travelers; otherwise use all family travelers
  let travelers = family.travelers || [];
  if (trip && trip.travelerIds && trip.travelerIds.length > 0) {
    const selectedIds = new Set(trip.travelerIds);
    travelers = travelers.filter(t => selectedIds.has(t.id));
  }

  // 4. Merge Preferences:
  // Reusable family preferences are preserved, but trip-specific overrides take precedence!
  const reusablePreferences = family.defaultPreferences || {};
  const tripOverrides = trip?.tripPreferences || options.tripSpecificOverrides || {};

  const mergedPreferences = mergeFamilyAndTripPreferences(reusablePreferences, tripOverrides);

  // 5. Evaluate Composition
  const composition = evaluateFamilyComposition(travelers, {
    travelStartDate,
    preferences: mergedPreferences,
  });

  // 6. Extract confirmed mandatory vs preferred amenities for RAG
  const mandatoryAmenities: string[] = [];
  const preferredAmenities: string[] = [];

  const addPref = (name: string, level?: PreferenceLevel) => {
    if (level === 'MANDATORY') mandatoryAmenities.push(name);
    else if (level === 'PREFERRED') preferredAmenities.push(name);
  };

  addPref('Kids Club', mergedPreferences.kidsClub?.level);
  addPref('Infant Care', mergedPreferences.infantCare?.level);
  addPref('Connecting Rooms', mergedPreferences.connectingRooms?.level);
  addPref('Shuttle', mergedPreferences.shuttle?.level);

  if (mergedPreferences.kitchen?.level) {
    addPref(`Kitchen: ${mergedPreferences.kitchen.value}`, mergedPreferences.kitchen.level);
  }
  if (mergedPreferences.laundry?.level) {
    addPref(`Laundry: ${mergedPreferences.laundry.value}`, mergedPreferences.laundry.level);
  }

  // 7. Structure Privacy-Minimized Payload
  return {
    familyId: family.id,
    familyDisplayName: family.displayName,
    composition,
    reusablePreferences,
    tripContext: trip
      ? {
          tripId: trip.id,
          destination: trip.destination,
          startDate: trip.startDate,
          endDate: trip.endDate,
          nights: trip.nights,
          budgetPerNight: trip.budgetPerNight ?? null,
          tripSpecificOverrides: tripOverrides,
        }
      : null,
    confirmedRequirements: {
      minCapacity: composition.roomOccupancyNeeds,
      mandatoryAmenities,
      preferredAmenities,
    },
    missingInformation: composition.missingInformation,
    dataFreshness: new Date().toISOString(),
    contextVersion: 1,
  };
}

/**
 * Safely merges reusable family preferences with trip-specific overrides.
 * Rule: Trip-specific overrides take precedence over reusable preferences.
 */
export function mergeFamilyAndTripPreferences(
  reusable: FamilyPreferences,
  overrides: FamilyPreferences
): FamilyPreferences {
  return {
    ...reusable,
    ...overrides,
    // Preserve custom preferences merge
    customPreferences: {
      ...(reusable.customPreferences || {}),
      ...(overrides.customPreferences || {}),
    },
  };
}
