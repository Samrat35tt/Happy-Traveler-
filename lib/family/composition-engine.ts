/**
 * lib/family/composition-engine.ts
 *
 * Family Composition & Requirement Data Engine
 *
 * Implements §6 of Phase 5:
 * - Aggregates traveler records into structured family composition.
 * - Applies date-aware age calculation when travelStartDate is provided.
 * - Determines room occupancy needs, crib requirements, separate bed needs, and accessibility needs.
 * - Distinguishes confirmed traveler info from optional preferences and unknown data.
 * - Strict Hard Rule: Never infer bedroom count or hotel eligibility from composition alone.
 */

import { AgeBand, FamilyComposition, FamilyPreferences, TravelerRecord } from './types';
import { calculateAgeAtTravel } from './age-calculator';

export interface EvaluateCompositionOptions {
  travelStartDate?: string | Date | null;
  preferences?: FamilyPreferences;
}

/**
 * Evaluates a list of traveler records and returns structured FamilyComposition.
 */
export function evaluateFamilyComposition(
  travelers: TravelerRecord[],
  options: EvaluateCompositionOptions = {}
): FamilyComposition {
  const activeTravelers = (travelers || []).filter(t => t && t.status !== 'INACTIVE');

  let adultCount = 0;
  let childCount = 0;
  let infantCount = 0;
  let seniorCount = 0;

  const ageBands: AgeBand[] = [];
  const agesAtTravel: number[] = [];
  const accessibilityNeedsSet = new Set<string>();
  const missingInformation: string[] = [];

  let separateSleepingRequired = false;
  let connectingRoomsPreferred =
    Boolean(options.preferences?.connectingRooms?.value) ||
    options.preferences?.connectingRooms?.level === 'MANDATORY' ||
    options.preferences?.connectingRooms?.level === 'PREFERRED';
  let cribsRequired = 0;
  let hasUnknownAges = false;

  for (const t of activeTravelers) {
    // 1. Calculate date-aware age
    const ageResult = calculateAgeAtTravel(t, options.travelStartDate);
    ageBands.push(ageResult.ageBand);

    if (ageResult.ageAtTravel !== null) {
      agesAtTravel.push(ageResult.ageAtTravel);
    } else {
      hasUnknownAges = true;
      missingInformation.push(`Exact age unknown for ${t.displayName || t.category}`);
    }

    // 2. Categorization by Category and/or Age Band
    const cat = t.category ? t.category.toLowerCase() : '';
    const band = ageResult.ageBand;

    if (cat === 'infant' || band === 'infant_0_2') {
      infantCount++;
    } else if (cat === 'child' || band === 'toddler_2_4' || band === 'child_4_12' || band === 'teen_13_17') {
      childCount++;
    } else if (cat === 'senior' || band === 'senior_65_plus') {
      seniorCount++;
      adultCount++; // Seniors also count towards adult occupancy
    } else {
      adultCount++;
    }

    // 3. Accommodation requirements evaluation
    const accReqs = Array.isArray(t.accommodationRequirements)
      ? t.accommodationRequirements.map(r => String(r).toLowerCase())
      : [];

    if (accReqs.includes('crib') || band === 'infant_0_2') {
      cribsRequired++;
    }

    if (accReqs.includes('separate_bed') || accReqs.includes('own_room') || accReqs.includes('twin_bed')) {
      separateSleepingRequired = true;
    }

    if (accReqs.includes('connecting_room') || accReqs.includes('connecting_rooms')) {
      connectingRoomsPreferred = true;
    }

    // 4. Accessibility requirements evaluation
    const accessReqs = Array.isArray(t.accessibilityRequirements)
      ? t.accessibilityRequirements.map(a => String(a).toLowerCase())
      : [];

    for (const req of accessReqs) {
      if (req.includes('elevator')) accessibilityNeedsSet.add('elevator');
      if (req.includes('step') || req.includes('step_free')) accessibilityNeedsSet.add('step_free');
      if (req.includes('wheelchair') || req.includes('roll_in')) accessibilityNeedsSet.add('accessible_room');
      if (req.includes('bathroom') || req.includes('grab_bar')) accessibilityNeedsSet.add('accessible_bathroom');
    }
  }

  // Include family-level accessibility preferences if present
  if (options.preferences?.accessibility?.value && Array.isArray(options.preferences.accessibility.value)) {
    for (const feat of options.preferences.accessibility.value) {
      accessibilityNeedsSet.add(String(feat).toLowerCase());
    }
  }

  const totalTravelers = activeTravelers.length;

  // Minimum room occupancy needs:
  // Strictly verified headcount. Does NOT infer bedroom count!
  const roomOccupancyNeeds = totalTravelers;

  return {
    totalTravelers,
    adultCount,
    childCount,
    infantCount,
    seniorCount,
    ageBands,
    agesAtTravel,
    roomOccupancyNeeds,
    separateSleepingRequired,
    connectingRoomsPreferred,
    cribsRequired,
    accessibilityNeeds: Array.from(accessibilityNeedsSet),
    hasUnknownAges,
    missingInformation,
  };
}
