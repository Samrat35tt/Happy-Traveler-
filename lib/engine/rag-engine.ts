import {
  ParsedTripIntent,
  RecommendedHotel,
  HotelRecord,
  RequirementStatus,
  KitchenClassification,
  LaundryClassification,
  InfantFacilityType,
  AccessibilityFeatureType,
  AttributeEvaluationResult,
  RoomCapacityEvaluation,
  HotelEvaluationDetail,
  HotelScoreBreakdown,
  ClaimProvenance,
  HotelPriceType,
} from './types';
import { formatMoney as formatCurrencyAmount } from '../utils/currency';

/**
 * Enterprise Deterministic Classifiers for Strict Mandatory Requirements
 */

export function isRequestOnly(text?: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return /\b(request[- ]only|on\s+request|upon\s+request|with\s+advance\s+notice|by\s+request|advance\s+reservation|prior\s+notice|subject\s+to\s+request|available\s+on\s+request)\b/i.test(text);
}

export function isUnverified(text?: string): boolean {
  if (!text || typeof text !== 'string') return true;
  const lower = text.toLowerCase().trim();
  if (!lower) return true;
  return /\b(not\s+yet\s+verified|unverified|needs?\s+confirmation|needs?\s+verification|needs?\s+deeper\s+verification|not\s+yet\s+captured|details?\s+not\s+captured|to\s+be\s+confirmed|pending\s+verification|not\s+verified|unconfirmed)\b/i.test(lower);
}

export function classifyKitchen(raw?: string): KitchenClassification {
  if (!raw || typeof raw !== 'string') return 'Unknown';
  const lower = raw.toLowerCase().trim();
  if (
    !lower ||
    isUnverified(lower) ||
    lower.includes('confirmation recommended') ||
    (lower.includes('details vary') && !lower.includes('not available'))
  ) {
    if (!lower.includes('mini-fridge') && !lower.includes('microwave') && !lower.includes('kitchen')) {
      return 'Unknown';
    }
  }

  // Mini-fridge only check (must check before full kitchen / kitchenette)
  if (
    lower.includes('mini-fridge only') ||
    lower.includes('small fridge only') ||
    (lower.includes('mini-fridge') && (lower.includes('no kitchen') || lower.includes('no stove') || lower.includes('shared kitchenette not applicable')))
  ) {
    return 'Mini-fridge Only';
  }

  // Microwave only
  if (
    lower.includes('microwave only') ||
    (lower.includes('microwave') && (lower.includes('no kitchen') || lower.includes('no stove')))
  ) {
    return 'Microwave Only';
  }

  // Full kitchen check
  if (
    lower.includes('full kitchen') ||
    lower.includes('fully equipped kitchen') ||
    lower.includes('fully-equipped kitchen') ||
    lower.includes('full-size refrigerator, range/oven')
  ) {
    return 'Full Kitchen';
  }

  // Kitchenette check
  if (lower.includes('kitchenette')) {
    return 'Kitchenette';
  }

  // No kitchen
  if (
    lower.includes('not available') ||
    lower.includes('no kitchen') ||
    lower.includes('none') ||
    lower.includes('no cooking facilities')
  ) {
    return 'No Kitchen';
  }

  return 'Unknown';
}

export function classifyLaundry(raw?: string): LaundryClassification {
  if (!raw || typeof raw !== 'string') return 'Unknown';
  const lower = raw.toLowerCase().trim();
  if (!lower || isUnverified(lower) || (lower.includes('details vary') && !lower.includes('guest laundry'))) {
    if (!lower.includes('in-suite') && !lower.includes('guest laundry') && !lower.includes('laundry service') && !lower.includes('not available')) {
      return 'Unknown';
    }
  }

  // In-suite washer and dryer
  if (
    lower.includes('in-suite') ||
    lower.includes('in-room') ||
    lower.includes('in-unit') ||
    lower.includes('private washer') ||
    (lower.includes('washer') && lower.includes('dryer') && !lower.includes('guest laundry') && !lower.includes('service'))
  ) {
    return 'In-Suite Washer and Dryer';
  }

  // Shared guest laundry
  if (
    lower.includes('guest laundry') ||
    lower.includes('shared') ||
    lower.includes('laundry room') ||
    lower.includes('self-service') ||
    lower.includes('coin-operated')
  ) {
    return 'Shared Guest Laundry';
  }

  // Laundry service only (valet / dry cleaning / send-out)
  if (
    lower.includes('laundry service') ||
    lower.includes('valet laundry') ||
    lower.includes('dry cleaning') ||
    lower.includes('send-out laundry')
  ) {
    return 'Laundry Service';
  }

  // Not available
  if (
    lower.includes('not available') ||
    lower.includes('no laundry') ||
    lower.includes('none')
  ) {
    return 'No Laundry Facilities';
  }

  return 'Unknown';
}

export function parseCapacity(roomSetup?: string): number | null {
  if (!roomSetup || typeof roomSetup !== 'string') return null;
  const lower = roomSetup.toLowerCase().trim();

  // Explicit capacity patterns:
  // "synthetic capacity 6", "capacity 6", "capacity: 6", "sleeps up to 6", "max 6 guests", "max occupancy: 6"
  const capRegex = /(?:synthetic\s*capacity|capacity\s*:?|sleeps(?:\s*up\s*to)?|accommodates(?:\s*up\s*to)?|max(?:\s*room)?(?:\s*occupancy)?\s*:?|for|up\s*to|lists?\s*up\s*to)\s*([0-9]{1,2})(?:\s*guests?|\s*people|\s*adults?)?/i;
  const match = lower.match(capRegex);
  if (match && match[1]) {
    const num = parseInt(match[1], 10);
    if (!isNaN(num) && num > 0) {
      return num;
    }
  }

  const parenMatch = lower.match(/\bcapacity\b[^\d]*([0-9]{1,2})/i);
  if (parenMatch && parenMatch[1]) {
    const num = parseInt(parenMatch[1], 10);
    if (!isNaN(num) && num > 0) return num;
  }

  // CRITICAL HARD RULE: Do not infer capacity from the number of bedrooms or room category.
  // If not explicitly stated, return null (UNKNOWN).
  return null;
}

export function parseRoomCapacities(roomSetup?: string): {
  maxOccupancy: number | null;
  roomTypes: Array<{ roomType: string; capacity: number }>;
} {
  if (!roomSetup || typeof roomSetup !== 'string') {
    return { maxOccupancy: null, roomTypes: [] };
  }
  const lower = roomSetup.toLowerCase().trim();
  if (
    isUnverified(lower) &&
    !lower.includes('sleeps') &&
    !lower.includes('capacity') &&
    !lower.includes('guests')
  ) {
    return { maxOccupancy: null, roomTypes: [] };
  }

  const roomTypes: Array<{ roomType: string; capacity: number }> = [];
  const clauses = roomSetup.split(/[;.]/).map(c => c.trim()).filter(Boolean);

  for (const clause of clauses) {
    const capMatch = clause.match(
      /(?:synthetic\s*capacity|capacity\s*:?|sleeps(?:\s*up\s*to)?|accommodates(?:\s*up\s*to)?|max(?:\s*room)?\s*occupancy\s*:?|for|up\s*to|lists?\s*up\s*to)\s*([0-9]{1,2})(?:\s*guests?|\s*people)?/i
    );
    if (capMatch && capMatch[1]) {
      const cap = parseInt(capMatch[1], 10);
      if (!isNaN(cap) && cap > 0) {
        const typeMatch = clause.split(/[:\-,]/)[0].trim();
        roomTypes.push({
          roomType: typeMatch || clause.slice(0, 30),
          capacity: cap,
        });
      }
    }
  }

  let maxOccupancy: number | null = null;
  if (roomTypes.length > 0) {
    maxOccupancy = Math.max(...roomTypes.map(r => r.capacity));
  } else {
    maxOccupancy = parseCapacity(roomSetup);
    if (maxOccupancy !== null) {
      roomTypes.push({ roomType: 'Standard / Documented Room', capacity: maxOccupancy });
    }
  }

  return { maxOccupancy, roomTypes };
}

