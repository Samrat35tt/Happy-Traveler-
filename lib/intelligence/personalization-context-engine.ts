/**
 * lib/intelligence/personalization-context-engine.ts
 *
 * HappyTraveler — Personalization Context Engine (Phase 3)
 *
 * Combines:
 * 1. Authenticated user profile & traveler context
 * 2. Family information
 * 3. Saved preferences
 * 4. Relevant historical context
 * 5. Current conversation requirements
 * 6. Current trip requirements
 *
 * Priority Rules:
 * - Rule 1: Explicit current-trip requirements take precedence over permanent profile preferences.
 * - Rule 2: Explicitly saved user preferences take precedence over weak behavioral signals.
 * - Rule 3: Mandatory requirements must remain mandatory.
 * - Rule 4: Missing information must remain UNKNOWN.
 * - Rule 5: Zero hallucination — AI must not invent family details.
 * - Rule 6: Profile changes must be reflected in future recommendations.
 * - Rule 7: Personal data must never cross user boundaries.
 */

import { StructuredTravelerContext, buildTravelerUnderstanding } from './traveler-understanding-engine';
import { ParsedTripIntent, StructuredTravelRequirementOutput } from '../engine/types';
import { isValidUserUuid } from '../auth/client-cache';

export interface PersonalizationContextPayload {
  personalizationActive: boolean;
  contextVersion?: number;
  userId: string | null;

  // Primary Traveler Identity
  primaryTraveler: {
    displayName: string | null;
    homeLocation: string | null;
    travelStyle: string | null;
    preferredLanguage: string;
  };

  // Effective Occupancy & Family
  effectiveOccupancy: {
    adultsCount: number;
    childrenCount: number;
    infantsCount: number;
    totalGuests: number;
    kidsAges: number[];
    ageBands: {
      infants: number;
      toddlers: number;
      children: number;
      teens: number;
      adults: number;
    };
    minCapacity: number;
    isMandatoryCapacity: boolean;
    isOverriddenByCurrentTrip: boolean;
    occupancySource: 'CURRENT_TRIP_OVERRIDE' | 'PROFILE_FAMILY' | 'DEFAULT';
  };

  // Effective Travel Preferences
  effectivePreferences: {
    preferredCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'Apartment' | 'All' | null;
    categorySource: 'CURRENT_TRIP' | 'PROFILE_PREFERENCE' | 'DEFAULT';
    maxBudgetPerNight: number | null;
    currency: string;
    budgetSource: 'CURRENT_TRIP' | 'PROFILE_PREFERENCE' | 'UNCONSTRAINED';
    isMandatoryBudget: boolean;

    // Kitchen & Laundry
    kitchen: {
      type: 'FULL_KITCHEN' | 'KITCHENETTE' | 'MICROWAVE_ONLY' | 'MINI_FRIDGE_ONLY' | 'REFRIGERATOR' | 'ANY_COOKING' | 'NONE' | 'UNKNOWN';
      isMandatory: boolean;
      source: 'CURRENT_TRIP' | 'PROFILE_PREFERENCE' | 'NONE';
    };
    laundry: {
      type: 'IN_SUITE_WASHER_DRYER' | 'IN_ROOM_LAUNDRY' | 'SHARED_GUEST_LAUNDRY' | 'LAUNDRY_SERVICE' | 'DRY_CLEANING' | 'ANY_LAUNDRY' | 'NONE' | 'UNKNOWN';
      isMandatory: boolean;
      source: 'CURRENT_TRIP' | 'PROFILE_PREFERENCE' | 'NONE';
    };

    // Family Amenities
    kidsClubRequired: boolean;
    kidsClubSource: 'CURRENT_TRIP' | 'PROFILE_PREFERENCE' | 'NONE';
    poolRequired: boolean;
    poolSource: 'CURRENT_TRIP' | 'PROFILE_PREFERENCE' | 'NONE';
    infantCareRequired: boolean;
    infantCareSource: 'CURRENT_TRIP' | 'PROFILE_PREFERENCE' | 'NONE';
    connectingRoomsRequired: boolean;
    connectingRoomsSource: 'CURRENT_TRIP' | 'PROFILE_PREFERENCE' | 'NONE';

    // Dietary & Accessibility
    dietaryRestrictions: string[];
    accessibilityNeeds: string[];
  };

