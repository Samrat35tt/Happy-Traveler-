/**
 * lib/matching/input-adapter.ts
 *
 * HappyTraveler Phase 7: Input Contract Validation & Adapter Layer (§5)
 *
 * Invariants:
 * - Consumes validated Phase 6 requirement contract (StructuredTravelRequirementOutput)
 *   or legacy ParsedTripIntent seamlessly.
 * - Extracts active requirements only; SUPERSEDED and CONFLICT requirements
 *   do not silently become confirmed.
 * - Separates MANDATORY constraints from PREFERRED and OPTIONAL preferences.
 * - Strictly preserves search authorization status.
 */

import {
  ParsedTripIntent,
  StructuredTravelRequirementOutput,
  RequirementPriority,
  RequirementCertainty,
} from '../engine/types';
import {
  MatchingInputRequirements,
  NormalizedRequirementItem,
  REQUIREMENT_CONTRACT_VERSION,
} from './types';
import type { PersonalizationContextPayload } from '../intelligence/personalization-context-engine';

export function normalizeMatchingRequirements(
  input: {
    phase6Output?: StructuredTravelRequirementOutput;
    legacyIntent?: Partial<ParsedTripIntent>;
    familyContext?: any;
    personalizationContext?: PersonalizationContextPayload;
    requestId?: string;
  }
): MatchingInputRequirements {
  const requestId = input.requestId || `REQ-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const p6 = input.phase6Output;
  const legacy = input.legacyIntent;
  const persCtx: PersonalizationContextPayload | undefined =
    input.personalizationContext ||
    (input.familyContext && input.familyContext.personalizationActive ? input.familyContext : undefined) ||
    input.familyContext?.personalizationContext;

  // 1. Destination Extraction
  let resolvedDestination: string | null = null;
  let rawMention: string | null = null;
  let destinationCertainty: RequirementCertainty = 'UNKNOWN';
  let alternatives: string[] = [];
  let isMultipleDest = false;

  if (p6?.travelIntent?.destination) {
    resolvedDestination = p6.travelIntent.destination.resolvedDestination || null;
    rawMention = p6.travelIntent.destination.rawMention || null;
    destinationCertainty = p6.travelIntent.destination.certainty || 'CONFIRMED';
    alternatives = p6.travelIntent.destination.alternatives || [];
    isMultipleDest = p6.travelIntent.destination.isMultiple || false;
  } else if (legacy?.destination) {
    resolvedDestination = legacy.destination;
    rawMention = legacy.destination;
    destinationCertainty = 'CONFIRMED';
  }

  // 2. Occupancy & Family Composition Extraction
  let adultsCount = 2;
  let childrenCount = 0;
  let infantsCount = 0;
  let totalGuests = 2;
  let kidsAges: number[] = [];
  let ageBands = {
    infants: 0,
    toddlers: 0,
    children: 0,
    teens: 0,
    adults: 2,
  };
  let minCapacity = 2;
  let isMandatoryCapacity = false;

  if (p6?.travelIntent?.familyComposition) {
    const fc = p6.travelIntent.familyComposition;
    adultsCount = fc.adultsCount ?? 2;
    childrenCount = fc.childrenCount ?? (fc.kidsAges ? fc.kidsAges.length : 0);
    infantsCount = fc.infantsCount ?? (fc.ageBands ? fc.ageBands.infants : 0);
    kidsAges = fc.kidsAges || [];
    if (fc.ageBands) {
      ageBands = { ...fc.ageBands };
    }
    totalGuests = fc.totalGuests ?? (adultsCount + childrenCount + infantsCount);
    minCapacity = p6.travelIntent.accommodation?.minCapacity ?? totalGuests;
    isMandatoryCapacity = totalGuests > 2 || (p6.travelIntent.accommodation?.minCapacity !== null && p6.travelIntent.accommodation?.minCapacity !== undefined);
  } else if (legacy && (legacy.totalGuests || (legacy.kidsAges && legacy.kidsAges.length > 0) || legacy.adultsCount || legacy.childrenCount || legacy.minRoomCapacity || legacy.hasMandatoryCapacity)) {
    // Current turn explicitly specified occupancy or room capacity constraint in legacy intent
    totalGuests = legacy.totalGuests || (legacy.kidsAges && legacy.kidsAges.length > 0 ? (legacy.adultsCount || 2) + legacy.kidsAges.length : (legacy.adultsCount || 2));
    kidsAges = legacy.kidsAges || [];
    childrenCount = kidsAges.length || legacy.childrenCount || 0;
    // Categorize kids into age bands
    kidsAges.forEach(age => {
      if (age < 2) {
        ageBands.infants++;
        infantsCount++;
      } else if (age < 4) {
        ageBands.toddlers++;
      } else if (age <= 12) {
        ageBands.children++;
      } else {
        ageBands.teens++;
      }
    });
    adultsCount = legacy.adultsCount || Math.max(1, totalGuests - childrenCount);
    ageBands.adults = adultsCount;
    minCapacity = legacy.minRoomCapacity || totalGuests;
    isMandatoryCapacity = Boolean(legacy.hasMandatoryCapacity || (legacy.minRoomCapacity && legacy.minRoomCapacity > 2));
  } else if (persCtx?.personalizationActive && persCtx.effectiveOccupancy.occupancySource === 'PROFILE_FAMILY') {
    // Inherit from verified family profile when current turn did not explicitly override
    adultsCount = persCtx.effectiveOccupancy.adultsCount;
    childrenCount = persCtx.effectiveOccupancy.childrenCount;
    infantsCount = persCtx.effectiveOccupancy.infantsCount;
    totalGuests = persCtx.effectiveOccupancy.totalGuests;
    kidsAges = [...persCtx.effectiveOccupancy.kidsAges];
    ageBands = { ...persCtx.effectiveOccupancy.ageBands };
    minCapacity = persCtx.effectiveOccupancy.minCapacity;
    isMandatoryCapacity = persCtx.effectiveOccupancy.isMandatoryCapacity;
  } else if (legacy) {
    // Default fallback legacy occupancy
    totalGuests = 2;
    adultsCount = 2;
    childrenCount = 0;
    infantsCount = 0;
    ageBands.adults = 2;
    minCapacity = 2;
    isMandatoryCapacity = false;
  }

  // 3. Budget Extraction
  let maxBudgetPerNight: number | null = null;
  let totalTripBudget: number | null = null;
  let currency = 'USD';
  let isMandatoryBudget = false;

  if (p6?.travelIntent?.budget) {
    const b = p6.travelIntent.budget;
    maxBudgetPerNight = b.approximateNightly ?? b.maxBudget ?? null;
    totalTripBudget = b.totalTripBudget ?? null;
    currency = b.currency || 'USD';
    isMandatoryBudget = !b.isFlexible && maxBudgetPerNight !== null && maxBudgetPerNight > 0;
  }
  if (legacy) {
    if (legacy.maxBudgetPerNight) {
      maxBudgetPerNight = legacy.maxBudgetPerNight;
    }
    if (legacy.hasMandatoryBudget === false) {
      isMandatoryBudget = false;
    } else if (legacy.hasMandatoryBudget || (legacy.maxBudgetPerNight && legacy.maxBudgetPerNight > 0)) {
      isMandatoryBudget = true;
    }
  }

  // 4. Accommodation Preferences
  let preferredCategory: 'Resort' | 'Hotel' | 'Villa' | 'Boutique' | 'Apartment' | 'All' | null = null;
  let categoryPriority: RequirementPriority = 'PREFERRED';
  let numberOfBedrooms: number | null = null;
  let bedroomsPriority: RequirementPriority = 'NOT_SPECIFIED';
  let connectingRooms: { requested: boolean; guaranteedRequired: boolean; priority: RequirementPriority } = {
    requested: false,
    guaranteedRequired: false,
    priority: 'NOT_SPECIFIED',
  };

  if (p6?.travelIntent?.accommodation) {
    const acc = p6.travelIntent.accommodation;
    preferredCategory = acc.hotelCategory || null;
    numberOfBedrooms = acc.numberOfBedrooms || null;
    if (numberOfBedrooms && numberOfBedrooms > 0) {
      bedroomsPriority = 'MANDATORY';
    }
    if (acc.connectingRooms?.requested) {
      connectingRooms = {
        requested: true,
        guaranteedRequired: acc.connectingRooms.guaranteedRequired,
        priority: acc.connectingRooms.priority,
      };
    }
  }
  if (legacy) {
    if (legacy.preferredCategory) {
      preferredCategory = legacy.preferredCategory;
    }
    if (legacy.requiresConnectingRooms || legacy.requiresGuaranteedConnectingRooms) {
      connectingRooms = {
        requested: true,
        guaranteedRequired: Boolean(legacy.requiresGuaranteedConnectingRooms),
        priority: 'MANDATORY',
      };
    }
  }

  // 5. Kitchen Requirement
  let kitchen: MatchingInputRequirements['kitchen'] = {
    type: 'NONE',
    priority: 'NOT_SPECIFIED',
  };

  if (p6?.travelIntent?.kitchen) {
    kitchen = {
      type: p6.travelIntent.kitchen.type,
      priority: p6.travelIntent.kitchen.priority,
    };
  } else if (legacy) {
    if (legacy.requiresFullKitchenOnly || legacy.requiresFullKitchen) {
      kitchen = { type: 'FULL_KITCHEN', priority: 'MANDATORY' };
    } else if (legacy.requiresKitchenette) {
      kitchen = { type: 'KITCHENETTE', priority: 'MANDATORY' };
    } else if (legacy.requiresMiniFridgeOnly) {
      kitchen = { type: 'MINI_FRIDGE_ONLY', priority: 'MANDATORY' };
    } else if (legacy.requiresMicrowaveOnly) {
      kitchen = { type: 'MICROWAVE_ONLY', priority: 'MANDATORY' };
    } else if (legacy.requiresKitchenetteOrFull || legacy.requiresKitchen) {
      kitchen = { type: 'ANY_COOKING', priority: 'MANDATORY' };
    }
  }

  // 6. Laundry Requirement
  let laundry: MatchingInputRequirements['laundry'] = {
    type: 'NONE',
    priority: 'NOT_SPECIFIED',
  };

  if (p6?.travelIntent?.laundry) {
    laundry = {
      type: p6.travelIntent.laundry.type,
      priority: p6.travelIntent.laundry.priority,
    };
  } else if (legacy) {
    if (legacy.requiresInSuiteLaundry || legacy.requiresInSuiteWasherDryer) {
      laundry = { type: 'IN_SUITE_WASHER_DRYER', priority: 'MANDATORY' };
    } else if (legacy.requiresSharedGuestLaundry) {
      laundry = { type: 'SHARED_GUEST_LAUNDRY', priority: 'MANDATORY' };
    } else if (legacy.requiresLaundryService) {
      laundry = { type: 'LAUNDRY_SERVICE', priority: 'MANDATORY' };
    } else if (legacy.requiresLaundry) {
      laundry = { type: 'ANY_LAUNDRY', priority: 'MANDATORY' };
    }
  }

  // 7. Kids & Family Facilities
  let kidsFacilities: MatchingInputRequirements['kidsFacilities'] = {
    kidsClub: { requested: false, priority: 'NOT_SPECIFIED' },
    teenActivities: { requested: false, priority: 'NOT_SPECIFIED' },
    pool: { requested: false, kidsPoolRequired: false, priority: 'NOT_SPECIFIED' },
  };

  if (p6?.travelIntent?.kidsFacilities) {
    kidsFacilities = {
      kidsClub: { ...p6.travelIntent.kidsFacilities.kidsClub },
      teenActivities: { ...p6.travelIntent.kidsFacilities.teenActivities },
      pool: { ...p6.travelIntent.kidsFacilities.pool },
    };
  } else if (legacy) {
    if (legacy.requiresKidsClub) {
      kidsFacilities.kidsClub = { requested: true, priority: 'MANDATORY' };
    }
    if (legacy.requiresPool) {
      kidsFacilities.pool = { requested: true, kidsPoolRequired: false, priority: 'MANDATORY' };
    }
    if (legacy.requiresActivities || legacy.requiresChildrenActivities || legacy.requiresFamilyActivities) {
      kidsFacilities.teenActivities = { requested: true, priority: 'PREFERRED' };
    }
  }

  // 8. Infant Care
  let infantCare: MatchingInputRequirements['infantCare'] = {
    infantCareService: { requested: false, supervisedRequired: false, priority: 'NOT_SPECIFIED' },
    babysitting: { requested: false, priority: 'NOT_SPECIFIED' },
    cribOrCot: { requested: false, type: 'ANY', priority: 'NOT_SPECIFIED' },
  };

  if (p6?.travelIntent?.infantCare) {
    infantCare = {
      infantCareService: { ...p6.travelIntent.infantCare.infantCare },
      babysitting: { ...p6.travelIntent.infantCare.babysitting },
      cribOrCot: {
        requested: p6.travelIntent.infantCare.cribOrCot.requested,
        type: p6.travelIntent.infantCare.cribOrCot.type === 'NONE' ? 'ANY' : p6.travelIntent.infantCare.cribOrCot.type,
        priority: p6.travelIntent.infantCare.cribOrCot.priority,
      },
    };
  } else if (legacy) {
    if (legacy.requiresSupervisedInfantCare || legacy.requiresInfantCare) {
      infantCare.infantCareService = {
        requested: true,
        supervisedRequired: Boolean(legacy.requiresSupervisedInfantCare),
        priority: 'MANDATORY',
      };
    } else if (legacy.requiresInfantCareOrBabysitting) {
      infantCare.babysitting = { requested: true, priority: 'MANDATORY' };
    }
    if (legacy.requiresBabysitting) {
      infantCare.babysitting = { requested: true, priority: 'MANDATORY' };
    }
    if (legacy.requiresCrib || legacy.requiresPackAndPlay) {
      infantCare.cribOrCot = {
        requested: true,
        type: legacy.requiresPackAndPlay ? 'PACK_AND_PLAY' : 'CRIB',
        priority: 'MANDATORY',
      };
    }
  }

  // 9. Accessibility
  let accessibility: MatchingInputRequirements['accessibility'] = {
    wheelchairAccessible: false,
    stepFreeAccess: false,
    accessibleRoom: false,
    accessibleBathroom: false,
    elevatorRequired: false,
    priority: 'NOT_SPECIFIED',
  };

  if (p6?.travelIntent?.accessibility) {
    accessibility = { ...p6.travelIntent.accessibility };
  } else if (legacy) {
    const hasAccess = Boolean(
      legacy.requiresElevator ||
      legacy.requiresElevatorAccess ||
      legacy.requiresStepFreeAccess ||
      legacy.requiresStepFreeAreas ||
      legacy.requiresAccessibleRoom ||
      legacy.requiresAccessibleBathroom ||
      legacy.requiresWheelchairRoutes
    );
    if (hasAccess) {
      accessibility = {
        wheelchairAccessible: Boolean(legacy.requiresWheelchairRoutes || legacy.requiresAccessibleRoom),
        stepFreeAccess: Boolean(legacy.requiresStepFreeAccess || legacy.requiresStepFreeAreas),
        accessibleRoom: Boolean(legacy.requiresAccessibleRoom),
        accessibleBathroom: Boolean(legacy.requiresAccessibleBathroom),
        elevatorRequired: Boolean(legacy.requiresElevator || legacy.requiresElevatorAccess),
        priority: 'MANDATORY',
      };
    }
  }

  // 10. Dining & Allergies
  let dining: MatchingInputRequirements['dining'] = {
    dietaryRestrictions: [],
    allergies: [],
    childFriendlyDining: false,
    priority: 'NOT_SPECIFIED',
  };

  if (p6?.travelIntent?.dining) {
    dining = { ...p6.travelIntent.dining };
  } else if (legacy?.requiresAllergyDining) {
    dining = {
      dietaryRestrictions: [],
      allergies: ['allergy-sensitive'],
      childFriendlyDining: true,
      priority: 'MANDATORY',
    };
  }

  // 11. Transportation
  let transportation: MatchingInputRequirements['transportation'] = {
    airportTransfer: false,
    shuttleRequired: false,
    childCarSeatRequired: false,
    priority: 'NOT_SPECIFIED',
  };

  if (p6?.travelIntent?.transportation) {
    transportation = { ...p6.travelIntent.transportation };
  } else if (legacy) {
    if (legacy.requiresShuttle) {
      transportation.shuttleRequired = true;
      transportation.priority = 'MANDATORY';
    }
    if (legacy.requiresCarSeat) {
      transportation.childCarSeatRequired = true;
      transportation.priority = 'MANDATORY';
    }
  }

  // 11b. Apply Profile-Level Personalization Preferences (if not overridden by current trip)
  if (persCtx?.personalizationActive) {
    if (maxBudgetPerNight === null && persCtx.effectivePreferences.maxBudgetPerNight) {
      maxBudgetPerNight = persCtx.effectivePreferences.maxBudgetPerNight;
      currency = persCtx.effectivePreferences.currency;
      isMandatoryBudget = persCtx.effectivePreferences.isMandatoryBudget;
    }
    if (preferredCategory === null && persCtx.effectivePreferences.preferredCategory) {
      preferredCategory = persCtx.effectivePreferences.preferredCategory;
      categoryPriority = 'PREFERRED';
    }
    if (kitchen.type === 'NONE' && persCtx.effectivePreferences.kitchen.type !== 'NONE') {
      kitchen = {
        type: persCtx.effectivePreferences.kitchen.type,
        priority: persCtx.effectivePreferences.kitchen.isMandatory ? 'MANDATORY' : 'PREFERRED',
      };
    }
    if (laundry.type === 'NONE' && persCtx.effectivePreferences.laundry.type !== 'NONE') {
      laundry = {
        type: persCtx.effectivePreferences.laundry.type,
        priority: persCtx.effectivePreferences.laundry.isMandatory ? 'MANDATORY' : 'PREFERRED',
      };
    }
    if (!kidsFacilities.kidsClub.requested && persCtx.effectivePreferences.kidsClubRequired) {
      kidsFacilities.kidsClub = { requested: true, priority: 'PREFERRED' };
    }
    if (!kidsFacilities.pool.requested && persCtx.effectivePreferences.poolRequired) {
      kidsFacilities.pool = { requested: true, kidsPoolRequired: false, priority: 'PREFERRED' };
    }
    if (!infantCare.infantCareService.requested && persCtx.effectivePreferences.infantCareRequired) {
      infantCare.infantCareService = { requested: true, supervisedRequired: false, priority: 'PREFERRED' };
    }
    if (!connectingRooms.requested && persCtx.effectivePreferences.connectingRoomsRequired) {
      connectingRooms = { requested: true, guaranteedRequired: false, priority: 'PREFERRED' };
    }
    if (persCtx.effectivePreferences.dietaryRestrictions && persCtx.effectivePreferences.dietaryRestrictions.length > 0) {
      dining.dietaryRestrictions = Array.from(new Set([...dining.dietaryRestrictions, ...persCtx.effectivePreferences.dietaryRestrictions]));
      dining.priority = 'MANDATORY';
    }
    if (persCtx.effectivePreferences.accessibilityNeeds && persCtx.effectivePreferences.accessibilityNeeds.length > 0) {
      const needs = persCtx.effectivePreferences.accessibilityNeeds.map(n => n.toLowerCase());
      if (needs.some(n => n.includes('elevator'))) accessibility.elevatorRequired = true;
      if (needs.some(n => n.includes('step') || n.includes('flat') || n.includes('ramp'))) accessibility.stepFreeAccess = true;
      if (needs.some(n => n.includes('room') || n.includes('wheelchair'))) accessibility.accessibleRoom = true;
      if (needs.some(n => n.includes('bath') || n.includes('shower'))) accessibility.accessibleBathroom = true;
      accessibility.priority = 'MANDATORY';
    }
  }

  // 12. Preferred Amenities (Soft)
  const preferredAmenities: string[] = [];
  if (p6?.travelIntent?.additionalConstraints) {
    preferredAmenities.push(...p6.travelIntent.additionalConstraints);
  }
  if (legacy?.keyAmenities) {
    preferredAmenities.push(...legacy.keyAmenities);
  }

  // 13. Search Authorization
  const searchAuthorized = p6?.searchAuthorization ? p6.searchAuthorization.isSearchAuthorized : true;

  // 14. Normalized Requirements Registry with Provenance
  const rawRequirementsRegistry: Record<string, NormalizedRequirementItem> = {};

  if (p6?.requirementsRegistry) {
    // Preserve validated Phase 6 registry items; exclude SUPERSEDED items
    for (const [id, item] of Object.entries(p6.requirementsRegistry)) {
      if (item.certainty !== 'SUPERSEDED') {
        rawRequirementsRegistry[id] = {
          requirementId: item.requirementId,
          attributeKey: item.attributeKey,
          value: item.value,
          priority: item.priority,
          certainty: item.certainty,
          sourceReference: item.sourceMessageReference,
        };
      }
    }
  }

  return {
    contractVersion: REQUIREMENT_CONTRACT_VERSION,
    requestId,
    tripId: p6?.contextMetadata?.tripId,
    contextVersion: p6?.contextMetadata?.contextVersion,
    familyProfileId: p6?.contextMetadata?.familyProfileId,
    searchAuthorized,
    destination: {
      resolvedDestination,
      rawMention,
      alternatives,
      isMultiple: isMultipleDest,
      certainty: destinationCertainty,
    },
    dates: p6?.travelIntent?.dates ? {
      checkInDate: p6.travelIntent.dates.checkInDate,
      checkOutDate: p6.travelIntent.dates.checkOutDate,
      isFlexible: p6.travelIntent.dates.isFlexible,
    } : undefined,
    occupancy: {
      adultsCount,
      childrenCount,
      infantsCount,
      totalGuests,
      kidsAges,
      ageBands,
      minCapacity,
      isMandatoryCapacity,
    },
    budget: maxBudgetPerNight !== null ? {
      maxBudgetPerNight,
      totalTripBudget,
      currency,
      isMandatory: isMandatoryBudget,
    } : undefined,
    accommodation: {
      preferredCategory,
      categoryPriority,
      numberOfBedrooms,
      bedroomsPriority,
      connectingRooms,
    },
    kitchen,
    laundry,
    kidsFacilities,
    infantCare,
    accessibility,
    dining,
    transportation,
    preferredAmenities: Array.from(new Set(preferredAmenities)),
    explicitExclusions: [],
    rawRequirementsRegistry,
    personalizationContext: persCtx,
  };
}