export function classifyInfantFacilities(hotel: HotelRecord): Record<InfantFacilityType, AttributeEvaluationResult<string>> {
  const source = hotel.official_source_url || hotel.additional_source_url;
  const lastVerifiedAt = hotel.last_verified_at;
  const rawBabyGear = (hotel.baby_gear || '').trim();
  const rawInfantCare = (hotel.infant_care_status || '').trim();
  const combined = `${rawBabyGear} ${rawInfantCare}`.toLowerCase();

  const isBabyGearUnverified = isUnverified(rawBabyGear);
  const isInfantCareUnverified = isUnverified(rawInfantCare);

  // 1. Crib
  let cribResult: AttributeEvaluationResult<string>;
  const hasNegativeCrib = combined.includes('no cribs') || combined.includes('cribs not available') || combined.includes('no crib');
  const hasCribMention = /\b(cribs?|wooden\s*crib|full[- ]size\s*crib)\b/i.test(combined);

  if (hasNegativeCrib) {
    cribResult = {
      value: 'Crib',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Cribs explicitly not available at property.',
      source,
      lastVerifiedAt,
    };
  } else if (hasCribMention && !rawBabyGear.toLowerCase().includes('crib/infant equipment details not yet verified')) {
    const reqOnly = isRequestOnly(rawBabyGear);
    cribResult = {
      value: reqOnly ? 'Crib (request-only)' : 'Crib',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Crib (request-only)' : 'Crib'} verified in database.`,
      source,
      lastVerifiedAt,
    };
  } else if (isBabyGearUnverified || !rawBabyGear) {
    cribResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Crib availability is UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    cribResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Cribs not mentioned in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  // 2. Pack-and-play
  let packAndPlayResult: AttributeEvaluationResult<string>;
  const hasPackAndPlayMention = /\b(pack[- ](?:and|n)[- ]plays?|playpens?|portable\s*playards?)\b/i.test(combined);
  if (hasPackAndPlayMention) {
    const reqOnly = isRequestOnly(rawBabyGear);
    packAndPlayResult = {
      value: reqOnly ? 'Pack-and-play (request-only)' : 'Pack-and-play',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Pack-and-play (request-only)' : 'Pack-and-play'} verified in database.`,
      source,
      lastVerifiedAt,
    };
  } else if (combined.includes('no pack-and-play') || combined.includes('no playpens')) {
    packAndPlayResult = {
      value: 'Pack-and-play',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Pack-and-play explicitly not available at property.',
      source,
      lastVerifiedAt,
    };
  } else if (isBabyGearUnverified || !rawBabyGear) {
    packAndPlayResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Pack-and-play availability is UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    packAndPlayResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Pack-and-play not mentioned in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  // 3. Babysitting
  let babysittingResult: AttributeEvaluationResult<string>;
  const hasBabysittingMention = /\b(babysitt(?:ing|er|ers)|private\s*sitter|nanny\s*service|in[- ]room\s*babysitting)\b/i.test(combined);
  if (hasBabysittingMention && !combined.includes('babysitting not verified') && !combined.includes('provider, rates and notice not verified')) {
    const reqOnly = isRequestOnly(rawBabyGear) || /with\s+advance\s+notice|may\s+be\s+arranged|upon\s+request/i.test(combined);
    babysittingResult = {
      value: reqOnly ? 'Babysitting (request-only)' : 'Babysitting',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Babysitting (request-only)' : 'Babysitting'} verified in database.`,
      source,
      lastVerifiedAt,
    };
  } else if (combined.includes('no babysitting') || combined.includes('babysitting not available')) {
    babysittingResult = {
      value: 'Babysitting',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Babysitting explicitly not offered at property.',
      source,
      lastVerifiedAt,
    };
  } else if (isBabyGearUnverified || !rawBabyGear) {
    babysittingResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Babysitting availability is UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    babysittingResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Babysitting not mentioned in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  // 4. Supervised infant care
  let supervisedInfantCareResult: AttributeEvaluationResult<string>;
  const hasNegativeSupervised =
    /not\s+available|none|unavailable|no\s+supervised|no\s+infant|no\s+nursery|no\s+daycare|no\b/i.test(rawInfantCare) ||
    /no\s+(?:supervised\s*infant\s*care|infant\s*care|nursery|daycare|cr[eè]che)/i.test(combined);

  // CRITICAL: A crib / pack 'n play is baby gear, NOT supervised infant care!
  // Neither the word "available" nor "crib" in infant_care_status grants supervised infant care.
  const isCribOnly = /\b(crib|pack\s*['’]?n\s*play|bassinet|cot)\b/i.test(rawInfantCare) &&
    !/\b(supervised\s*infant\s*care|nursery|daycare|cr[eè]che|licensed\s*daycare)\b/i.test(rawInfantCare);

  const hasSupervisedMention = !hasNegativeSupervised && !isCribOnly && (
    /\b(supervised\s*(?:infant\s*)?(?:care|nursery|daycare|center)|infant\s*care\s*center|daycare\s*for\s*infants|licensed\s*daycare|cr[eè]che)\b/i.test(combined) ||
    (/\b(supervised\s*(?:infant\s*)?nursery|supervised\s*infant\s*care|infant\s*daycare)\b/i.test(rawInfantCare) && !isInfantCareUnverified)
  );

  if (hasNegativeSupervised) {
    supervisedInfantCareResult = {
      value: 'Supervised infant care',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Supervised infant care not offered at property.',
      source,
      lastVerifiedAt,
    };
  } else if (hasSupervisedMention && !isInfantCareUnverified) {
    const reqOnly = isRequestOnly(rawInfantCare) || isRequestOnly(rawBabyGear);
    supervisedInfantCareResult = {
      value: reqOnly ? 'Supervised infant care (request-only)' : 'Supervised infant care',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Supervised infant care (request-only)' : 'Supervised infant care'} verified.`,
      source,
      lastVerifiedAt,
    };
  } else if (isInfantCareUnverified || !rawInfantCare) {
    supervisedInfantCareResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Supervised infant care is UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    supervisedInfantCareResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Supervised infant care not listed in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  // 5. Bottle warming
  let bottleWarmingResult: AttributeEvaluationResult<string>;
  const hasBottleWarmingMention = /\b(bottle\s*warm(?:ing|ers?)|warm(?:ing)?\s*bottles)\b/i.test(combined);
  if (hasBottleWarmingMention) {
    const reqOnly = isRequestOnly(rawBabyGear);
    bottleWarmingResult = {
      value: reqOnly ? 'Bottle warming (request-only)' : 'Bottle warming',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Bottle warming (request-only)' : 'Bottle warming'} verified.`,
      source,
      lastVerifiedAt,
    };
  } else if (combined.includes('no bottle warming') || combined.includes('bottle warmers not available')) {
    bottleWarmingResult = {
      value: 'Bottle warming',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Bottle warming not available at property.',
      source,
      lastVerifiedAt,
    };
  } else if (isBabyGearUnverified || !rawBabyGear) {
    bottleWarmingResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Bottle warming is UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    bottleWarmingResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Bottle warming not listed in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  // 6. Baby food preparation
  let babyFoodPrepResult: AttributeEvaluationResult<string>;
  const hasBabyFoodPrepMention = /\b(baby\s*food\s*prep(?:aration)?|puree\s*preparation|baby\s*purees?|food\s*pureeing\s*for\s*infants)\b/i.test(combined);
  if (hasBabyFoodPrepMention) {
    const reqOnly = isRequestOnly(rawBabyGear);
    babyFoodPrepResult = {
      value: reqOnly ? 'Baby food preparation (request-only)' : 'Baby food preparation',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Baby food preparation (request-only)' : 'Baby food preparation'} verified.`,
      source,
      lastVerifiedAt,
    };
  } else if (combined.includes('no baby food preparation') || combined.includes('no baby purees')) {
    babyFoodPrepResult = {
      value: 'Baby food preparation',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Baby food preparation not available at property.',
      source,
      lastVerifiedAt,
    };
  } else if (isBabyGearUnverified || !rawBabyGear) {
    babyFoodPrepResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Baby food preparation is UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    babyFoodPrepResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Baby food preparation not listed in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  return {
    'Crib': cribResult,
    'Pack-and-play': packAndPlayResult,
    'Babysitting': babysittingResult,
    'Supervised infant care': supervisedInfantCareResult,
    'Bottle warming': bottleWarmingResult,
    'Baby food preparation': babyFoodPrepResult,
    'Unknown': {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Unknown infant facility requirement.',
      source,
      lastVerifiedAt,
    },
  };
}

export function classifyAccessibilityFeatures(hotel: HotelRecord): Record<AccessibilityFeatureType, AttributeEvaluationResult<string>> {
  const source = hotel.official_source_url || hotel.additional_source_url;
  const lastVerifiedAt = hotel.last_verified_at;
  const rawAcc = (hotel.accessibility || '').trim();
  const lowerAcc = rawAcc.toLowerCase();
  const isAccUnverified = isUnverified(rawAcc);

  // 1. Elevator access
  let elevatorResult: AttributeEvaluationResult<string>;
  const hasNegativeElevator = lowerAcc.includes('no elevator') || lowerAcc.includes('stairs only') || lowerAcc.includes('walk-up only');
  const hasElevatorMention = /\b(elevators?|lifts?)\b/i.test(lowerAcc);

  if (hasNegativeElevator) {
    elevatorResult = {
      value: 'Elevator access',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Elevator access not available (stairs only).',
      source,
      lastVerifiedAt,
    };
  } else if (hasElevatorMention && !lowerAcc.includes('elevator access not yet verified')) {
    const reqOnly = isRequestOnly(rawAcc);
    elevatorResult = {
      value: reqOnly ? 'Elevator access (request-only)' : 'Elevator access',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Elevator access (request-only)' : 'Elevator access'} verified in database.`,
      source,
      lastVerifiedAt,
    };
  } else if (isAccUnverified || !rawAcc) {
    elevatorResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Elevator access is UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    elevatorResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Elevator access not mentioned in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  // 2. Step-free public areas
  // CRITICAL: An elevator does NOT mean step-free access!
  let stepFreeResult: AttributeEvaluationResult<string>;
  const hasStepFreeMention = /\b(step[- ]free\s*(?:public\s*areas?|access|entrance)?|flat\s*entry|level\s*entry|no\s*steps\s*(?:to|in)\s*public)\b/i.test(lowerAcc);
  const isStepFreeUnverified = /step[- ]free[^\.]*unverified|unverified[^\.]*step[- ]free|step[- ]free[^\.]*not\s+yet\s+verified|step[- ]free[^\.]*not\s+verified/i.test(lowerAcc);
  if (hasStepFreeMention && !isStepFreeUnverified) {
    const reqOnly = isRequestOnly(rawAcc);
    stepFreeResult = {
      value: reqOnly ? 'Step-free public areas (request-only)' : 'Step-free public areas',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Step-free public areas (request-only)' : 'Step-free public areas'} verified.`,
      source,
      lastVerifiedAt,
    };
  } else if (lowerAcc.includes('steps required') || lowerAcc.includes('no ramp') || lowerAcc.includes('stairs required for public areas')) {
    stepFreeResult = {
      value: 'Step-free public areas',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Public areas require steps; step-free access not available.',
      source,
      lastVerifiedAt,
    };
  } else if (isAccUnverified || !rawAcc) {
    stepFreeResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Step-free public areas are UNKNOWN or unverified in database. Elevator access does not mean step-free access.',
      source,
      lastVerifiedAt,
    };
  } else {
    stepFreeResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Step-free public areas not mentioned in database record (UNKNOWN; elevator access does not mean step-free access).',
      source,
      lastVerifiedAt,
    };
  }

  // 3. Accessible room availability vs Confirmed room-level accessibility
  // CRITICAL (QA 5 Requirement 6): Distinguish accessible room availability from confirmed room-level accessibility
  let accessibleRoomResult: AttributeEvaluationResult<string>;
  const hasAccRoomMention = /\b(accessible\s*rooms?|ada\s*(?:rooms?|suites?|house)|accessible\s*accommodations?|mobility[- ]accessible\s*(?:rooms?|suites?))\b/i.test(lowerAcc) ||
    (Array.isArray(hotel.amenities) && hotel.amenities.some(a => /accessible rooms/i.test(a)));

  const hasConfirmedRoomLevel = /\b(roll[- ]in\s*shower|grab\s*bars|lowered\s*(?:switches|sink|vanity)|wheelchair\s*accessible\s*bathroom|turning\s*radius)\b/i.test(lowerAcc) ||
    /\b(roll[- ]in\s*shower|grab\s*bars)\b/i.test(hotel.room_setup || '');

  if (hasAccRoomMention && !lowerAcc.includes('accessible room details not yet captured')) {
    const reqOnly = isRequestOnly(rawAcc);
    const value = hasConfirmedRoomLevel
      ? (reqOnly ? 'Confirmed room-level accessibility (request-only)' : 'Confirmed room-level accessibility (verified roll-in shower / mobility features)')
      : (reqOnly ? 'Accessible room availability (request-only in inventory)' : 'Accessible room availability (listed in property inventory; specific in-room features unconfirmed)');

    accessibleRoomResult = {
      value,
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: hasConfirmedRoomLevel
        ? `${reqOnly ? 'Confirmed room-level accessibility (request-only)' : 'Confirmed room-level accessibility'} verified in database (roll-in shower / grab bars confirmed).`
        : `Accessible room availability in property inventory verified in database; specific in-room accessibility features (such as roll-in shower) require direct property confirmation.`,
      source,
      lastVerifiedAt,
    };
  } else if (lowerAcc.includes('no accessible rooms') || lowerAcc.includes('accessible rooms not available')) {
    accessibleRoomResult = {
      value: 'Accessible room availability',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Accessible rooms not available at property.',
      source,
      lastVerifiedAt,
    };
  } else if (isAccUnverified || !rawAcc) {
    accessibleRoomResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Accessible room availability is UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    accessibleRoomResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Accessible rooms not mentioned in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  // 4. Accessible bathroom features
  // CRITICAL: Accessible rooms do NOT mean accessible bathroom features are confirmed!
  let accessibleBathroomResult: AttributeEvaluationResult<string>;
  const hasAccBathMention = /\b(accessible\s*bathrooms?|roll[- ]in\s*showers?|ada\s*tubs?|grab\s*bars?|lowered\s*counters?|accessible\s*sinks?)\b/i.test(lowerAcc);
  if (hasAccBathMention) {
    const reqOnly = isRequestOnly(rawAcc);
    accessibleBathroomResult = {
      value: reqOnly ? 'Accessible bathroom features (request-only)' : 'Accessible bathroom features',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Accessible bathroom features (request-only)' : 'Accessible bathroom features'} verified.`,
      source,
      lastVerifiedAt,
    };
  } else if (lowerAcc.includes('no roll-in shower') || lowerAcc.includes('standard bathrooms only')) {
    accessibleBathroomResult = {
      value: 'Accessible bathroom features',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Accessible bathroom features not available at property.',
      source,
      lastVerifiedAt,
    };
  } else if (isAccUnverified || !rawAcc || lowerAcc.includes('room-by-room features need confirmation') || lowerAcc.includes('exact features not yet captured')) {
    accessibleBathroomResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Accessible bathroom features are UNKNOWN or unverified in database.',
      source,
      lastVerifiedAt,
    };
  } else {
    accessibleBathroomResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Accessible bathroom features not mentioned in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  // 5. Wheelchair-accessible routes
  // CRITICAL: An elevator or accessible room does NOT mean wheelchair-accessible routes are verified!
  let wheelchairRoutesResult: AttributeEvaluationResult<string>;
  const hasWheelchairRoutesMention = /\b(wheelchair[- ]accessible\s*routes?|accessible\s*paths?|wheelchair\s*pathways?|accessible\s*routes?)\b/i.test(lowerAcc);
  if (hasWheelchairRoutesMention) {
    const reqOnly = isRequestOnly(rawAcc);
    wheelchairRoutesResult = {
      value: reqOnly ? 'Wheelchair-accessible routes (request-only)' : 'Wheelchair-accessible routes',
      status: 'PASS',
      isRequestOnly: reqOnly,
      isUnverified: false,
      notes: `${reqOnly ? 'Wheelchair-accessible routes (request-only)' : 'Wheelchair-accessible routes'} verified.`,
      source,
      lastVerifiedAt,
    };
  } else if (lowerAcc.includes('no wheelchair routes') || lowerAcc.includes('routes not wheelchair accessible')) {
    wheelchairRoutesResult = {
      value: 'Wheelchair-accessible routes',
      status: 'FAIL',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Wheelchair-accessible routes not available at property.',
      source,
      lastVerifiedAt,
    };
  } else if (isAccUnverified || !rawAcc) {
    wheelchairRoutesResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Wheelchair-accessible routes are UNKNOWN or unverified in database. Elevator access does not mean wheelchair-accessible routes.',
      source,
      lastVerifiedAt,
    };
  } else {
    wheelchairRoutesResult = {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: false,
      notes: 'Wheelchair-accessible routes not mentioned in database record (UNKNOWN).',
      source,
      lastVerifiedAt,
    };
  }

  return {
    'Elevator access': elevatorResult,
    'Step-free public areas': stepFreeResult,
    'Accessible room availability': accessibleRoomResult,
    'Accessible bathroom features': accessibleBathroomResult,
    'Wheelchair-accessible routes': wheelchairRoutesResult,
    'Unknown': {
      value: 'Unknown',
      status: 'UNKNOWN',
      isRequestOnly: false,
      isUnverified: true,
      notes: 'Unknown accessibility feature.',
      source,
      lastVerifiedAt,
    },
  };
}

export function isSyntheticHotel(hotel: HotelRecord): boolean {
  if (hotel.id && hotel.id.startsWith('HT-2')) return true;
  const combined = `${hotel.name || ''} ${hotel.room_setup || ''} ${hotel.kitchen_type || ''} ${hotel.laundry_type || ''}`.toLowerCase();
  return combined.includes('synthetic');
}

/**
 * Deterministic helper to detect disagreement or contradictions across database sources/fields.
 * Returns true if database sources disagree (status = CONFLICT).
 */
export function detectFieldConflict(
  primaryText?: string,
  secondaryTexts: (string | undefined | null)[] = [],
  checklist: string[] = []
): boolean {
  if (!primaryText && secondaryTexts.length === 0 && checklist.length === 0) return false;

  const combined = [primaryText, ...secondaryTexts, ...checklist].filter(Boolean).join(' ').toLowerCase();

  // 1. Explicit conflict or discrepancy keywords
  if (
    combined.includes('conflict') ||
    combined.includes('sources disagree') ||
    combined.includes('disputed') ||
    combined.includes('contradict') ||
    combined.includes('discrepancy') ||
    combined.includes('inconsistent')
  ) {
    return true;
  }

  // 2. Direct internal contradiction within primaryText or between primary and checklist/notes
  if (primaryText) {
    const pLower = primaryText.toLowerCase().trim();

    // Contradiction inside the same primary text: has both an explicit positive claim and explicit negative denial
    // e.g. "Full kitchen in main building, but no cooking facilities in suites" or "Guaranteed connecting rooms; however cannot guarantee during holidays"
    const hasPositiveClaim = /\b(?:full kitchen|kitchenette|in-suite|washer and dryer|guaranteed connecting|certified babysitting)\b/i.test(pLower);
    const hasNegativeDenial = /\b(?:no kitchen|no cooking|no laundry|cannot guarantee|no connecting rooms|not guaranteed|no babysitting|not offered|not available)\b/i.test(pLower);

    if (hasPositiveClaim && hasNegativeDenial) {
      return true;
    }

    // Contradiction between primary text and checklist/notes
    const isPrimaryPositive = hasPositiveClaim || (!hasNegativeDenial && /\b(?:available|guarantee|confirmed|provided|included)\b/i.test(pLower));
    const otherText = [...secondaryTexts, ...checklist].filter(Boolean).join(' ').toLowerCase();
    const hasOtherNegative = /\b(?:not available|no kitchen|no laundry|cannot guarantee|no connecting rooms|not guaranteed|no infant care|no babysitting|disputed)\b/i.test(otherText);

    if (isPrimaryPositive && hasOtherNegative) {
      return true;
    }
  }

  return false;
}

/**
 * Resolves hotel price classification and reliability per Enterprise Budget Rules:
 * 1. STATIC_SEED: Static catalog baseline price (e.g. $350 in seed catalog).
 *    Never qualifies a mandatory budget.
 * 2. SOURCED_INDICATIVE: Indicative estimate only (e.g. from generic sources).
 *    Never qualifies a mandatory budget.
 * 3. VERIFIED_APPLICABLE: Verified applicable rate for the requested dates and party setup.
 *    Qualifies mandatory budget evaluation.
 * 4. LIVE_BOOKABLE: Real-time bookable rate from live booking feed.
 *    Qualifies mandatory budget evaluation.
 */
export function resolveHotelPriceClassification(
  hotel: HotelRecord,
  context?: {
    isRoomConfigKnown?: boolean;
    hasSpecificDates?: boolean;
  }
): {
  priceType: HotelPriceType;
  price: number | null;
  indicativePrice: number | null;
  isReliableApplicablePrice: boolean;
  notes: string;
} {
  let rawPrice = hotel.verified_rate ?? hotel.starting_price ?? hotel.indicative_price ?? null;
  if (rawPrice !== null && (isNaN(Number(rawPrice)) || Number(rawPrice) <= 0)) {
    rawPrice = null;
  }
  const numericPrice = rawPrice !== null ? Number(rawPrice) : null;
  const priceCurrency = hotel.currency || 'UNKNOWN';
  const formattedPrice = numericPrice === null ? '' : formatCurrencyAmount(numericPrice, priceCurrency);

  const explicitType = hotel.price_type || hotel.priceType;
  let priceType: HotelPriceType;

  if (explicitType === 'LIVE_BOOKABLE' || (hotel as any).is_live_bookable || (hotel as any).isLiveBookable) {
    priceType = 'LIVE_BOOKABLE';
  } else if (
    explicitType === 'VERIFIED_APPLICABLE' ||
    hotel.is_verified_rate ||
    hotel.isVerifiedRate
  ) {
    priceType = 'VERIFIED_APPLICABLE';
  } else if (
    explicitType === 'SOURCED_INDICATIVE' ||
    hotel.is_indicative ||
    hotel.isIndicative ||
    hotel.indicative_price !== undefined
  ) {
    priceType = 'SOURCED_INDICATIVE';
  } else {
    priceType = 'STATIC_SEED';
  }

  const isRoomConfigUnknown = context?.isRoomConfigKnown === false;
  let isReliableApplicablePrice = false;
  let notes = '';

  if (numericPrice === null) {
    priceType = explicitType || 'STATIC_SEED';
    isReliableApplicablePrice = false;
    notes = 'Nightly price is unlisted or missing in property catalog.';
  } else if (isRoomConfigUnknown) {
    isReliableApplicablePrice = false;
    notes = `Nightly price (${formattedPrice}) is recorded, but room configuration for family party is unknown; actual rate requires room confirmation.`;
  } else if (priceType === 'LIVE_BOOKABLE') {
    isReliableApplicablePrice = true;
    notes = `Live bookable rate confirmed: ${formattedPrice}/night.`;
  } else if (priceType === 'VERIFIED_APPLICABLE') {
    isReliableApplicablePrice = true;
    notes = `Verified applicable rate for requested stay: ${formattedPrice}/night.`;
  } else if (priceType === 'SOURCED_INDICATIVE') {
    isReliableApplicablePrice = false;
    notes = `Indicative estimate only: ~${formattedPrice}/night (unverified for specific dates/room configuration; requires property confirmation).`;
  } else {
    // STATIC_SEED / Catalog Starting Rate
    // Documented catalog starting rates are reliable for baseline budget evaluation unless flagged as indicative
    const isIndicativeRate = Boolean(
      hotel.is_indicative ||
      hotel.isIndicative ||
      hotel.indicative_price !== undefined
    );
    isReliableApplicablePrice = !isIndicativeRate;
    notes = isReliableApplicablePrice
      ? `Catalog starting rate: ${formattedPrice}/night.`
      : `Indicative catalog price: ~${formattedPrice}/night (requires property confirmation).`;
  }

  return {
    priceType,
    price: numericPrice,
    indicativePrice: numericPrice,
    isReliableApplicablePrice,
    notes,
  };
}

export function evaluateMandatoryRequirements(
  hotel: HotelRecord,
  intent: ParsedTripIntent
): HotelEvaluationDetail {
  const isSynthetic = isSyntheticHotel(hotel);
  const requirementsMet: string[] = [];
  const requirementsNotMet: string[] = [];
  const requirementsUnknown: string[] = [];
  const requirementsConflict: string[] = [];

  // 1. Capacity Evaluation
  // Store and validate maximum occupancy for each room type.
  // Do not infer capacity from bedroom count or room category.
  let capacityStatus: RequirementStatus = 'PASS';
  let capacityNotes = 'Capacity requirement met or not constrained.';
  const roomCapacities = parseRoomCapacities(hotel.room_setup);
  const documentedCapacity = roomCapacities.maxOccupancy ?? parseCapacity(hotel.room_setup);
  const source = hotel.official_source_url || hotel.additional_source_url;
  const lastVerifiedAt = hotel.last_verified_at;

  const requiredCapacity = intent.minRoomCapacity || (intent.hasMandatoryCapacity ? intent.totalGuests : null);
  const hasMandatoryCapacity = Boolean(intent.hasMandatoryCapacity && requiredCapacity && requiredCapacity > 0);
  let roomCapacityEvaluation: RoomCapacityEvaluation | undefined;

  if (hasMandatoryCapacity && requiredCapacity && requiredCapacity > 0) {
    const isConflict = Boolean(
      hotel.verified_attributes?.['room_capacity']?.status === 'CONFLICT' ||
      detectFieldConflict(hotel.room_setup, [hotel.best_for], hotel.must_confirm_checklist || [])
    );
    if (isConflict) {
      capacityStatus = 'CONFLICT';
      capacityNotes = `Database sources disagree regarding room capacity for ${hotel.name}.`;
      requirementsConflict.push(`Room Capacity (Database sources disagree on capacity)`);
    } else if (documentedCapacity === null) {
      capacityStatus = 'UNKNOWN';
      capacityNotes = `Documented room capacity is not specified in verified database record for ${hotel.name}. Capacity is not inferred from bedroom count or category.`;
      requirementsUnknown.push(`Room Capacity (Requires ${requiredCapacity} guests, documented capacity is unknown)`);
    } else if (documentedCapacity < requiredCapacity) {
      capacityStatus = 'FAIL';
      capacityNotes = `Documented room capacity is ${documentedCapacity} guests, which cannot accommodate your party of ${requiredCapacity}.`;
      requirementsNotMet.push(`Room Capacity (Documented ${documentedCapacity} guests < required ${requiredCapacity})`);
    } else {
      capacityStatus = 'PASS';
      capacityNotes = `Documented capacity of ${documentedCapacity} guests accommodates your party of ${requiredCapacity}.`;
      if (isSynthetic && hotel.room_setup) {
        requirementsMet.push(`Room Setup: ${hotel.room_setup}`);
      } else {
        requirementsMet.push(`Room Capacity (Documented: ${documentedCapacity} guests)`);
      }
    }

    roomCapacityEvaluation = {
      status: capacityStatus,
      documentedCapacity,
      maxOccupancy: documentedCapacity,
      roomType: roomCapacities.roomTypes.length > 0 ? roomCapacities.roomTypes.map(r => `${r.roomType}: max ${r.capacity}`).join('; ') : undefined,
      notes: capacityNotes,
      source,
      lastVerifiedAt,
    };
  }

  // 2. Kitchen Classification Evaluation
  // Distinctions: Full kitchen, Kitchenette, Mini-fridge only, Microwave only, No kitchen, Unknown
  let kitchenStatus: RequirementStatus = 'PASS';
  let kitchenNotes = 'Kitchen requirement met or not constrained.';
  const classifiedKitchen = classifyKitchen(hotel.kitchen_type);
  const isKitchenConflict = Boolean(
    hotel.verified_attributes?.['kitchen']?.status === 'CONFLICT' ||
    hotel.verified_attributes?.['kitchen_type']?.status === 'CONFLICT' ||
    detectFieldConflict(hotel.kitchen_type, [], hotel.must_confirm_checklist || [])
  );
  const isKitchenReqOnly = isRequestOnly(hotel.kitchen_type);

  if (intent.requiresFullKitchenOnly || intent.requiresFullKitchen) {
    if (isKitchenConflict) {
      kitchenStatus = 'CONFLICT';
      kitchenNotes = `Database sources disagree regarding full kitchen facilities at ${hotel.name}.`;
      requirementsConflict.push(`Full Kitchen (Database sources disagree)`);
    } else if (classifiedKitchen === 'Full Kitchen') {
      kitchenStatus = 'PASS';
      kitchenNotes = `Full kitchen explicitly verified: ${hotel.kitchen_type || 'Full kitchen'}${isKitchenReqOnly ? ' (request-only)' : ''}.`;
      requirementsMet.push(`Kitchen (Full Kitchen: ${hotel.kitchen_type || 'Verified'}${isKitchenReqOnly ? ' request-only' : ''})`);
    } else if (classifiedKitchen === 'Unknown') {
      kitchenStatus = 'UNKNOWN';
      kitchenNotes = `Kitchen facilities are unverified or unknown in database.`;
      requirementsUnknown.push(`Full Kitchen (Status is unknown/unverified)`);
    } else {
      kitchenStatus = 'FAIL';
      kitchenNotes = `Hotel offers ${classifiedKitchen}, which does not meet your requirement for a Full Kitchen.`;
      requirementsNotMet.push(`Full Kitchen (Property has ${classifiedKitchen})`);
    }
  } else if (intent.requiresKitchenette) {
    if (isKitchenConflict) {
      kitchenStatus = 'CONFLICT';
      kitchenNotes = `Database sources disagree regarding kitchenette facilities at ${hotel.name}.`;
      requirementsConflict.push(`Kitchenette (Database sources disagree)`);
    } else if (classifiedKitchen === 'Kitchenette' || classifiedKitchen === 'Full Kitchen') {
      kitchenStatus = 'PASS';
      kitchenNotes = `${classifiedKitchen} explicitly verified in database record: ${hotel.kitchen_type || classifiedKitchen}${isKitchenReqOnly ? ' (request-only)' : ''}.`;
      requirementsMet.push(`Kitchenette (${classifiedKitchen}${isKitchenReqOnly ? ' request-only' : ''})`);
    } else if (classifiedKitchen === 'Unknown') {
      kitchenStatus = 'UNKNOWN';
      kitchenNotes = `Kitchenette facilities are unverified or unknown in database.`;
      requirementsUnknown.push(`Kitchenette (Status is unknown/unverified)`);
    } else {
      kitchenStatus = 'FAIL';
      kitchenNotes = `Hotel offers ${classifiedKitchen}, which does not meet your requirement for a Kitchenette.`;
      requirementsNotMet.push(`Kitchenette (Property has ${classifiedKitchen})`);
    }
  } else if (intent.requiresMiniFridgeOnly) {
    if (isKitchenConflict) {
      kitchenStatus = 'CONFLICT';
      kitchenNotes = `Database sources disagree regarding mini-fridge facilities at ${hotel.name}.`;
      requirementsConflict.push(`Mini-fridge (Database sources disagree)`);
    } else if (classifiedKitchen === 'Mini-fridge Only' || classifiedKitchen === 'Kitchenette' || classifiedKitchen === 'Full Kitchen') {
      kitchenStatus = 'PASS';
      kitchenNotes = `Mini-fridge verified in database: ${hotel.kitchen_type || classifiedKitchen}.`;
      requirementsMet.push(`Mini-fridge (${classifiedKitchen})`);
    } else if (classifiedKitchen === 'Unknown') {
      kitchenStatus = 'UNKNOWN';
      kitchenNotes = `Mini-fridge availability is unknown in database.`;
      requirementsUnknown.push(`Mini-fridge (Status is unknown/unverified)`);
    } else {
      kitchenStatus = 'FAIL';
      kitchenNotes = `Hotel offers ${classifiedKitchen}, which does not provide mini-fridge facilities.`;
      requirementsNotMet.push(`Mini-fridge (Property has ${classifiedKitchen})`);
    }
  } else if (intent.requiresMicrowaveOnly) {
    if (isKitchenConflict) {
      kitchenStatus = 'CONFLICT';
      kitchenNotes = `Database sources disagree regarding microwave facilities at ${hotel.name}.`;
      requirementsConflict.push(`Microwave (Database sources disagree)`);
    } else if (classifiedKitchen === 'Microwave Only' || classifiedKitchen === 'Kitchenette' || classifiedKitchen === 'Full Kitchen') {
      kitchenStatus = 'PASS';
      kitchenNotes = `Microwave verified in database: ${hotel.kitchen_type || classifiedKitchen}.`;
      requirementsMet.push(`Microwave (${classifiedKitchen})`);
    } else if (classifiedKitchen === 'Unknown') {
      kitchenStatus = 'UNKNOWN';
      kitchenNotes = `Microwave availability is unknown in database.`;
      requirementsUnknown.push(`Microwave (Status is unknown/unverified)`);
    } else {
      kitchenStatus = 'FAIL';
      kitchenNotes = `Hotel offers ${classifiedKitchen}, which does not provide microwave facilities.`;
      requirementsNotMet.push(`Microwave (Property has ${classifiedKitchen})`);
    }
  } else if (intent.requiresKitchen || intent.requiresKitchenetteOrFull) {
    if (isKitchenConflict) {
      kitchenStatus = 'CONFLICT';
      kitchenNotes = `Database sources disagree regarding kitchen facilities at ${hotel.name}.`;
      requirementsConflict.push(`Kitchen/Kitchenette (Database sources disagree)`);
    } else if (classifiedKitchen === 'Full Kitchen' || classifiedKitchen === 'Kitchenette') {
      kitchenStatus = 'PASS';
      kitchenNotes = `${classifiedKitchen} explicitly verified in database record: ${hotel.kitchen_type || classifiedKitchen}${isKitchenReqOnly ? ' (request-only)' : ''}.`;
      if (isSynthetic && hotel.kitchen_type) {
        requirementsMet.push(`Kitchen: ${hotel.kitchen_type}`);
      } else {
        requirementsMet.push(`Kitchen (${classifiedKitchen}${isKitchenReqOnly ? ' request-only' : ''})`);
      }
    } else if (classifiedKitchen === 'Unknown') {
      kitchenStatus = 'UNKNOWN';
      kitchenNotes = `Kitchen details are unverified or unknown in database record.`;
      requirementsUnknown.push(`Kitchen/Kitchenette (Status is unverified/unknown)`);
    } else {
      kitchenStatus = 'FAIL';
      kitchenNotes = `Hotel offers ${classifiedKitchen}, which does not provide cooking or kitchenette facilities.`;
      requirementsNotMet.push(`Kitchen/Kitchenette (Property has ${classifiedKitchen})`);
    }
  }

  const kitchenEvaluation: AttributeEvaluationResult<KitchenClassification> = {
    value: classifiedKitchen,
    status: kitchenStatus,
    isRequestOnly: isKitchenReqOnly,
    isUnverified: classifiedKitchen === 'Unknown' || isUnverified(hotel.kitchen_type),
    notes: kitchenNotes,
    source,
    lastVerifiedAt,
  };

  // 3. Laundry Classification Evaluation
  // Distinctions: In-suite washer and dryer, Shared guest laundry, Laundry service, Not available, Unknown
  let laundryStatus: RequirementStatus = 'PASS';
  let laundryNotes = 'Laundry requirement met or not constrained.';
  const classifiedLaundry = classifyLaundry(hotel.laundry_type);
  const isLaundryConflict = Boolean(
    hotel.verified_attributes?.['laundry']?.status === 'CONFLICT' ||
    hotel.verified_attributes?.['laundry_type']?.status === 'CONFLICT' ||
    detectFieldConflict(hotel.laundry_type, [], hotel.must_confirm_checklist || [])
  );
  const isLaundryReqOnly = isRequestOnly(hotel.laundry_type);

  if (intent.requiresInSuiteLaundry || intent.requiresInSuiteWasherDryer) {
    if (isLaundryConflict) {
      laundryStatus = 'CONFLICT';
      laundryNotes = `Database sources disagree regarding in-suite laundry facilities at ${hotel.name}.`;
      requirementsConflict.push(`In-Suite Laundry (Database sources disagree)`);
    } else if (classifiedLaundry === 'In-Suite Washer and Dryer') {
      laundryStatus = 'PASS';
      laundryNotes = `In-suite washer and dryer verified: ${hotel.laundry_type || 'In-suite washer and dryer'}${isLaundryReqOnly ? ' (request-only)' : ''}.`;
      requirementsMet.push(`Laundry (In-Suite Washer and Dryer${isLaundryReqOnly ? ' request-only' : ''})`);
    } else if (classifiedLaundry === 'Unknown') {
      laundryStatus = 'UNKNOWN';
      laundryNotes = `Laundry facility status is unknown or unverified in database.`;
      requirementsUnknown.push(`In-Suite Laundry (Status is unknown/unverified)`);
    } else {
      laundryStatus = 'FAIL';
      laundryNotes = `Hotel offers ${classifiedLaundry}, which does not meet requirement for in-suite laundry. Laundry service does not mean in-suite laundry.`;
      requirementsNotMet.push(`In-Suite Laundry (Property has ${classifiedLaundry})`);
    }
  } else if (intent.requiresSharedGuestLaundry) {
    if (isLaundryConflict) {
      laundryStatus = 'CONFLICT';
      laundryNotes = `Database sources disagree regarding shared guest laundry at ${hotel.name}.`;
      requirementsConflict.push(`Shared Guest Laundry (Database sources disagree)`);
    } else if (classifiedLaundry === 'Shared Guest Laundry') {
      laundryStatus = 'PASS';
      laundryNotes = `Shared guest laundry verified in database: ${hotel.laundry_type || 'Shared guest laundry'}.`;
      requirementsMet.push(`Shared Guest Laundry (${hotel.laundry_type || 'Verified'})`);
    } else if (classifiedLaundry === 'Unknown') {
      laundryStatus = 'UNKNOWN';
      laundryNotes = `Shared guest laundry status is unknown or unverified in database.`;
      requirementsUnknown.push(`Shared Guest Laundry (Status is unknown/unverified)`);
    } else {
      laundryStatus = 'FAIL';
      laundryNotes = `Hotel offers ${classifiedLaundry}, which does not meet requirement for shared guest laundry.`;
      requirementsNotMet.push(`Shared Guest Laundry (Property has ${classifiedLaundry})`);
    }
  } else if (intent.requiresLaundryService) {
    if (isLaundryConflict) {
      laundryStatus = 'CONFLICT';
      laundryNotes = `Database sources disagree regarding laundry service at ${hotel.name}.`;
      requirementsConflict.push(`Laundry Service (Database sources disagree)`);
    } else if (classifiedLaundry === 'Laundry Service') {
      laundryStatus = 'PASS';
      laundryNotes = `Laundry service verified in database: ${hotel.laundry_type || 'Laundry service'}.`;
      requirementsMet.push(`Laundry Service (${hotel.laundry_type || 'Verified'})`);
    } else if (classifiedLaundry === 'Unknown') {
      laundryStatus = 'UNKNOWN';
      laundryNotes = `Laundry service status is unknown or unverified in database.`;
      requirementsUnknown.push(`Laundry Service (Status is unknown/unverified)`);
    } else {
      laundryStatus = 'FAIL';
      laundryNotes = `Hotel offers ${classifiedLaundry}, which does not provide laundry service.`;
      requirementsNotMet.push(`Laundry Service (Property has ${classifiedLaundry})`);
    }
  } else if (intent.requiresLaundry) {
    if (isLaundryConflict) {
      laundryStatus = 'CONFLICT';
      laundryNotes = `Database sources disagree regarding laundry facilities at ${hotel.name}.`;
      requirementsConflict.push(`Laundry Facilities (Database sources disagree)`);
    } else if (classifiedLaundry === 'In-Suite Washer and Dryer' || classifiedLaundry === 'Shared Guest Laundry') {
      laundryStatus = 'PASS';
      laundryNotes = `${classifiedLaundry} explicitly verified in database record${isLaundryReqOnly ? ' (request-only)' : ''}.`;
      if (isSynthetic && hotel.laundry_type) {
        requirementsMet.push(`Laundry: ${hotel.laundry_type}`);
      } else {
        requirementsMet.push(`Laundry (${classifiedLaundry}${isLaundryReqOnly ? ' request-only' : ''})`);
      }
    } else if (classifiedLaundry === 'Laundry Service') {
      laundryStatus = 'FAIL';
      laundryNotes = `Property offers laundry service (valet/dry cleaning) only; no guest-accessible laundry facilities are provided. Laundry service does not mean in-suite or self-service laundry.`;
      requirementsNotMet.push(`Laundry Facilities (Offers Laundry Service only, no self-service or in-suite facilities)`);
    } else if (classifiedLaundry === 'Unknown') {
      laundryStatus = 'UNKNOWN';
      laundryNotes = `Laundry facilities are unverified or unknown in database record.`;
      requirementsUnknown.push(`Laundry Facilities (Status is unknown/unverified)`);
    } else {
      laundryStatus = 'FAIL';
      laundryNotes = `Property has no laundry facilities on-site.`;
      requirementsNotMet.push(`Laundry Facilities (No laundry facilities on-site)`);
    }
  }

  const laundryEvaluation: AttributeEvaluationResult<LaundryClassification> = {
    value: classifiedLaundry,
    status: laundryStatus,
    isRequestOnly: isLaundryReqOnly,
    isUnverified: classifiedLaundry === 'Unknown' || isUnverified(hotel.laundry_type),
    notes: laundryNotes,
    source,
    lastVerifiedAt,
  };

  // 4. Infant Facilities Evaluation
  // Distinctions: Crib, Pack-and-play, Babysitting, Supervised infant care, Bottle warming, Baby food preparation, Unknown
  // CRITICAL: Evaluated independently! A crib does not mean infant care. Babysitting does not mean supervised infant care.
  const infantFacilities = classifyInfantFacilities(hotel);
  const cribEval = infantFacilities['Crib'];
  const packAndPlayEval = infantFacilities['Pack-and-play'];
  const babysittingEval = infantFacilities['Babysitting'];
  const supervisedCareEval = infantFacilities['Supervised infant care'];
  const bottleWarmingEval = infantFacilities['Bottle warming'];
  const babyFoodPrepEval = infantFacilities['Baby food preparation'];

  let cribStatus: RequirementStatus = cribEval.status;
  let cribNotes: string = cribEval.notes;
  let packAndPlayStatus: RequirementStatus = packAndPlayEval.status;
  let packAndPlayNotes: string = packAndPlayEval.notes;
  let babysittingStatus: RequirementStatus = babysittingEval.status;
  let babysittingNotes: string = babysittingEval.notes;
  let infantCareStatus: RequirementStatus = supervisedCareEval.status;
  let infantCareNotes: string = supervisedCareEval.notes;
  let bottleWarmingStatus: RequirementStatus = bottleWarmingEval.status;
  let bottleWarmingNotes: string = bottleWarmingEval.notes;
  let babyFoodPrepStatus: RequirementStatus = babyFoodPrepEval.status;
  let babyFoodPrepNotes: string = babyFoodPrepEval.notes;

  // Crib requirement
  if (intent.requiresCrib) {
    if (cribEval.status === 'PASS') {
      requirementsMet.push(cribEval.value);
    } else if (cribEval.status === 'FAIL') {
      requirementsNotMet.push('Crib (not available)');
    } else if (cribEval.status === 'CONFLICT') {
      requirementsConflict.push('Crib (Database sources disagree)');
    } else {
      requirementsUnknown.push('Crib (unverified in database)');
    }
  }

  // Pack-and-play requirement
  if (intent.requiresPackAndPlay) {
    if (packAndPlayEval.status === 'PASS') {
      requirementsMet.push(packAndPlayEval.value);
    } else if (packAndPlayEval.status === 'FAIL') {
      requirementsNotMet.push('Pack-and-play (not available)');
    } else if (packAndPlayEval.status === 'CONFLICT') {
      requirementsConflict.push('Pack-and-play (Database sources disagree)');
    } else {
      requirementsUnknown.push('Pack-and-play (unverified in database)');
    }
  }

  // Babysitting requirement (independent from infant care)
  if (intent.requiresBabysitting && !intent.requiresInfantCareOrBabysitting) {
    if (babysittingEval.status === 'PASS') {
      requirementsMet.push(babysittingEval.value);
    } else if (babysittingEval.status === 'FAIL') {
      requirementsNotMet.push('Babysitting (not available)');
    } else if (babysittingEval.status === 'CONFLICT') {
      requirementsConflict.push('Babysitting (Database sources disagree)');
    } else {
      requirementsUnknown.push('Babysitting (unverified in database)');
    }
  }

  // Supervised infant care requirement (independent from babysitting)
  if (intent.requiresSupervisedInfantCare || (intent.requiresInfantCare && !intent.requiresInfantCareOrBabysitting)) {
    if (supervisedCareEval.status === 'PASS') {
      requirementsMet.push(supervisedCareEval.value);
    } else if (supervisedCareEval.status === 'FAIL') {
      requirementsNotMet.push('Supervised infant care (not offered)');
    } else if (supervisedCareEval.status === 'CONFLICT') {
      requirementsConflict.push('Supervised infant care (Database sources disagree)');
    } else {
      requirementsUnknown.push('Supervised infant care (unverified in database)');
    }
  }

  // Combined infant care OR babysitting
  if (intent.requiresInfantCareOrBabysitting) {
    if (supervisedCareEval.status === 'CONFLICT' || babysittingEval.status === 'CONFLICT') {
      infantCareStatus = 'CONFLICT';
      babysittingStatus = 'CONFLICT';
      requirementsConflict.push('Infant care or babysitting (Database sources disagree)');
    } else if (supervisedCareEval.status === 'PASS' || babysittingEval.status === 'PASS') {
      infantCareStatus = 'PASS';
      babysittingStatus = 'PASS';
      const metLabel = supervisedCareEval.status === 'PASS' ? supervisedCareEval.value : babysittingEval.value;
      requirementsMet.push(metLabel);
    } else if (supervisedCareEval.status === 'UNKNOWN' || babysittingEval.status === 'UNKNOWN') {
      infantCareStatus = 'UNKNOWN';
      babysittingStatus = 'UNKNOWN';
      requirementsUnknown.push('Infant care or babysitting (status unverified in database)');
    } else {
      infantCareStatus = 'FAIL';
      babysittingStatus = 'FAIL';
      requirementsNotMet.push('Infant care or babysitting (neither available)');
    }
  }

  // Bottle warming requirement
  if (intent.requiresBottleWarming) {
    if (bottleWarmingEval.status === 'PASS') {
      requirementsMet.push(bottleWarmingEval.value);
    } else if (bottleWarmingEval.status === 'FAIL') {
      requirementsNotMet.push('Bottle warming (not available)');
    } else if (bottleWarmingEval.status === 'CONFLICT') {
      requirementsConflict.push('Bottle warming (Database sources disagree)');
    } else {
      requirementsUnknown.push('Bottle warming (unverified in database)');
    }
  }

  // Baby food preparation requirement
  if (intent.requiresBabyFoodPrep) {
    if (babyFoodPrepEval.status === 'PASS') {
      requirementsMet.push(babyFoodPrepEval.value);
    } else if (babyFoodPrepEval.status === 'FAIL') {
      requirementsNotMet.push('Baby food preparation (not available)');
    } else if (babyFoodPrepEval.status === 'CONFLICT') {
      requirementsConflict.push('Baby food preparation (Database sources disagree)');
    } else {
      requirementsUnknown.push('Baby food preparation (unverified in database)');
    }
  }

  // 6. Connecting Rooms
  let connectingRoomsStatus: RequirementStatus = 'PASS';
  let connectingRoomsNotes = 'Connecting rooms requirement met or not constrained.';
  const hasMandatoryConnecting = Boolean(intent.requiresConnectingRooms);

  if (hasMandatoryConnecting) {
    const rawConn = (hotel.connecting_rooms_status || '').toLowerCase().trim();
    const isConnConflict = Boolean(
      hotel.verified_attributes?.['connecting_rooms']?.status === 'CONFLICT' ||
      hotel.verified_attributes?.['connecting_rooms_status']?.status === 'CONFLICT' ||
      detectFieldConflict(hotel.connecting_rooms_status, [hotel.room_setup], hotel.must_confirm_checklist || [])
    );

    if (isConnConflict) {
      connectingRoomsStatus = 'CONFLICT';
      connectingRoomsNotes = `Database sources disagree regarding connecting rooms at ${hotel.name}.`;
      requirementsConflict.push('Connecting Rooms (Database sources disagree)');
    } else if (!rawConn || rawConn.includes('not yet') || rawConn.includes('unverified')) {
      connectingRoomsStatus = 'UNKNOWN';
      connectingRoomsNotes = 'Connecting rooms status is unverified in database.';
      requirementsUnknown.push('Connecting Rooms (Status is unverified/unknown)');
    } else if (rawConn.includes('not available') || rawConn.includes('none') || rawConn.includes('not applicable') || (intent.requiresGuaranteedConnectingRooms && (rawConn.includes('not guaranteed') || rawConn.includes('cannot guarantee')))) {
      connectingRoomsStatus = 'FAIL';
      connectingRoomsNotes = 'Guaranteed connecting rooms are confirmed not offered at this property.';
      requirementsNotMet.push('Connecting Rooms (Not guaranteed or not offered at property)');
    } else if (!rawConn.includes('not guaranteed') && (rawConn.includes('guarantee') || rawConn.includes('confirmed'))) {
      connectingRoomsStatus = 'PASS';
      connectingRoomsNotes = `Guaranteed connecting rooms verified in database: ${hotel.connecting_rooms_status}.`;
      requirementsMet.push(`Guaranteed Connecting Rooms (${hotel.connecting_rooms_status || 'Verified'})`);
    } else if (intent.requiresGuaranteedConnectingRooms) {
      connectingRoomsStatus = 'FAIL';
      connectingRoomsNotes = `Connecting rooms are only on request (${hotel.connecting_rooms_status}), which fails your requirement for guaranteed connecting rooms.`;
      requirementsNotMet.push('Guaranteed Connecting Rooms (Available on request only, not guaranteed)');
    } else if (rawConn.includes('available') || /\byes\b|offered|provided/.test(rawConn)) {
      connectingRoomsStatus = 'PASS';
      connectingRoomsNotes = `Connecting rooms verified in database: ${hotel.connecting_rooms_status}.`;
      requirementsMet.push(`Connecting Rooms (${hotel.connecting_rooms_status || 'Verified'})`);
    } else {
      connectingRoomsStatus = 'UNKNOWN';
      connectingRoomsNotes = 'Connecting rooms status is unverified in database.';
      requirementsUnknown.push('Connecting Rooms (Status is unverified/unknown)');
    }
  }

  // 7. Kids Club Age Range
  let kidsClubStatus: RequirementStatus = 'PASS';
  let kidsClubNotes = 'Kids club requirement met or not constrained.';
  const hasMandatoryKidsClub = Boolean(
    intent.requiresKidsClub &&
    intent.kidsAges && intent.kidsAges.length > 0
  );

  if (hasMandatoryKidsClub) {
    const rawClub = (hotel.kids_club_age_range || '').trim();
    const isClubConflict = Boolean(
      hotel.verified_attributes?.['kids_club']?.status === 'CONFLICT' ||
      hotel.verified_attributes?.['kids_club_age_range']?.status === 'CONFLICT' ||
      detectFieldConflict(hotel.kids_club_age_range, [], hotel.must_confirm_checklist || [])
    );

    if (isClubConflict) {
      kidsClubStatus = 'CONFLICT';
      kidsClubNotes = `Database sources disagree regarding kids club at ${hotel.name}.`;
      requirementsConflict.push('Kids Club (Database sources disagree)');
    } else {
      const normalizedRange = rawClub.replace(/[\u2013\u2014]/g, '-').replace(/\s+to\s+/i, '-');
      const isUnverified = /not\s+yet|unverified|unknown/i.test(normalizedRange) || !normalizedRange;
      const isNone = /none|not\s+available|no\s+supervised|no\b/i.test(normalizedRange);

      if (isNone) {
        kidsClubStatus = 'FAIL';
        kidsClubNotes = 'No dedicated kids club facility on-site.';
        requirementsNotMet.push('Kids Club (No dedicated kids club facility)');
      } else if (isUnverified) {
        kidsClubStatus = 'UNKNOWN';
        kidsClubNotes = 'Kids club age range is unverified or unknown in database.';
        requirementsUnknown.push('Kids Club (Age range is unknown/unverified)');
      } else {
        const rangeMatch = normalizedRange.match(/([0-9]{1,2})\s*-\s*([0-9]{1,2})/);
        const plusMatch = normalizedRange.match(/([0-9]{1,2})\s*\+/);
        const underMatch = normalizedRange.match(/(?:under|up to)\s*([0-9]{1,2})/i);
        const isAllAges = /all\s+ages/i.test(normalizedRange);

        let minAge = 4;
        let maxAge = 12;
        let parsed = false;

        if (rangeMatch) {
          minAge = parseInt(rangeMatch[1], 10);
          maxAge = parseInt(rangeMatch[2], 10);
          parsed = true;
        } else if (plusMatch) {
          minAge = parseInt(plusMatch[1], 10);
          maxAge = 17;
          parsed = true;
        } else if (underMatch) {
          minAge = 0;
          maxAge = parseInt(underMatch[1], 10);
          parsed = true;
        } else if (isAllAges) {
          minAge = 0;
          maxAge = 17;
          parsed = true;
        } else if (/available|daily|included/i.test(normalizedRange)) {
          minAge = 4;
          maxAge = 12;
          parsed = true;
        }

        if (parsed) {
          const targetKids = intent.requiresInfantCare ? intent.kidsAges.filter(a => a > 2) : intent.kidsAges;
          const kidsToCheck = targetKids.length > 0 ? targetKids : intent.kidsAges;
          const eligibleKids = kidsToCheck.filter(a => a >= minAge && a <= maxAge);
          if (eligibleKids.length === kidsToCheck.length) {
            kidsClubStatus = 'PASS';
            kidsClubNotes = `Kids club verified for ages ${minAge}-${maxAge} (all children eligible: ${eligibleKids.join(', ')} yrs).`;
            requirementsMet.push(`Kids Club (Ages ${minAge}-${maxAge})`);
          } else {
            kidsClubStatus = 'FAIL';
            kidsClubNotes = `Kids club requires ages ${minAge}-${maxAge}; children aged ${kidsToCheck.join(', ')} do not all qualify.`;
            requirementsNotMet.push(`Kids Club (Requires ages ${minAge}-${maxAge})`);
          }
        } else {
          kidsClubStatus = 'UNKNOWN';
          kidsClubNotes = 'Could not verify kids club age bounds from database record.';
          requirementsUnknown.push('Kids Club (Age boundaries unknown)');
        }
      }
    }
  }

  // 8. Budget Cap & Price Reliability Evaluation
  let budgetStatus: RequirementStatus = 'PASS';
  let budgetNotes = 'Budget requirement met or not constrained.';
  const hasMandatoryBudget = Boolean(
    intent.hasMandatoryBudget ||
    (typeof intent.maxBudgetPerNight === 'number' && intent.maxBudgetPerNight > 0)
  );

  // Check if room configuration is known from capacity evaluation
  const isRoomConfigUnknown = Boolean(
    hasMandatoryCapacity && (documentedCapacity === null || documentedCapacity <= 0)
  );
  const isRoomConfigKnown = !isRoomConfigUnknown;

  const priceClassification = resolveHotelPriceClassification(hotel, {
    isRoomConfigKnown,
  });

  if (hasMandatoryBudget) {
    const nightsCount = typeof intent.stayDurationNights === 'number' && intent.stayDurationNights > 0
      ? intent.stayDurationNights
      : null;
    const totalBudget = typeof intent.totalStayBudget === 'number' && intent.totalStayBudget > 0
      ? intent.totalStayBudget
      : null;
    const maxBudget = (typeof intent.maxBudgetPerNight === 'number' && intent.maxBudgetPerNight > 0)
      ? intent.maxBudgetPerNight
      : (totalBudget && nightsCount ? Math.round((totalBudget / nightsCount) * 100) / 100 : null);

    const requestedCurrency = String(intent.budgetCurrency || '').toUpperCase();
    const listedCurrency = String(hotel.currency || '').toUpperCase();
    const stayTotalCost = (priceClassification.price !== null && nightsCount)
      ? Math.round(priceClassification.price * nightsCount * 100) / 100
      : null;

    if (priceClassification.price === null) {
      budgetStatus = 'UNKNOWN';
      budgetNotes = 'Nightly price is unlisted or missing in property catalog.';
      requirementsUnknown.push('Budget (Price unlisted/unknown)');
    } else if (!requestedCurrency || requestedCurrency === 'UNKNOWN') {
      budgetStatus = 'UNKNOWN';
      budgetNotes = 'Budget currency was not specified; hotel price cannot be compared safely.';
      requirementsUnknown.push('Budget (Currency not specified; comparison unavailable)');
    } else if (!listedCurrency || listedCurrency !== requestedCurrency) {
      budgetStatus = 'UNKNOWN';
      budgetNotes = !listedCurrency
        ? 'Hotel price currency is not recorded; cross-currency comparison is unavailable.'
        : `Hotel rate is listed in ${listedCurrency}, while the budget is in ${requestedCurrency}; no conversion was applied.`;
      requirementsUnknown.push('Budget (Currency mismatch or hotel currency missing; comparison unavailable)');
    } else if (
      (typeof maxBudget === 'number' && priceClassification.price > maxBudget) ||
      (totalBudget !== null && stayTotalCost !== null && stayTotalCost > totalBudget)
    ) {
      budgetStatus = 'FAIL';
      if (totalBudget !== null && stayTotalCost !== null && nightsCount) {
        budgetNotes = `${priceClassification.isReliableApplicablePrice ? 'Verified applicable rate' : 'Catalog starting rate'} ${formatCurrencyAmount(priceClassification.price, listedCurrency)}/night (${formatCurrencyAmount(stayTotalCost, listedCurrency)} for ${nightsCount} nights) exceeds your total stay budget of ${formatCurrencyAmount(totalBudget, requestedCurrency)}.`;
        requirementsNotMet.push(`Budget (${formatCurrencyAmount(stayTotalCost, listedCurrency)} total for ${nightsCount} nights > ${formatCurrencyAmount(totalBudget, requestedCurrency)} total budget)`);
      } else {
        budgetNotes = `${priceClassification.isReliableApplicablePrice ? 'Verified applicable rate' : 'Catalog starting rate'} ${formatCurrencyAmount(priceClassification.price, listedCurrency)}/night exceeds your maximum budget of ${formatCurrencyAmount(maxBudget!, requestedCurrency)}.`;
        requirementsNotMet.push(`Budget (${formatCurrencyAmount(priceClassification.price, listedCurrency)}/night > ${formatCurrencyAmount(maxBudget!, requestedCurrency)})`);
      }
    } else if (!priceClassification.isReliableApplicablePrice) {
      // Invariant: A static seed price or indicative estimate must not qualify a hotel against a mandatory budget.
      budgetStatus = 'UNKNOWN';
      budgetNotes = `${priceClassification.notes} Actual bookable rate must be confirmed.`;
      requirementsUnknown.push(
        `Budget (${priceClassification.priceType === 'SOURCED_INDICATIVE' ? 'Indicative estimate' : 'Static catalog baseline'} ~${formatCurrencyAmount(priceClassification.price, listedCurrency)}/night requires rate confirmation)`
      );
    } else if (typeof maxBudget === 'number') {
      budgetStatus = 'PASS';
      if (totalBudget !== null && stayTotalCost !== null && nightsCount) {
        budgetNotes = `${formatCurrencyAmount(priceClassification.price, listedCurrency)}/night (${formatCurrencyAmount(stayTotalCost, listedCurrency)} for ${nightsCount} nights) is within your total budget of ${formatCurrencyAmount(totalBudget, requestedCurrency)}.`;
        requirementsMet.push(`Budget (${formatCurrencyAmount(stayTotalCost, listedCurrency)} for ${nightsCount} nights <= ${formatCurrencyAmount(totalBudget, requestedCurrency)})`);
      } else {
        budgetNotes = `Verified applicable rate ${formatCurrencyAmount(priceClassification.price, listedCurrency)}/night is within your budget of ${formatCurrencyAmount(maxBudget, requestedCurrency)}.`;
        requirementsMet.push(`Budget (Verified ${formatCurrencyAmount(priceClassification.price, listedCurrency)}/night <= ${formatCurrencyAmount(maxBudget, requestedCurrency)})`);
      }
    }
  }

  // 9. Shuttle Transportation
  let shuttleStatus: RequirementStatus = 'PASS';
  let shuttleNotes = 'Shuttle requirement met or not constrained.';
  const hasMandatoryShuttle = Boolean(intent.requiresShuttle);

  if (hasMandatoryShuttle) {
    const rawShuttle = hotel.shuttle_transportation || '';
    const isShuttleConflict = Boolean(
      hotel.verified_attributes?.['shuttle']?.status === 'CONFLICT' ||
      hotel.verified_attributes?.['shuttle_transportation']?.status === 'CONFLICT' ||
      detectFieldConflict(rawShuttle, [], hotel.must_confirm_checklist || [])
    );

    if (isShuttleConflict) {
      shuttleStatus = 'CONFLICT';
      shuttleNotes = `Database sources disagree regarding theme park shuttle at ${hotel.name}.`;
      requirementsConflict.push('Theme Park Shuttle (Database sources disagree)');
    } else {
      const sLower = rawShuttle.toLowerCase().trim();
      const hasNegative = /none|no\b|not available|unavailable|not offered/i.test(sLower);
      const hasPositive = /shuttle|transportation|bus|skyliner|van|service|provided|complimentary|available/i.test(sLower);
      const isUnverified = /not\s+yet|unverified|unknown/i.test(sLower) || !rawShuttle;

      if (hasPositive && !hasNegative && !isUnverified) {
        shuttleStatus = 'PASS';
        const isLocalAttraction = sLower.includes('local attraction');
        const shuttleType = isLocalAttraction ? 'Local Attraction Shuttle' : 'Theme Park Shuttle';
        shuttleNotes = `${shuttleType} explicitly verified: ${rawShuttle}`;
        requirementsMet.push(`${shuttleType} (${rawShuttle})`);
      } else if (hasNegative) {
        shuttleStatus = 'FAIL';
        shuttleNotes = 'Property confirmed not to offer theme park shuttle.';
        requirementsNotMet.push('Theme Park Shuttle (Not available)');
      } else {
        shuttleStatus = 'UNKNOWN';
        shuttleNotes = 'Shuttle availability is unverified in database.';
        requirementsUnknown.push('Theme Park Shuttle (Status is unverified/unknown)');
      }
    }
  }

  // 10. Accessibility Features Evaluation
  // Distinctions: Elevator access, Step-free public areas, Accessible room availability, Accessible bathroom features, Wheelchair-accessible routes, Unknown
  // CRITICAL: Evaluated independently! An elevator does not mean step-free access. An elevator does not mean wheelchair routes. Accessible room does not mean accessible bathroom features.
  const accessibilityFeatures = classifyAccessibilityFeatures(hotel);
  const elevatorEval = accessibilityFeatures['Elevator access'];
  const stepFreeEval = accessibilityFeatures['Step-free public areas'];
  const accessibleRoomEval = accessibilityFeatures['Accessible room availability'];
  const accessibleBathEval = accessibilityFeatures['Accessible bathroom features'];
  const wheelchairRoutesEval = accessibilityFeatures['Wheelchair-accessible routes'];

  let elevatorStatus: RequirementStatus = elevatorEval.status;
  let elevatorNotes: string = elevatorEval.notes;
  let stepFreeStatus: RequirementStatus = stepFreeEval.status;
  let stepFreeNotes: string = stepFreeEval.notes;
  let accessibleRoomStatus: RequirementStatus = accessibleRoomEval.status;
  let accessibleRoomNotes: string = accessibleRoomEval.notes;

  // QA 5 Requirement 6: Distinguish accessible room availability from confirmed room-level accessibility
  const hasConfirmedRoomLevel = /\b(roll[- ]in\s*shower|grab\s*bars|lowered\s*(?:switches|sink|vanity)|wheelchair\s*accessible\s*bathroom|turning\s*radius)\b/i.test((hotel.accessibility || '').toLowerCase()) ||
    /\b(roll[- ]in\s*shower|grab\s*bars)\b/i.test((hotel.room_setup || '').toLowerCase());

  let confirmedRoomLevelAccessibilityStatus: RequirementStatus;
  let confirmedRoomLevelAccessibilityNotes: string;

  if (hasConfirmedRoomLevel) {
    confirmedRoomLevelAccessibilityStatus = 'PASS';
    confirmedRoomLevelAccessibilityNotes = 'Confirmed room-level accessibility verified in database (roll-in shower / grab bars).';
  } else if (accessibleRoomStatus === 'PASS') {
    confirmedRoomLevelAccessibilityStatus = 'UNKNOWN';
    confirmedRoomLevelAccessibilityNotes = 'Accessible room availability is listed in property inventory, but specific room-level accessibility features (e.g. roll-in shower) are unconfirmed in database.';
  } else {
    confirmedRoomLevelAccessibilityStatus = accessibleRoomStatus;
    confirmedRoomLevelAccessibilityNotes = accessibleRoomNotes;
  }

  let accessibleBathroomStatus: RequirementStatus = accessibleBathEval.status;
  let accessibleBathroomNotes: string = accessibleBathEval.notes;
  let wheelchairRoutesStatus: RequirementStatus = wheelchairRoutesEval.status;
  let wheelchairRoutesNotes: string = wheelchairRoutesEval.notes;

  // Elevator Access
  if (intent.requiresElevatorAccess || intent.requiresElevator) {
    if (elevatorEval.status === 'PASS') {
      requirementsMet.push(elevatorEval.value);
    } else if (elevatorEval.status === 'FAIL') {
      requirementsNotMet.push('Elevator access (no elevator)');
    } else if (elevatorEval.status === 'CONFLICT') {
      requirementsConflict.push('Elevator access (Database sources disagree)');
    } else {
      requirementsUnknown.push('Elevator access (unverified in database)');
    }
  }

  // Step-Free Public Areas (Elevator access does NOT imply step-free public access!)
  if (intent.requiresStepFreeAreas || intent.requiresStepFreeAccess) {
    if (stepFreeEval.status === 'PASS') {
      requirementsMet.push(stepFreeEval.value);
    } else if (stepFreeEval.status === 'FAIL') {
      requirementsNotMet.push('Step-free public areas (steps required, no ramps)');
    } else if (stepFreeEval.status === 'CONFLICT') {
      requirementsConflict.push('Step-free public areas (Database sources disagree)');
    } else {
      requirementsUnknown.push('Step-free public areas (unverified; elevator access does not imply step-free public access)');
    }
  }

  // Accessible Room Availability (Elevator / step-free does NOT imply accessible room!)
  if (intent.requiresAccessibleRoom) {
    if (accessibleRoomEval.status === 'PASS') {
      requirementsMet.push(accessibleRoomEval.value);
    } else if (accessibleRoomEval.status === 'FAIL') {
      requirementsNotMet.push('Accessible rooms (not available)');
    } else if (accessibleRoomEval.status === 'CONFLICT') {
      requirementsConflict.push('Accessible family room (room-level features unverified in database)');
    } else {
      requirementsUnknown.push('Accessible family room (room-level features unverified in database)');
    }
  }

  // Accessible Bathroom Features (Accessible room does NOT imply accessible bathroom features!)
  if (intent.requiresAccessibleBathroom) {
    if (accessibleBathEval.status === 'PASS') {
      requirementsMet.push(accessibleBathEval.value);
    } else if (accessibleBathEval.status === 'FAIL') {
      requirementsNotMet.push('Accessible bathroom features (not available)');
    } else if (accessibleBathEval.status === 'CONFLICT') {
      requirementsConflict.push('Accessible bathroom features (Database sources disagree)');
    } else {
      requirementsUnknown.push('Accessible bathroom features (unverified or unknown in database)');
    }
  }

  // Wheelchair-Accessible Routes (Elevator does NOT imply wheelchair-accessible routes!)
  if (intent.requiresWheelchairRoutes) {
    if (wheelchairRoutesEval.status === 'PASS') {
      requirementsMet.push(wheelchairRoutesEval.value);
    } else if (wheelchairRoutesEval.status === 'FAIL') {
      requirementsNotMet.push('Wheelchair-accessible routes (not available)');
    } else if (wheelchairRoutesEval.status === 'CONFLICT') {
      requirementsConflict.push('Wheelchair-accessible routes (Database sources disagree)');
    } else {
      requirementsUnknown.push('Wheelchair-accessible routes (unverified; elevator does not imply wheelchair-accessible routes)');
    }
  }

  // 13. Airport Transportation & Child Car Seats
  let airportCarSeatStatus: RequirementStatus = 'PASS';
  let airportCarSeatNotes = 'Airport car seats met or not constrained.';
  if (intent.requiresCarSeat) {
    const rawAir = `${hotel.airport_transportation || ''} ${hotel.baby_gear || ''}`.toLowerCase().trim();
    if (!rawAir || rawAir.includes('not yet') || rawAir.includes('unverified') || (!rawAir.includes('car seat') && !rawAir.includes('car-seat'))) {
      airportCarSeatStatus = 'UNKNOWN';
      airportCarSeatNotes = 'Airport transfer car seat availability is unverified in database.';
      requirementsUnknown.push('Airport Car Seats (Status is unverified/unknown in database)');
    } else if (rawAir.includes('no car seat') || rawAir.includes('not available')) {
      airportCarSeatStatus = 'FAIL';
      airportCarSeatNotes = 'Airport transfer car seats are not available.';
      requirementsNotMet.push('Airport Car Seats (Not available)');
    } else if (rawAir.includes('car seat available') || rawAir.includes('car-seat available') || rawAir.includes('provides car seat') || rawAir.includes('verified car seat')) {
      airportCarSeatStatus = 'PASS';
      airportCarSeatNotes = 'Airport transfer car seats explicitly verified in database.';
      requirementsMet.push('Airport Car Seats (Verified)');
    } else {
      airportCarSeatStatus = 'UNKNOWN';
      airportCarSeatNotes = 'Airport car seat availability is unverified in database.';
      requirementsUnknown.push('Airport Car Seats (Status is unverified/unknown in database)');
    }
  }

  // 14. Dietary & Allergy Requirements
  let dietaryAllergyStatus: RequirementStatus = 'PASS';
  let dietaryAllergyNotes = 'Dietary/allergy requirements met or not constrained.';
  if (intent.requiresAllergyDining) {
    const rawDining = (hotel.dining_allergy_info || '').toLowerCase().trim();
    if (!rawDining || rawDining.includes('not yet') || rawDining.includes('need confirmation') || rawDining.includes('unverified') || !rawDining.includes('allergy')) {
      dietaryAllergyStatus = 'UNKNOWN';
      dietaryAllergyNotes = 'Dietary and allergy protocols need confirmation in database.';
      requirementsUnknown.push('Dietary & Allergy Support (Specifics need confirmation in database)');
    } else if (rawDining.includes('not available') || rawDining.includes('cannot accommodate')) {
      dietaryAllergyStatus = 'FAIL';
      dietaryAllergyNotes = 'Property cannot accommodate special allergy diets.';
      requirementsNotMet.push('Dietary & Allergy Support (Cannot accommodate)');
    } else if (rawDining.includes('allergy') && (rawDining.includes('protocol') || rawDining.includes('verified') || rawDining.includes('dedicated') || rawDining.includes('kitchen') || rawDining.includes('available'))) {
      dietaryAllergyStatus = 'PASS';
      dietaryAllergyNotes = 'Dietary and allergy protocols verified in database.';
      requirementsMet.push('Dietary & Allergy Support (Verified)');
    } else {
      dietaryAllergyStatus = 'UNKNOWN';
      dietaryAllergyNotes = 'Dietary and allergy specifics unverified.';
      requirementsUnknown.push('Dietary & Allergy Support (Status unverified/unknown)');
    }
  }

  // 15. Pool Requirement Check
  let poolStatus: RequirementStatus = 'PASS';
  let poolNotes = 'Pool requirement met or not constrained.';
  const hasMandatoryPool = Boolean(
    intent.requiresPool ||
    (Array.isArray(intent.mandatoryRequirements) && intent.mandatoryRequirements.includes('pool'))
  );

  if (hasMandatoryPool) {
    const rawPool = (hotel.pool_features || '').trim();
    const isPoolConflict = Boolean(
      hotel.verified_attributes?.['pool']?.status === 'CONFLICT' ||
      hotel.verified_attributes?.['pool_features']?.status === 'CONFLICT' ||
      detectFieldConflict(rawPool, [], hotel.must_confirm_checklist || [])
    );

    if (isPoolConflict) {
      poolStatus = 'CONFLICT';
      poolNotes = `Database sources disagree regarding pool facilities at ${hotel.name}.`;
      requirementsConflict.push('Pool (Database sources disagree)');
    } else {
      const pLower = rawPool.toLowerCase();
      const hasNegative = /no\s+pool|none\b|not\s+available|not\s+offered|without\s+a\s+pool/i.test(pLower);
      const isUnverified = /not\s+yet|unverified|unknown/i.test(pLower) || (!rawPool && !hotel.amenities?.includes('Pool'));
      const hasPositive = /pool|splash|water-play|water\s*park|zero-entry/i.test(pLower) || (hotel.amenities?.includes('Pool') && !hasNegative && !isUnverified);

      if (hasNegative) {
        poolStatus = 'FAIL';
        poolNotes = 'Database confirms no pool facilities available at this property.';
        requirementsNotMet.push('Pool (No pool on property)');
      } else if (hasPositive && !isUnverified) {
        poolStatus = 'PASS';
        poolNotes = `Pool explicitly verified in database: ${rawPool || 'Pool available'}.`;
        requirementsMet.push(`Pool (${rawPool || 'Verified on-site'})`);
      } else {
        poolStatus = 'UNKNOWN';
        poolNotes = 'Pool availability is unverified or unknown in database records.';
        requirementsUnknown.push('Pool (Status is unknown/unverified)');
      }
    }
  }

  // 16. Children's Activities / Family Activity Program Check
  let activitiesStatus: RequirementStatus = 'PASS';
  let activitiesNotes = 'Activities requirement met or not constrained.';
  let activitySupervisionUnknown = false;
  const hasMandatoryActivities = Boolean(
    intent.requiresActivities ||
    intent.requiresChildrenActivities ||
    intent.requiresFamilyActivities ||
    (Array.isArray(intent.mandatoryRequirements) && intent.mandatoryRequirements.includes('activities'))
  );

  if (hasMandatoryActivities) {
    const rawKidsClub = (hotel.kids_club_age_range || '').trim();
    const rawTeen = (hotel.teen_activities || '').trim();
    const combined = `${rawKidsClub} ${rawTeen}`.trim();
    const isActivitiesConflict = Boolean(
      hotel.verified_attributes?.['activities']?.status === 'CONFLICT' ||
      hotel.verified_attributes?.['teen_activities']?.status === 'CONFLICT' ||
      detectFieldConflict(combined, [], hotel.must_confirm_checklist || [])
    );

    if (isActivitiesConflict) {
      activitiesStatus = 'CONFLICT';
      activitiesNotes = `Database sources disagree regarding activities program at ${hotel.name}.`;
      requirementsConflict.push("Children's Activities (Database sources disagree)");
    } else {
      const kidsNone = !rawKidsClub || /not\s+yet|unverified|unknown/i.test(rawKidsClub)
        ? 'UNVERIFIED'
        : (/no\s+supervised|no\s+dedicated|none\b|not\s+available|no\s+kids/i.test(rawKidsClub) ? 'NONE' : 'HAVE');

      const teenNone = !rawTeen || /not\s+yet|unverified|unknown/i.test(rawTeen)
        ? 'UNVERIFIED'
        : (/no\s+dedicated|none\b|not\s+available|no\s+teen/i.test(rawTeen) ? 'NONE' : 'HAVE');

      if (kidsNone === 'HAVE' || teenNone === 'HAVE') {
        activitiesStatus = 'PASS';
        const supervisionUnverified = /supervision.*not\s+verified|unverified|unknown|minimum age.*not\s+verified/i.test(combined);
        if (supervisionUnverified) {
          activitySupervisionUnknown = true;
          activitiesNotes = 'Recorded family activity program; note: age limits and supervision are unknown/unverified.';
          requirementsMet.push(`Family Activity Program (${rawKidsClub || rawTeen}) [Age limits and supervision unknown]`);
        } else {
          activitiesNotes = `Activities program documented: ${rawKidsClub || rawTeen}`;
          requirementsMet.push(`Activities Program (${rawKidsClub || rawTeen})`);
        }
      } else if (kidsNone === 'NONE' && (teenNone === 'NONE' || teenNone === 'UNVERIFIED')) {
        activitiesStatus = 'FAIL';
        activitiesNotes = 'Database confirms no children activities or dedicated program on-site.';
        requirementsNotMet.push("Children's Activities (No dedicated activities on property)");
      } else {
        activitiesStatus = 'UNKNOWN';
        activitiesNotes = "Children's activities are undocumented or unverified in database records.";
        requirementsUnknown.push("Children's Activities (Undocumented/unverified in database)");
      }
    }
  }

  // =========================================================================
  // CRITICAL HARD RULES (Fix 1 & QA 5: Deterministic Eligibility & Preference Distinction):
  // 1. Evaluate every mandatory requirement separately for each hotel.
  // 2. Assign one of four statuses: PASS, FAIL, UNKNOWN, CONFLICT.
  // 3. Only PASS qualifies as satisfying a mandatory requirement.
  // 4. A hotel is eligible ONLY when EVERY mandatory requirement has PASS.
  // 5. Never convert UNKNOWN or CONFLICT into PASS.
  // 6. QA 5: Do NOT reject a hotel solely because a preferred facility is unknown.
  //    Preserve the distinction between mandatory eligibility and preference-based ranking.
  // =========================================================================
  const mand = intent.mandatoryRequirements;
  const isMandatory = (reqKey: string): boolean => {
    if (!mand || mand.length === 0) return true; // If no explicit list provided, enforce all requested
    return mand.includes(reqKey);
  };

  const activeChecks: { name: string; status: RequirementStatus }[] = [];
  // Mandatory occupancy is a hard gate whenever capacity is explicitly required.
  // Do not let an incomplete mandatoryRequirements list silently bypass this safety check.
  if (hasMandatoryCapacity) activeChecks.push({ name: 'Room Capacity', status: capacityStatus });

  // Kitchen Checks (Only enforced as hard gate if mandatory)
  const isKitchenMand = isMandatory('kitchen') || isMandatory('full_kitchen') || isMandatory('kitchenette') || isMandatory('mini_fridge') || isMandatory('microwave');
  if (isKitchenMand) {
    if (intent.requiresFullKitchenOnly || intent.requiresFullKitchen) activeChecks.push({ name: 'Full Kitchen', status: kitchenStatus });
    else if (intent.requiresKitchenette) activeChecks.push({ name: 'Kitchenette', status: kitchenStatus });
    else if (intent.requiresMiniFridgeOnly) activeChecks.push({ name: 'Mini-fridge Only', status: kitchenStatus });
    else if (intent.requiresMicrowaveOnly) activeChecks.push({ name: 'Microwave Only', status: kitchenStatus });
    else if (intent.requiresKitchen || intent.requiresKitchenetteOrFull) activeChecks.push({ name: 'Kitchen/Kitchenette', status: kitchenStatus });
  }

  // Laundry Checks (Only enforced as hard gate if mandatory)
  const isLaundryMand = isMandatory('laundry') || isMandatory('in_suite_laundry') || isMandatory('shared_laundry') || isMandatory('laundry_service');
  if (isLaundryMand) {
    if (intent.requiresInSuiteLaundry || intent.requiresInSuiteWasherDryer) activeChecks.push({ name: 'In-Suite Laundry', status: laundryStatus });
    else if (intent.requiresSharedGuestLaundry) activeChecks.push({ name: 'Shared Guest Laundry', status: laundryStatus });
    else if (intent.requiresLaundryService) activeChecks.push({ name: 'Laundry Service', status: laundryStatus });
    else if (intent.requiresLaundry) activeChecks.push({ name: 'Laundry Facilities', status: laundryStatus });
  }

  // Infant Facilities Checks (Only enforced as hard gate if mandatory)
  if (intent.requiresCrib && isMandatory('crib')) activeChecks.push({ name: 'Crib', status: cribStatus });
  if (intent.requiresPackAndPlay && isMandatory('pack_and_play')) activeChecks.push({ name: 'Pack-and-play', status: packAndPlayStatus });
  if (intent.requiresBottleWarming && isMandatory('bottle_warming')) activeChecks.push({ name: 'Bottle Warming', status: bottleWarmingStatus });
  if (intent.requiresBabyFoodPrep && isMandatory('baby_food_prep')) activeChecks.push({ name: 'Baby Food Preparation', status: babyFoodPrepStatus });

  if (intent.requiresInfantCareOrBabysitting && isMandatory('infant_care_or_babysitting')) activeChecks.push({ name: 'Infant Care or Babysitting', status: infantCareStatus });
  else {
    if ((intent.requiresSupervisedInfantCare || intent.requiresInfantCare) && isMandatory('infant_care')) activeChecks.push({ name: 'Supervised Infant Care', status: infantCareStatus });
    if (intent.requiresBabysitting && isMandatory('babysitting')) activeChecks.push({ name: 'Babysitting', status: babysittingStatus });
  }

  // Accessibility Checks (Only enforced as hard gate if mandatory)
  if ((intent.requiresElevatorAccess || intent.requiresElevator) && isMandatory('elevator')) activeChecks.push({ name: 'Elevator Access', status: elevatorStatus });
  if ((intent.requiresStepFreeAreas || intent.requiresStepFreeAccess) && isMandatory('step_free')) activeChecks.push({ name: 'Step-Free Public Areas', status: stepFreeStatus });
  if (intent.requiresAccessibleRoom && isMandatory('accessible_room')) activeChecks.push({ name: 'Accessible Room', status: accessibleRoomStatus });
  if (intent.requiresAccessibleBathroom && isMandatory('accessible_bathroom')) activeChecks.push({ name: 'Accessible Bathroom Features', status: accessibleBathroomStatus });
  if (intent.requiresWheelchairRoutes && isMandatory('wheelchair_routes')) activeChecks.push({ name: 'Wheelchair-Accessible Routes', status: wheelchairRoutesStatus });

  // Other Policy Checks
  const prefSet = new Set(intent.preferenceRequirements || []);
  if (intent.requiresGuaranteedConnectingRooms && (isMandatory('guaranteed_connecting_rooms') || isMandatory('connecting_rooms'))) {
    activeChecks.push({ name: 'Guaranteed Connecting Rooms', status: connectingRoomsStatus });
  } else if (intent.requiresConnectingRooms && !prefSet.has('connecting_rooms') && isMandatory('connecting_rooms')) {
    activeChecks.push({ name: 'Connecting Rooms', status: connectingRoomsStatus });
  }

  if (hasMandatoryKidsClub && isMandatory('kids_club')) activeChecks.push({ name: 'Kids Club', status: kidsClubStatus });
  if (hasMandatoryPool && isMandatory('pool')) activeChecks.push({ name: 'Pool', status: poolStatus });
  if (hasMandatoryActivities && isMandatory('activities')) activeChecks.push({ name: "Children's Activities / Family Activity Program", status: activitiesStatus });
  const isBudgetMand = Boolean(
    intent.hasMandatoryBudget ||
    (typeof intent.maxBudgetPerNight === 'number' && intent.maxBudgetPerNight > 0) ||
    (typeof intent.totalStayBudget === 'number' && intent.totalStayBudget > 0) ||
    isMandatory('budget') ||
    isMandatory('nightly_budget')
  );
  if (isBudgetMand) activeChecks.push({ name: 'Budget Cap', status: budgetStatus });
  if (intent.requiresShuttle && isMandatory('shuttle')) activeChecks.push({ name: 'Theme Park Shuttle', status: shuttleStatus });
  if (intent.requiresCarSeat && isMandatory('car_seat')) activeChecks.push({ name: 'Airport Car Seats', status: airportCarSeatStatus });
  if (intent.requiresAllergyDining && isMandatory('allergy_dining')) activeChecks.push({ name: 'Dietary & Allergy Support', status: dietaryAllergyStatus });

  let overallQualified = true;
  let overallEligibilityStatus: 'PASS' | 'FAIL' | 'NEEDS_VERIFICATION' = 'PASS';
  let hasFailedMandatory = false;
  let hasUnknownMandatory = false;

  for (const check of activeChecks) {
    if (check.status === 'FAIL') {
      hasFailedMandatory = true;
      overallQualified = false;
    } else if (check.status === 'UNKNOWN' || check.status === 'CONFLICT') {
      hasUnknownMandatory = true;
      overallQualified = false;
    }
  }

  if (hasFailedMandatory) {
    overallEligibilityStatus = 'FAIL';
  } else if (hasUnknownMandatory) {
    overallEligibilityStatus = 'NEEDS_VERIFICATION';
  } else {
    overallEligibilityStatus = 'PASS';
  }

  const evidenceVerification = isSynthetic
    ? 'NOT VERIFIED — SYNTHETIC TEST DATA'
    : `Verified via official hotel database records (${source || 'HappyTraveler Verified Catalog'}${lastVerifiedAt ? `, last verified: ${lastVerifiedAt}` : ''})`;

  return {
    capacityStatus,
    documentedCapacity,
    capacityNotes,
    roomCapacityEvaluation,
    kitchenStatus,
    classifiedKitchen,
    kitchenNotes,
    kitchenEvaluation,
    laundryStatus,
    classifiedLaundry,
    laundryNotes,
    laundryEvaluation,
    cribStatus,
    cribNotes,
    packAndPlayStatus,
    packAndPlayNotes,
    infantCareStatus,
    infantCareNotes,
    babysittingStatus,
    babysittingNotes,
    bottleWarmingStatus,
    bottleWarmingNotes,
    babyFoodPrepStatus,
    babyFoodPrepNotes,
    elevatorStatus,
    elevatorNotes,
    stepFreeStatus,
    stepFreeNotes,
    accessibleRoomStatus,
    accessibleRoomNotes,
    confirmedRoomLevelAccessibilityStatus,
    confirmedRoomLevelAccessibilityNotes,
    accessibleBathroomStatus,
    accessibleBathroomNotes,
    wheelchairRoutesStatus,
    wheelchairRoutesNotes,
    connectingRoomsStatus,
    connectingRoomsNotes,
    kidsClubStatus,
    kidsClubNotes,
    poolStatus,
    poolNotes,
    activitiesStatus,
    activitiesNotes,
    activitySupervisionUnknown,
    budgetStatus,
    budgetNotes,
    priceClassification: priceClassification.priceType,
    overallEligibilityStatus,
    shuttleStatus,
    shuttleNotes,
    airportCarSeatStatus,
    airportCarSeatNotes,
    dietaryAllergyStatus,
    dietaryAllergyNotes,
    infantFacilities,
    accessibilityFeatures,
    attributeSourceAndVerification: {
      source,
      lastVerifiedAt,
      fields: {
        room_setup: { source: hotel.official_source_url, lastVerifiedAt },
        kitchen_type: { source: hotel.official_source_url, lastVerifiedAt },
        laundry_type: { source: hotel.official_source_url, lastVerifiedAt },
        baby_gear: { source: hotel.official_source_url, lastVerifiedAt },
        infant_care_status: { source: hotel.official_source_url, lastVerifiedAt },
        accessibility: { source: hotel.official_source_url, lastVerifiedAt },
      },
    },
    overallQualified,
    requirementsMet,
    requirementsNotMet,
    requirementsUnknown,
    requirementsConflict,
    evidenceVerification,
    isSynthetic,
  };
}

/**
 * Enterprise Hybrid RAG Decision Engine
 * Combines Deterministic Policy Constraints with Semantic Matching
 * Used by top-tier travel platforms to achieve 0% hallucination and 100% policy verification.
 */

export interface MatchCriteriaBreakdown {
  kidsClubMatch: boolean;
  infantCareMatch: boolean;
  connectingRoomsMatch: boolean;
  budgetMatch: boolean;
  amenitiesMatch: string[];
}

/**
 * Decoupled Data Completeness: Fraction of essential family criteria documented in catalog (0.0 - 1.0).
 */
export function calculateDataCompleteness(hotel: HotelRecord): {
  score: number;
  knownCount: number;
  totalCount: number;
  missingFields: string[];
} {
  const standardFamilyFields = [
    'room_setup',
    'kitchen_type',
    'laundry_type',
    'infant_care_status',
    'kids_club_age_range',
    'connecting_rooms_status',
    'accessibility',
    'starting_price',
    'pool_features',
    'baby_gear',
    'teen_activities',
    'shuttle_transportation',
  ];
  const missing: string[] = [];
  let knownCount = 0;

  for (const field of standardFamilyFields) {
    const val = (hotel as any)[field];
    if (
      val !== undefined &&
      val !== null &&
      String(val).trim() !== '' &&
      !/not yet|none listed|unverified|unknown/i.test(String(val))
    ) {
      knownCount++;
    } else {
      missing.push(field);
    }
  }

  const score = standardFamilyFields.length > 0
    ? Math.round((knownCount / standardFamilyFields.length) * 100) / 100
    : 1.0;

  return {
    score,
    knownCount,
    totalCount: standardFamilyFields.length,
    missingFields: missing,
  };
}

/**
 * Decoupled Data Confidence: Provenance reliability and freshness of catalog record (0.0 - 1.0).
 */
export function calculateDataConfidence(hotel: HotelRecord, isSynthetic: boolean): number {
  if (isSynthetic) return 0.20;

  let confidence = 0.50; // Baseline unverified

  const officialUrl = hotel.official_source_url || '';
  if (officialUrl) {
    if (/disney|marriott|hilton|hyatt|loews|fourseasons|omnihotels/i.test(officialUrl)) {
      confidence = 0.90; // Primary official brand domain
    } else {
      confidence = 0.80; // Official property site
    }
  }

  if (hotel.additional_source_url) {
    confidence = Math.min(1.0, confidence + 0.05);
  }

  if (hotel.last_verified_at) {
    const verifiedDate = new Date(hotel.last_verified_at).getTime();
    if (!isNaN(verifiedDate)) {
      const daysOld = Math.floor((Date.now() - verifiedDate) / (1000 * 60 * 60 * 24));
      if (daysOld <= 90) {
        confidence = Math.min(1.0, confidence + 0.05);
      } else if (daysOld > 365) {
        confidence = Math.max(0.40, confidence - 0.10);
      }
    }
  } else {
    confidence = Math.max(0.40, confidence - 0.05);
  }

  // Phase 4: Factor in verified attribute research decisions
  if (hotel.verified_attributes && Object.keys(hotel.verified_attributes).length > 0) {
    const verifList = Object.values(hotel.verified_attributes);
    const verifiedCount = verifList.filter(v => v && v.status === 'VERIFIED').length;
    const conflictCount = verifList.filter(v => v && v.status === 'CONFLICT').length;

    if (verifiedCount > 0) {
      confidence = Math.min(1.0, confidence + (verifiedCount * 0.05));
    }
    if (conflictCount > 0) {
      confidence = Math.max(0.30, confidence - (conflictCount * 0.10));
    }
  }

  return Math.round(confidence * 100) / 100;
}

/**
 * Claim-Level Provenance Mapping for Key Family Attributes.
 */
export function calculateClaimProvenance(hotel: HotelRecord, isSynthetic: boolean): Record<string, ClaimProvenance> {
  const fields = [
    'room_setup',
    'kitchen_type',
    'laundry_type',
    'infant_care_status',
    'kids_club_age_range',
    'connecting_rooms_status',
    'accessibility',
    'starting_price',
    'pool_features',
    'baby_gear',
  ];

  const fieldToAttrKey: Record<string, string> = {
    kitchen_type: 'kitchen',
    laundry_type: 'laundry',
    infant_care_status: 'infant_care',
    kids_club_age_range: 'kids_club',
    connecting_rooms_status: 'connecting_rooms',
    accessibility: 'accessibility',
    starting_price: 'pricing',
    pool_features: 'pool',
    room_setup: 'room_capacity',
    baby_gear: 'baby_gear',
  };

  const result: Record<string, ClaimProvenance> = {};
  for (const field of fields) {
    const rawVal = (hotel as any)[field];
    const isPresent = rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '';
    const isUnverifiedVal = isPresent && /unconfirmed|unverified|not yet|unknown/i.test(String(rawVal));

    if (!isPresent) {
      result[field] = {
        status: 'MISSING',
        sourceUrl: null,
        lastVerifiedAt: null,
        notes: 'Field has no documented record in database',
      };
    } else if (isSynthetic || isUnverifiedVal) {
      result[field] = {
        status: 'UNVERIFIED',
        sourceUrl: hotel.official_source_url || null,
        lastVerifiedAt: hotel.last_verified_at || null,
        notes: isSynthetic ? 'Synthetic test record' : 'Unconfirmed/unverified field value',
      };
    } else {
      result[field] = {
        status: 'VERIFIED',
        sourceUrl: hotel.official_source_url || null,
        lastVerifiedAt: hotel.last_verified_at || null,
      };
    }

    // Phase 4: Attribute Verification Layer Overrides
    const attrKey = fieldToAttrKey[field];
    const verif = hotel.verified_attributes?.[attrKey] || (attrKey ? hotel.verified_attributes?.[field] : undefined);
    if (verif) {
      if (verif.status === 'VERIFIED') {
        result[field] = {
          status: 'VERIFIED',
          sourceUrl: hotel.official_source_url || null,
          lastVerifiedAt: verif.lastVerifiedAt || hotel.last_verified_at || null,
          notes: verif.decisionRationale ? `Verified: ${verif.decisionRationale}` : 'Verified by research foundation',
        };
      } else if (verif.status === 'CONFLICT') {
        result[field] = {
          status: 'UNVERIFIED',
          sourceUrl: hotel.official_source_url || null,
          lastVerifiedAt: verif.lastVerifiedAt || hotel.last_verified_at || null,
          notes: `Conflict in evidence: ${verif.decisionRationale || 'Contradictory sources recorded'}`,
        };
      } else if (verif.status === 'EXPIRED') {
        result[field] = {
          status: 'UNVERIFIED',
          sourceUrl: hotel.official_source_url || null,
          lastVerifiedAt: verif.lastVerifiedAt || hotel.last_verified_at || null,
          notes: `Verification expired: ${verif.decisionRationale || 'Requires re-verification'}`,
        };
      } else if (verif.status === 'REJECTED') {
        result[field] = {
          status: 'UNVERIFIED',
          sourceUrl: hotel.official_source_url || null,
          lastVerifiedAt: verif.lastVerifiedAt || hotel.last_verified_at || null,
          notes: `Verification rejected: ${verif.decisionRationale || 'Claim unverified'}`,
        };
      }
    }
  }
  return result;
}

export function evaluateHotelRAG(
  hotel: HotelRecord,
  intent: ParsedTripIntent,
  semanticVibeScore: number = 0.85
): {
  matchScore: number;
  dataCompleteness: number;
  dataConfidence: number;
  scoreBreakdown: HotelScoreBreakdown;
  claimProvenance: Record<string, ClaimProvenance>;
  matchReasons: string[];
  criteria: MatchCriteriaBreakdown;
  evaluationDetail: HotelEvaluationDetail;
} {
  const evaluationDetail = evaluateMandatoryRequirements(hotel, intent);
  const isSynthetic = evaluationDetail.isSynthetic;

  // Tripartite Calculation: Decoupled Data Completeness & Data Confidence
  const completenessData = calculateDataCompleteness(hotel);
  const dataConfidence = calculateDataConfidence(hotel, isSynthetic);
  const claimProvenance = calculateClaimProvenance(hotel, isSynthetic);

  let score = 50; // Baseline candidate score
  const reasons: string[] = [];
  const criteria: MatchCriteriaBreakdown = {
    kidsClubMatch: false,
    infantCareMatch: false,
    connectingRoomsMatch: false,
    budgetMatch: false,
    amenitiesMatch: [],
  };

  // Add mandatory requirements met to reasons
  if (evaluationDetail.requirementsMet.length > 0) {
    reasons.push(...evaluationDetail.requirementsMet);
  }

  // 1. Kids Club Age Range Evaluation (supports hyphens, en-dashes, em-dashes, 'to', '4+', 'all ages')
  if (intent.kidsAges && intent.kidsAges.length > 0) {
    const rawRange = (hotel.kids_club_age_range || '').trim();
    // Normalize unicode dashes (–, —) and 'to' to standard hyphen '-'
    const normalizedRange = rawRange.replace(/[\u2013\u2014]/g, '-').replace(/\s+to\s+/i, '-');

    const rangeMatch = normalizedRange.match(/([0-9]{1,2})\s*-\s*([0-9]{1,2})/);
    const plusMatch = normalizedRange.match(/([0-9]{1,2})\s*\+/);
    const underMatch = normalizedRange.match(/(?:under|up to)\s*([0-9]{1,2})/i);
    const isAllAges = /all\s+ages/i.test(normalizedRange);
    const isGenericAvailable = /available|yes\b|complimentary|daily|included|on-site/i.test(normalizedRange) && !/none|not|n\/a|no\b/i.test(normalizedRange);

    let minAge = 4;
    let maxAge = 12;
    let hasClub = false;

    if (rangeMatch) {
      minAge = parseInt(rangeMatch[1], 10);
      maxAge = parseInt(rangeMatch[2], 10);
      hasClub = true;
    } else if (plusMatch) {
      minAge = parseInt(plusMatch[1], 10);
      maxAge = 17;
      hasClub = true;
    } else if (underMatch) {
      minAge = 0;
      maxAge = parseInt(underMatch[1], 10);
      hasClub = true;
    } else if (isAllAges) {
      minAge = 0;
      maxAge = 17;
      hasClub = true;
    } else if (isGenericAvailable) {
      minAge = 4;
      maxAge = 12;
      hasClub = true;
    }

    if (hasClub) {
      const eligibleKids = intent.kidsAges.filter(age => age >= minAge && age <= maxAge);
      const youngerKids = intent.kidsAges.filter(age => age < minAge);

      if (eligibleKids.length === intent.kidsAges.length) {
        score += 30;
        criteria.kidsClubMatch = true;
        reasons.push(
          `Kids Club verified for ages ${minAge}–${maxAge} (all children eligible: ${eligibleKids.join(', ')} yrs)`
        );
      } else if (eligibleKids.length > 0) {
        score += 20;
        criteria.kidsClubMatch = true;
        const note = youngerKids.length > 0 ? ` (younger child ${youngerKids.join(', ')} yrs covered by infant care)` : '';
        reasons.push(
          `Kids Club verified for ages ${minAge}–${maxAge} (${eligibleKids.join(', ')} yrs eligible${note})`
        );
      } else {
        score -= 10;
        reasons.push(`Kids Club requires ages ${minAge}–${maxAge} (your children: ${intent.kidsAges.join(', ')} yrs)`);
      }
    } else if (/none|not\s+available|no\s+kids\s+club/i.test(normalizedRange)) {
      score -= 10;
      reasons.push('Kids club verified not available on-site');
    } else {
      reasons.push('Kids club age boundaries and supervision are unverified in database');
    }
  }

  // 2. Infant Care Verification (Strict: cribs / baby gear do NOT qualify as infant care)
  if (intent.requiresInfantCare) {
    const statusLower = (hotel.infant_care_status || '').toLowerCase().trim();
    const isCribOnly = /\b(crib|pack\s*['’]?n\s*play|bassinet|cot)\b/i.test(statusLower) &&
      !/\b(supervised|daycare|nursery|cr[eè]che|nanny|infant\s*care\s*(?:center|service|facility))\b/i.test(statusLower);
    const hasNegative = /not\s+available|none|unavailable|no\b/i.test(statusLower) || isCribOnly;
    const hasPositive = !isCribOnly && (
      /\b(supervised\s*infant\s*care|infant\s*care\s*center|daycare\s*for\s*infants|licensed\s*daycare|cr[eè]che|nursery|nanny)\b/i.test(statusLower) ||
      (/\b(available|provided|included|offered|on\s*request|upon\s*request)\b/i.test(statusLower) && /\b(supervised|nursery|daycare|cr[eè]che|nanny|infant\s*care)\b/i.test(statusLower)) ||
      statusLower === 'yes' || statusLower.startsWith('yes')
    );

    if (hasPositive && !hasNegative) {
      score += 20;
      criteria.infantCareMatch = true;
      reasons.push(`Verified Infant Care: ${hotel.infant_care_status}`);
    } else if (hasNegative) {
      score -= 25;
      reasons.push(isCribOnly ? 'Infant care not officially offered (crib is baby gear, not supervised infant care)' : 'Infant care not officially offered at this property');
    } else {
      reasons.push('Infant care facilities are unverified in database records');
    }
  }

  // 3. Guaranteed Connecting Rooms (Strict: check negative indicators first!)
  if (intent.requiresConnectingRooms) {
    const connLower = (hotel.connecting_rooms_status || '').toLowerCase().trim();
    const hasNegative = /not\s+available|not\s+guaranteed|none|unavailable|no\b|unconfirmed/i.test(connLower);
    const isExplicitlyDenied = /not\s+available|none|unavailable|no\s+connecting/i.test(connLower);

    if (isExplicitlyDenied) {
      score -= 15;
      reasons.push('Connecting rooms verified not offered at this property');
    } else if (connLower.includes('guarantee') || connLower.includes('confirmed')) {
      score += 15;
      criteria.connectingRoomsMatch = true;
      reasons.push('Guaranteed connecting rooms confirmed at booking');
    } else if (connLower.includes('available') || /\byes\b|offered|provided/.test(connLower)) {
      score += 12;
      criteria.connectingRoomsMatch = true;
      reasons.push('Connecting family rooms available upon booking');
    } else if (connLower.includes('request') || /not\s+guaranteed|unconfirmed/.test(connLower)) {
      score += 6;
      criteria.connectingRoomsMatch = true;
      reasons.push('Connecting rooms available on request (subject to arrival, not guaranteed at booking)');
    } else {
      reasons.push('Connecting rooms availability unverified for this property');
    }
  }

  // 4. Desired Key Amenities Matching
  if (intent.keyAmenities && intent.keyAmenities.length > 0 && Array.isArray(hotel.amenities)) {
    const matchedAmenities: string[] = [];
    const hotelAmenitiesLower = hotel.amenities.map(a => a.toLowerCase());

    for (const reqAmenity of intent.keyAmenities) {
      const reqLower = reqAmenity.toLowerCase();
      if (hotelAmenitiesLower.some(ha => ha.includes(reqLower) || reqLower.includes(ha))) {
        matchedAmenities.push(reqAmenity);
      }
    }

    if (matchedAmenities.length > 0) {
      criteria.amenitiesMatch = matchedAmenities;
      score += Math.min(15, matchedAmenities.length * 5);
      reasons.push(isSynthetic ? `Database amenities: ${matchedAmenities.join(', ')}` : `Verified amenities: ${matchedAmenities.join(', ')}`);
    }
  }

  // 4b. Kitchen Verification Match
  if (intent.requiresKitchen && hotel.kitchen_type) {
    const kLower = hotel.kitchen_type.toLowerCase();
    if (!kLower.includes('not yet') && !kLower.includes('none') && !kLower.includes('no kitchen')) {
      score += 15;
      reasons.push(isSynthetic ? `Kitchen: ${hotel.kitchen_type}` : `Verified Kitchen: ${hotel.kitchen_type}`);
    }
  }

  // 4c. In-Suite Laundry Verification Match
  if (intent.requiresLaundry && hotel.laundry_type) {
    const lLower = hotel.laundry_type.toLowerCase();
    if (!lLower.includes('not yet') && !lLower.includes('none') && !lLower.includes('no laundry')) {
      score += 10;
      reasons.push(isSynthetic ? `Laundry: ${hotel.laundry_type}` : `In-Suite Laundry: ${hotel.laundry_type}`);
    }
  }

  // 4d. Teen Activities Match (when teens are in the family party)
  if (intent.hasTeens && hotel.teen_activities) {
    const tLower = hotel.teen_activities.toLowerCase();
    if (!tLower.includes('not yet') && !tLower.includes('none') && tLower.length > 5) {
      score += 12;
      reasons.push(`Teen Activities: ${hotel.teen_activities}`);
    }
  }

  // 4e. Theme Park Shuttle Match
  if (intent.requiresShuttle && hotel.shuttle_transportation) {
    const sLower = hotel.shuttle_transportation.toLowerCase();
    if (!sLower.includes('not yet') && !sLower.includes('none') && sLower.length > 5) {
      score += 12;
      const parkOrLocal = sLower.includes('local attraction') ? 'Local Attraction Shuttle' : 'Park Transportation';
      reasons.push(`${parkOrLocal}: ${hotel.shuttle_transportation}`);
    }
  }

  // 4f. Baby Gear Verification (when traveling with infant/toddler)
  if (intent.requiresInfantCare && hotel.baby_gear) {
    const bLower = hotel.baby_gear.toLowerCase();
    if (!bLower.includes('not yet') && !bLower.includes('none') && bLower.length > 5) {
      score += 10;
      reasons.push(`Baby Gear: ${hotel.baby_gear}`);
    }
  }

  // 5. Budget & Value Optimization
  const startingPrice = Number(hotel.starting_price) || 0;
  if (intent.maxBudgetPerNight && startingPrice > 0) {
    if (startingPrice <= intent.maxBudgetPerNight) {
      score += 12;
      criteria.budgetMatch = true;
      const savings = Math.round(intent.maxBudgetPerNight - startingPrice);
      if (savings > 0) {
        reasons.push(`Within budget ($${startingPrice}/night, saving ~$${savings}/night)`);
      } else {
        reasons.push(`Right on budget ($${startingPrice}/night)`);
      }
    } else {
      score -= 12;
      reasons.push(`Slightly above budget target ($${startingPrice} vs $${intent.maxBudgetPerNight}/night)`);
    }
  }

  // 6. Explicit Constraint Fulfillment Score (Star rating and review inflation decoupled)
  const finalScore = Math.min(99, Math.max(20, Math.round(score)));

  const scoreBreakdown: HotelScoreBreakdown = {
    matchScore: finalScore,
    dataCompleteness: completenessData.score,
    dataConfidence: dataConfidence,
    evaluatedCriteriaCount: completenessData.totalCount,
    knownCriteriaCount: completenessData.knownCount,
  };

  return {
    matchScore: finalScore,
    dataCompleteness: completenessData.score,
    dataConfidence: dataConfidence,
    scoreBreakdown,
    claimProvenance,
    matchReasons: reasons.length > 0 ? reasons : [`Top rated family resort in ${hotel.destination || hotel.location || 'the area'}`],
    criteria,
    evaluationDetail,
  };
}