  // Active Preferences Convenience View
  activePreferences: {
    travelStyle: string | null;
    maxBudgetPerNight: number | null;
    currency: string;
    preferredCategory: string | null;
    foodPreferences: string[];
    dietaryRestrictions: string[];
    accessibilityNeeds: string[];
  };

  // Explanation & Audit
  auditTrail: {
    appliedProfilePreferences: string[];
    currentTripOverrides: string[];
    reasonsForApplication: string[];
  };

  // Minimum Privacy Payload for LLM Context (Zero private account keys or unnecessary details)
  llmPromptSummary: string;
}

export interface BuildPersonalizationContextParams {
  userId?: string | null;
  travelerContext?: StructuredTravelerContext | null;
  travelerUnderstanding?: StructuredTravelerContext | null;
  phase6Output?: StructuredTravelRequirementOutput | null;
  currentIntent?: Partial<ParsedTripIntent> | null;
  currentTripRequirements?: Partial<ParsedTripIntent> | null;
  userMessage?: string;
  currentTripMessage?: string;
  supabaseClient?: any;
}

/**
 * Builds the canonical PersonalizationContextPayload by applying the 7 priority rules.
 */
export async function buildPersonalizationContext(
  params: BuildPersonalizationContextParams
): Promise<PersonalizationContextPayload> {
  const { userId, phase6Output, supabaseClient } = params;
  const currentIntent = params.currentIntent || params.currentTripRequirements || null;
  const userMessage = params.userMessage || params.currentTripMessage || '';

  // Resolve traveler understanding if userId is valid and travelerContext was not pre-built
  let travelerCtx: StructuredTravelerContext | null = params.travelerContext || params.travelerUnderstanding || null;
  if (!travelerCtx && userId && isValidUserUuid(userId)) {
    travelerCtx = await buildTravelerUnderstanding(userId, supabaseClient);
  }

  // If personalization is disabled by user setting or no traveler context:
  if (!travelerCtx || !travelerCtx.personalizationEnabled) {
    return buildUnpersonalizedContext(currentIntent, phase6Output);
  }

  const appliedProfilePreferences: string[] = [];
  const currentTripOverrides: string[] = [];
  const reasonsForApplication: string[] = [];

  const lowerMsg = (userMessage || '').toLowerCase();

  // ---------------------------------------------------------------------------
  // RULE 1: Current Trip Requirements Take Precedence Over Permanent Profile
  // ---------------------------------------------------------------------------
  // Check for explicit "adults only" or "just the two of us" or explicit guest count overrides in current message
  const isExplicitSolo = /\b(?:just\s+(?:for\s+)?me|solo|by\s+myself)\b/i.test(lowerMsg) ||
    Boolean(currentIntent && currentIntent.adultsCount === 1 && (currentIntent.childrenCount === 0 || (!currentIntent.childrenCount && (!currentIntent.kidsAges || currentIntent.kidsAges.length === 0))));

  const hasNoKidsOverride = /\b(?:no\s+(?:kids?|children)|just\s+(?:the\s+)?adults?|without\s+(?:kids?|children)|only\s+adults?|just\s+(?:my\s+)?partner\s+and\s+(?:me|i)|just\s+(?:the\s+)?two\s+of\s+us)\b/i.test(lowerMsg);

  const hasExplicitGuestCountInMessage = /\b(?:family of|party of|accommodate(?: a family of)?|sleeps?|capacity\s*of)\s*[0-9]+/i.test(lowerMsg) ||
    /\b[0-9]+\s*(?:people|guests|persons|adults?)\b/i.test(lowerMsg) ||
    Boolean(currentIntent && (typeof currentIntent.totalGuests === 'number' || (typeof currentIntent.adultsCount === 'number' && currentIntent.adultsCount > 0)));

  let effectiveAdults = 2;
  let effectiveChildren = 0;
  let effectiveInfants = 0;
  let effectiveKidsAges: number[] = [];
  let isOverriddenByCurrentTrip = false;
  let occupancySource: PersonalizationContextPayload['effectiveOccupancy']['occupancySource'] = 'DEFAULT';

  if (isExplicitSolo) {
    effectiveAdults = 1;
    effectiveChildren = 0;
    effectiveInfants = 0;
    effectiveKidsAges = [];
    isOverriddenByCurrentTrip = true;
    occupancySource = 'CURRENT_TRIP_OVERRIDE';
    currentTripOverrides.push('Solo traveler override applied for current trip per request.');
  } else if (hasNoKidsOverride) {
    effectiveAdults = currentIntent?.adultsCount || 2;
    effectiveChildren = 0;
    effectiveInfants = 0;
    effectiveKidsAges = [];
    isOverriddenByCurrentTrip = true;
    occupancySource = 'CURRENT_TRIP_OVERRIDE';
    currentTripOverrides.push('Adults-only override applied for current trip (children excluded per message).');
  } else if (hasExplicitGuestCountInMessage && currentIntent && (typeof currentIntent.totalGuests === 'number' || typeof currentIntent.adultsCount === 'number')) {
    // Current turn explicitly set occupancy
    effectiveAdults = currentIntent.adultsCount || (currentIntent.totalGuests ? currentIntent.totalGuests : 2);
    effectiveChildren = currentIntent.childrenCount || (currentIntent.kidsAges ? currentIntent.kidsAges.length : 0);
    effectiveInfants = currentIntent.requiresInfantCare ? 1 : 0;
    effectiveKidsAges = currentIntent.kidsAges || [];
    isOverriddenByCurrentTrip = true;
    occupancySource = 'CURRENT_TRIP_OVERRIDE';
    currentTripOverrides.push(`Current trip explicitly requested ${effectiveAdults + effectiveChildren} guests.`);
  } else if (travelerCtx.familyContext.hasFamilyMembers) {
    // Inherit from verified family members!
    effectiveAdults = travelerCtx.familyContext.adultsCount;
    effectiveChildren = travelerCtx.familyContext.childrenCount;
    effectiveInfants = travelerCtx.familyContext.infantsCount;
    effectiveKidsAges = travelerCtx.familyContext.travelers
      .filter(t => t.category === 'child' || t.category === 'infant')
      .map(t => t.age)
      .filter((a): a is number => typeof a === 'number');

    occupancySource = 'PROFILE_FAMILY';
    appliedProfilePreferences.push(`Applied registered family profile: ${effectiveAdults} adults, ${effectiveChildren} children.`);
    reasonsForApplication.push(`Accommodates registered family of ${effectiveAdults + effectiveChildren + effectiveInfants} without re-asking.`);
  } else if (currentIntent?.kidsAges && currentIntent.kidsAges.length > 0) {
    effectiveKidsAges = currentIntent.kidsAges;
    effectiveChildren = currentIntent.kidsAges.length;
    effectiveAdults = currentIntent.adultsCount || 2;
  }

  const effectiveTotalGuests = Math.max(1, effectiveAdults + effectiveChildren + effectiveInfants);
  const effectiveMinCapacity = effectiveTotalGuests;
  const isMandatoryCapacity = effectiveTotalGuests > 2;

  // Calculate age bands (strictly mutually exclusive and comprehensive across all ages)
  const effectiveAgeBands = {
    infants: effectiveKidsAges.filter(a => a < 2).length + (effectiveInfants && !effectiveKidsAges.some(a => a < 2) ? effectiveInfants : 0),
    toddlers: effectiveKidsAges.filter(a => a >= 2 && a < 4).length,
    children: effectiveKidsAges.filter(a => a >= 4 && a <= 12).length,
    teens: effectiveKidsAges.filter(a => a >= 13 && a <= 17).length,
    adults: effectiveAdults,
  };

  // ---------------------------------------------------------------------------
  // Budget Evaluation
  // ---------------------------------------------------------------------------
  let effectiveMaxBudget: number | null = null;
  let effectiveCurrency = 'USD';
  let budgetSource: PersonalizationContextPayload['effectivePreferences']['budgetSource'] = 'UNCONSTRAINED';
  let isMandatoryBudget = false;

  if (currentIntent?.maxBudgetPerNight && currentIntent.maxBudgetPerNight > 0) {
    effectiveMaxBudget = currentIntent.maxBudgetPerNight;
    budgetSource = 'CURRENT_TRIP';
    isMandatoryBudget = Boolean(currentIntent.hasMandatoryBudget);
    currentTripOverrides.push(`Current trip budget ($${effectiveMaxBudget}/night) applied.`);
  } else if (travelerCtx.primaryTraveler.budgetPreference.value.maxBudgetPerNight) {
    effectiveMaxBudget = travelerCtx.primaryTraveler.budgetPreference.value.maxBudgetPerNight;
    effectiveCurrency = travelerCtx.primaryTraveler.budgetPreference.value.currency || 'USD';
    budgetSource = 'PROFILE_PREFERENCE';
    isMandatoryBudget = false; // Profile budget is treated as soft preferred target unless trip sets hard limit
    appliedProfilePreferences.push(`Applied saved budget preference ($${effectiveMaxBudget}/night).`);
    reasonsForApplication.push(`Targets user preferred budget limit ($${effectiveMaxBudget}/night).`);
  }

  // ---------------------------------------------------------------------------
  // Accommodation Category & Style
  // ---------------------------------------------------------------------------
  let effectiveCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'Apartment' | 'All' | null = null;
  let categorySource: PersonalizationContextPayload['effectivePreferences']['categorySource'] = 'DEFAULT';

  if (currentIntent?.preferredCategory && currentIntent.preferredCategory !== 'All') {
    effectiveCategory = currentIntent.preferredCategory as any;
    categorySource = 'CURRENT_TRIP';
    currentTripOverrides.push(`Current trip requested category: ${effectiveCategory}.`);
  } else if (travelerCtx.primaryTraveler.accommodationPreferences.value.length > 0) {
    const rawCat = travelerCtx.primaryTraveler.accommodationPreferences.value[0];
    if (['Resort', 'Hotel', 'Villa', 'Boutique', 'Apartment'].includes(rawCat)) {
      effectiveCategory = rawCat as any;
      categorySource = 'PROFILE_PREFERENCE';
      appliedProfilePreferences.push(`Applied preferred accommodation category: ${effectiveCategory}.`);
    }
  }

  // ---------------------------------------------------------------------------
  // Kitchen & Laundry
  // ---------------------------------------------------------------------------
  let kitchenType: PersonalizationContextPayload['effectivePreferences']['kitchen']['type'] = 'NONE';
  let isMandatoryKitchen = false;
  let kitchenSource: PersonalizationContextPayload['effectivePreferences']['kitchen']['source'] = 'NONE';

  if (currentIntent?.requiresFullKitchenOnly || currentIntent?.requiresFullKitchen) {
    kitchenType = 'FULL_KITCHEN';
    isMandatoryKitchen = true;
    kitchenSource = 'CURRENT_TRIP';
  } else if (currentIntent?.requiresKitchenette) {
    kitchenType = 'KITCHENETTE';
    isMandatoryKitchen = true;
    kitchenSource = 'CURRENT_TRIP';
  } else if (currentIntent?.requiresKitchen || currentIntent?.requiresKitchenetteOrFull) {
    kitchenType = 'ANY_COOKING';
    isMandatoryKitchen = true;
    kitchenSource = 'CURRENT_TRIP';
  } else if (travelerCtx.familyContext.reusableFamilyPreferences.kitchen.value !== 'none') {
    const famKitchen = travelerCtx.familyContext.reusableFamilyPreferences.kitchen.value;
    kitchenType = famKitchen === 'full_kitchen' ? 'FULL_KITCHEN' : (famKitchen === 'kitchenette' ? 'KITCHENETTE' : 'ANY_COOKING');
    isMandatoryKitchen = Boolean(travelerCtx.familyContext.reusableFamilyPreferences.kitchen.isMandatory);
    kitchenSource = 'PROFILE_PREFERENCE';
    appliedProfilePreferences.push(`Applied reusable family kitchen preference: ${kitchenType}.`);
  }

  let laundryType: PersonalizationContextPayload['effectivePreferences']['laundry']['type'] = 'NONE';
  let isMandatoryLaundry = false;
  let laundrySource: PersonalizationContextPayload['effectivePreferences']['laundry']['source'] = 'NONE';

  if (currentIntent?.requiresInSuiteLaundry || currentIntent?.requiresInSuiteWasherDryer) {
    laundryType = 'IN_SUITE_WASHER_DRYER';
    isMandatoryLaundry = true;
    laundrySource = 'CURRENT_TRIP';
  } else if (currentIntent?.requiresSharedGuestLaundry) {
    laundryType = 'SHARED_GUEST_LAUNDRY';
    isMandatoryLaundry = true;
    laundrySource = 'CURRENT_TRIP';
  } else if (currentIntent?.requiresLaundry) {
    laundryType = 'ANY_LAUNDRY';
    isMandatoryLaundry = true;
    laundrySource = 'CURRENT_TRIP';
  } else if (travelerCtx.familyContext.reusableFamilyPreferences.laundry.value !== 'none') {
    const famLaundry = travelerCtx.familyContext.reusableFamilyPreferences.laundry.value;
    laundryType = famLaundry === 'in_suite' ? 'IN_SUITE_WASHER_DRYER' : 'SHARED_GUEST_LAUNDRY';
    isMandatoryLaundry = Boolean(travelerCtx.familyContext.reusableFamilyPreferences.laundry.isMandatory);
    laundrySource = 'PROFILE_PREFERENCE';
    appliedProfilePreferences.push(`Applied reusable family laundry preference: ${laundryType}.`);
  }

  // ---------------------------------------------------------------------------
  // Child & Family Amenities (Kids club, pool, infant care, connecting rooms)
  // ---------------------------------------------------------------------------
  let kidsClubRequired = false;
  let kidsClubSource: PersonalizationContextPayload['effectivePreferences']['kidsClubSource'] = 'NONE';
  if (currentIntent?.requiresKidsClub) {
    kidsClubRequired = true;
    kidsClubSource = 'CURRENT_TRIP';
  } else if (travelerCtx.familyContext.reusableFamilyPreferences.kidsClub.value) {
    kidsClubRequired = true;
    kidsClubSource = 'PROFILE_PREFERENCE';
    appliedProfilePreferences.push('Kids club prioritized for family travelers.');
  }

  let poolRequired = false;
  let poolSource: PersonalizationContextPayload['effectivePreferences']['poolSource'] = 'NONE';
  if (currentIntent?.requiresPool) {
    poolRequired = true;
    poolSource = 'CURRENT_TRIP';
  } else if (travelerCtx.familyContext.reusableFamilyPreferences.swimmingPool.value) {
    poolRequired = true;
    poolSource = 'PROFILE_PREFERENCE';
    appliedProfilePreferences.push('Swimming pool preference applied.');
  }

  let infantCareRequired = false;
  let infantCareSource: PersonalizationContextPayload['effectivePreferences']['infantCareSource'] = 'NONE';
  if (currentIntent?.requiresInfantCare || currentIntent?.requiresBabysitting || currentIntent?.requiresInfantCareOrBabysitting) {
    infantCareRequired = true;
    infantCareSource = 'CURRENT_TRIP';
  } else if (effectiveInfants > 0 || travelerCtx.familyContext.reusableFamilyPreferences.infantCare.value) {
    infantCareRequired = true;
    infantCareSource = 'PROFILE_PREFERENCE';
    appliedProfilePreferences.push('Infant care & baby gear prioritized.');
  }

  let connectingRoomsRequired = false;
  let connectingRoomsSource: PersonalizationContextPayload['effectivePreferences']['connectingRoomsSource'] = 'NONE';
  if (currentIntent?.requiresConnectingRooms || currentIntent?.requiresGuaranteedConnectingRooms) {
    connectingRoomsRequired = true;
    connectingRoomsSource = 'CURRENT_TRIP';
  } else if (travelerCtx.familyContext.reusableFamilyPreferences.connectingRooms.value) {
    connectingRoomsRequired = true;
    connectingRoomsSource = 'PROFILE_PREFERENCE';
    appliedProfilePreferences.push('Connecting rooms preference applied.');
  }

  // Dietary and accessibility
  const dietaryRestrictions = travelerCtx.primaryTraveler.foodAndDietaryRequirements.value || [];
  const accessibilityNeeds = travelerCtx.primaryTraveler.accessibilityRequirements.value || [];
  if (dietaryRestrictions.length > 0) {
    appliedProfilePreferences.push(`Dietary preferences: ${dietaryRestrictions.join(', ')}.`);
  }
  if (accessibilityNeeds.length > 0) {
    appliedProfilePreferences.push(`Accessibility requirements: ${accessibilityNeeds.join(', ')}.`);
  }

  // Build clean LLM summary
  const summaryParts: string[] = [];
  summaryParts.push(`Family Composition: ${effectiveAdults} adults, ${effectiveChildren} children, ${effectiveInfants} infants (Total party size: ${effectiveTotalGuests})`);
  if (effectiveKidsAges.length > 0) {
    summaryParts.push(`Children Ages: ${effectiveKidsAges.join(', ')}`);
  }
  if (travelerCtx.primaryTraveler.travelStyle.value) {
    summaryParts.push(`Travel Style: ${travelerCtx.primaryTraveler.travelStyle.value}`);
  }
  if (effectiveMaxBudget) {
    summaryParts.push(`Nightly Budget: $${effectiveMaxBudget} ${effectiveCurrency}`);
  }
  if (kitchenType !== 'NONE') {
    summaryParts.push(`Kitchen: ${kitchenType}`);
  }
  if (kidsClubRequired) {
    summaryParts.push('Kids Club: Preferred');
  }

  return {
    personalizationActive: true,
    userId: travelerCtx.userId,
    primaryTraveler: {
      displayName: travelerCtx.primaryTraveler.fullName,
      homeLocation: travelerCtx.primaryTraveler.homeLocation,
      travelStyle: travelerCtx.primaryTraveler.travelStyle.value,
      preferredLanguage: travelerCtx.primaryTraveler.preferredLanguage,
    },
    effectiveOccupancy: {
      adultsCount: effectiveAdults,
      childrenCount: effectiveChildren,
      infantsCount: effectiveInfants,
      totalGuests: effectiveTotalGuests,
      kidsAges: effectiveKidsAges,
      ageBands: effectiveAgeBands,
      minCapacity: effectiveMinCapacity,
      isMandatoryCapacity,
      isOverriddenByCurrentTrip,
      occupancySource,
    },
    effectivePreferences: {
      preferredCategory: effectiveCategory,
      categorySource,
      maxBudgetPerNight: effectiveMaxBudget,
      currency: effectiveCurrency,
      budgetSource,
      isMandatoryBudget,
      kitchen: {
        type: kitchenType,
        isMandatory: isMandatoryKitchen,
        source: kitchenSource,
      },
      laundry: {
        type: laundryType,
        isMandatory: isMandatoryLaundry,
        source: laundrySource,
      },
      kidsClubRequired,
      kidsClubSource,
      poolRequired,
      poolSource,
      infantCareRequired,
      infantCareSource,
      connectingRoomsRequired,
      connectingRoomsSource,
      dietaryRestrictions,
      accessibilityNeeds,
    },
    activePreferences: {
      travelStyle: travelerCtx.primaryTraveler.travelStyle.value,
      maxBudgetPerNight: effectiveMaxBudget,
      currency: effectiveCurrency,
      preferredCategory: effectiveCategory,
      foodPreferences: dietaryRestrictions,
      dietaryRestrictions,
      accessibilityNeeds,
    },
    auditTrail: {
      appliedProfilePreferences,
      currentTripOverrides,
      reasonsForApplication,
    },
    llmPromptSummary: summaryParts.join(' | '),
  };
}

function buildUnpersonalizedContext(
  currentIntent?: Partial<ParsedTripIntent> | null,
  phase6Output?: StructuredTravelRequirementOutput | null
): PersonalizationContextPayload {
  const adults = currentIntent?.adultsCount || 2;
  const kidsAges = currentIntent?.kidsAges || [];
  const children = currentIntent?.childrenCount || kidsAges.length;
  const infants = currentIntent?.requiresInfantCare ? 1 : 0;
  const totalGuests = (currentIntent?.totalGuests) || (adults + children + infants);

  return {
    personalizationActive: false,
    userId: null,
    primaryTraveler: {
      displayName: null,
      homeLocation: null,
      travelStyle: null,
      preferredLanguage: 'en',
    },
    effectiveOccupancy: {
      adultsCount: adults,
      childrenCount: children,
      infantsCount: infants,
      totalGuests,
      kidsAges,
      ageBands: {
        infants: kidsAges.filter(a => a < 2).length,
        toddlers: kidsAges.filter(a => a >= 2 && a < 4).length,
        children: kidsAges.filter(a => a >= 4 && a <= 12).length,
        teens: kidsAges.filter(a => a >= 13 && a <= 17).length,
        adults,
      },
      minCapacity: totalGuests,
      isMandatoryCapacity: totalGuests > 2,
      isOverriddenByCurrentTrip: false,
      occupancySource: 'DEFAULT',
    },
    effectivePreferences: {
      preferredCategory: (currentIntent?.preferredCategory as any) || null,
      categorySource: currentIntent?.preferredCategory ? 'CURRENT_TRIP' : 'DEFAULT',
      maxBudgetPerNight: currentIntent?.maxBudgetPerNight || null,
      currency: 'USD',
      budgetSource: currentIntent?.maxBudgetPerNight ? 'CURRENT_TRIP' : 'UNCONSTRAINED',
      isMandatoryBudget: Boolean(currentIntent?.hasMandatoryBudget),
      kitchen: {
        type: currentIntent?.requiresFullKitchen ? 'FULL_KITCHEN' : (currentIntent?.requiresKitchen ? 'ANY_COOKING' : 'NONE'),
        isMandatory: Boolean(currentIntent?.requiresFullKitchen || currentIntent?.requiresKitchen),
        source: currentIntent?.requiresKitchen ? 'CURRENT_TRIP' : 'NONE',
      },
      laundry: {
        type: currentIntent?.requiresInSuiteLaundry ? 'IN_SUITE_WASHER_DRYER' : (currentIntent?.requiresLaundry ? 'ANY_LAUNDRY' : 'NONE'),
        isMandatory: Boolean(currentIntent?.requiresInSuiteLaundry || currentIntent?.requiresLaundry),
        source: currentIntent?.requiresLaundry ? 'CURRENT_TRIP' : 'NONE',
      },
      kidsClubRequired: Boolean(currentIntent?.requiresKidsClub),
      kidsClubSource: currentIntent?.requiresKidsClub ? 'CURRENT_TRIP' : 'NONE',
      poolRequired: Boolean(currentIntent?.requiresPool),
      poolSource: currentIntent?.requiresPool ? 'CURRENT_TRIP' : 'NONE',
      infantCareRequired: Boolean(currentIntent?.requiresInfantCare),
      infantCareSource: currentIntent?.requiresInfantCare ? 'CURRENT_TRIP' : 'NONE',
      connectingRoomsRequired: Boolean(currentIntent?.requiresConnectingRooms),
      connectingRoomsSource: currentIntent?.requiresConnectingRooms ? 'CURRENT_TRIP' : 'NONE',
      dietaryRestrictions: [],
      accessibilityNeeds: [],
    },
    activePreferences: {
      travelStyle: null,
      maxBudgetPerNight: currentIntent?.maxBudgetPerNight || null,
      currency: 'USD',
      preferredCategory: (currentIntent?.preferredCategory as any) || null,
      foodPreferences: [],
      dietaryRestrictions: [],
      accessibilityNeeds: [],
    },
    auditTrail: {
      appliedProfilePreferences: [],
      currentTripOverrides: [],
      reasonsForApplication: [],
    },
    llmPromptSummary: 'Standard search without stored profile personalization.',
  };
}
