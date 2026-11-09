/**
 * lib/matching/deterministic-eligibility.ts
 *
 * HappyTraveler Phase 7: Deterministic Eligibility Engine (§9, §10, §11, §13)
 *
 * Core Mandates:
 * 1. Deterministic constraint evaluation with zero hallucination.
 * 2. 5-Way Requirement Status: PASS | FAIL | UNKNOWN | CONFLICT | NOT_APPLICABLE.
 * 3. 4-Way Eligibility Classification:
 *    - ELIGIBLE: All applicable mandatory requirements evaluated to PASS.
 *    - INELIGIBLE: At least one mandatory requirement definitively evaluated to FAIL.
 *    - NEEDS_VERIFICATION: No mandatory requirement failed, but >= 1 is UNKNOWN or CONFLICT.
 *    - INSUFFICIENT_INPUT: Requirements missing required parameters to evaluate.
 * 4. Invariants & False Equivalence Guards:
 *    - UNKNOWN or CONFLICT NEVER becomes PASS!
 *    - Capacity is NEVER inferred from bedroom count or room category.
 *    - Full Kitchen != Kitchenette != Mini-fridge / Microwave.
 *    - In-suite Washer/Dryer != Shared Laundry != Laundry Service.
 *    - Roll-in Accessible Bathroom != Elevator access.
 *    - Guaranteed Connecting Rooms != Request-only.
 *    - Starting Price $0 / Missing != Free (classified as PRICE_UNKNOWN).
 */

import { HotelRecord } from '../engine/types';
import {
  classifyKitchen,
  classifyLaundry,
  parseCapacity,
  parseRoomCapacities,
  classifyInfantFacilities,
  classifyAccessibilityFeatures,
  detectFieldConflict,
  isRequestOnly,
  isSyntheticHotel,
} from '../engine/rag-engine';
import {
  MatchingInputRequirements,
  RequirementStatus,
  EligibilityClassification,
  SingleRequirementEvaluation,
  HotelEligibilityEvaluation,
  BudgetClassification,
} from './types';
import { ResolvedHotelEvidence } from './evidence-resolver';

/**
 * Evaluates budget compliance with explicit semantic classifications (§13).
 */
export function evaluateBudgetClassification(
  hotel: HotelRecord,
  maxBudget?: number | null
): BudgetClassification {
  if (maxBudget === null || maxBudget === undefined || maxBudget <= 0) {
    return 'NOT_COMPARABLE';
  }

  const price = typeof hotel.starting_price === 'number'
    ? hotel.starting_price
    : parseFloat(String(hotel.starting_price || '0'));

  if (!price || isNaN(price) || price <= 0) {
    return 'PRICE_UNKNOWN';
  }

  return price <= maxBudget ? 'WITHIN_BUDGET' : 'ABOVE_BUDGET';
}

/**
 * Deterministically evaluates a single hotel candidate against active matching requirements.
 */
export function evaluateHotelEligibility(
  hotel: HotelRecord,
  requirements: MatchingInputRequirements,
  evidence?: ResolvedHotelEvidence
): HotelEligibilityEvaluation {
  const timestamp = new Date().toISOString();
  const evaluations: Record<string, SingleRequirementEvaluation> = {};

  const mandatoryPassed: string[] = [];
  const mandatoryFailed: string[] = [];
  const mandatoryUnknown: string[] = [];
  const mandatoryConflict: string[] = [];

  const preferencesPassed: string[] = [];
  const preferencesFailed: string[] = [];
  const preferencesUnknown: string[] = [];

  const isSynthetic = isSyntheticHotel(hotel);
  const sourceUrl = hotel.official_source_url || hotel.additional_source_url;

  // Helper to record an individual evaluation
  function recordEvaluation(
    attributeKey: string,
    reqId: string,
    isMandatory: boolean,
    status: RequirementStatus,
    actualValue: any,
    expectedValue: any,
    rule: string,
    reason: string
  ) {
    const single: SingleRequirementEvaluation = {
      requirementId: reqId,
      hotelId: hotel.id,
      attributeKey,
      priority: isMandatory ? 'MANDATORY' : 'PREFERRED',
      status,
      actualHotelValue: actualValue,
      expectedValue,
      evaluationRule: rule,
      reason,
      evidenceReferences: sourceUrl ? [sourceUrl] : [],
      verificationStatus: evidence?.attributes[attributeKey]?.verificationStatus || (isSynthetic ? 'SAMPLE_DATA' : 'VERIFIED'),
      evaluationTimestamp: timestamp,
    };

    evaluations[attributeKey] = single;

    if (isMandatory) {
      if (status === 'PASS') mandatoryPassed.push(attributeKey);
      else if (status === 'FAIL') mandatoryFailed.push(attributeKey);
      else if (status === 'UNKNOWN') mandatoryUnknown.push(attributeKey);
      else if (status === 'CONFLICT') mandatoryConflict.push(attributeKey);
    } else {
      if (status === 'PASS') preferencesPassed.push(attributeKey);
      else if (status === 'FAIL') preferencesFailed.push(attributeKey);
      else if (status === 'UNKNOWN') preferencesUnknown.push(attributeKey);
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 1. FAMILY OCCUPANCY & CAPACITY EVALUATION (§10)
  // Invariant: Do NOT infer capacity from bedroom count or room category.
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.occupancy.isMandatoryCapacity && requirements.occupancy.minCapacity > 0) {
    const reqCapacity = requirements.occupancy.minCapacity;
    const roomCaps = parseRoomCapacities(hotel.room_setup);
    const documentedCapacity = roomCaps.maxOccupancy ?? parseCapacity(hotel.room_setup);
    const hasCapacityConflict = detectFieldConflict(
      hotel.room_setup,
      [hotel.best_for],
      hotel.must_confirm_checklist || []
    );

    if (hasCapacityConflict) {
      recordEvaluation(
        'occupancy_capacity',
        'REQ-OCCUPANCY-01',
        true,
        'CONFLICT',
        hotel.room_setup,
        `Accommodate party of ${reqCapacity}`,
        'Strict documented room-level capacity with conflict detection',
        `Catalog records disagree regarding maximum occupancy for ${hotel.name}.`
      );
    } else if (documentedCapacity === null) {
      recordEvaluation(
        'occupancy_capacity',
        'REQ-OCCUPANCY-01',
        true,
        'UNKNOWN',
        hotel.room_setup || 'Unspecified',
        `Accommodate party of ${reqCapacity}`,
        'No inference from bedroom count or category allowed',
        `Documented room capacity is not specified for ${hotel.name}. Capacity is not inferred from bedroom count.`
      );
    } else if (documentedCapacity < reqCapacity) {
      recordEvaluation(
        'occupancy_capacity',
        'REQ-OCCUPANCY-01',
        true,
        'FAIL',
        documentedCapacity,
        reqCapacity,
        'Documented capacity >= required party size',
        `Documented capacity of ${documentedCapacity} guests cannot accommodate party of ${reqCapacity}.`
      );
    } else {
      recordEvaluation(
        'occupancy_capacity',
        'REQ-OCCUPANCY-01',
        true,
        'PASS',
        documentedCapacity,
        reqCapacity,
        'Documented capacity >= required party size',
        `Documented capacity of ${documentedCapacity} guests accommodates party of ${reqCapacity}.`
      );
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 2. KITCHEN FACILITIES EVALUATION (§11)
  // Invariant: Full Kitchen != Kitchenette != Mini-fridge / Microwave.
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.kitchen && requirements.kitchen.priority !== 'NOT_SPECIFIED') {
    const reqType = requirements.kitchen.type;
    const isMandatory = requirements.kitchen.priority === 'MANDATORY';
    const classified = classifyKitchen(hotel.kitchen_type);
    const hasKitchenConflict = detectFieldConflict(hotel.kitchen_type, [], hotel.must_confirm_checklist || []);

    if (hasKitchenConflict) {
      recordEvaluation(
        'kitchen_type',
        'REQ-KITCHEN-01',
        isMandatory,
        'CONFLICT',
        hotel.kitchen_type,
        reqType,
        'Exact kitchen facility classification',
        `Catalog records contain conflicting statements regarding kitchen facilities at ${hotel.name}.`
      );
    } else if (classified === 'Unknown') {
      recordEvaluation(
        'kitchen_type',
        'REQ-KITCHEN-01',
        isMandatory,
        'UNKNOWN',
        'Unknown',
        reqType,
        'Explicit kitchen presence without assumption',
        `Kitchen facilities are not verified in catalog for ${hotel.name}.`
      );
    } else if (reqType === 'FULL_KITCHEN') {
      if (classified === 'Full Kitchen') {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'PASS',
          hotel.kitchen_type || 'Full Kitchen',
          'FULL_KITCHEN',
          'Verified full kitchen presence',
          `Full kitchen explicitly verified: ${hotel.kitchen_type || 'Full Kitchen'}.`
        );
      } else {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'FAIL',
          classified,
          'FULL_KITCHEN',
          'Verified full kitchen presence',
          `Hotel offers ${classified}, which does not satisfy the requirement for a Full Kitchen.`
        );
      }
    } else if (reqType === 'KITCHENETTE') {
      if (classified === 'Full Kitchen' || classified === 'Kitchenette') {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'PASS',
          classified,
          'KITCHENETTE',
          'Kitchenette or full kitchen presence',
          `Cooking facilities verified: ${classified}.`
        );
      } else {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'FAIL',
          classified,
          'KITCHENETTE',
          'Kitchenette or full kitchen presence',
          `Hotel offers ${classified}, which does not provide cooking facilities.`
        );
      }
    } else if (reqType === 'ANY_COOKING') {
      if (classified === 'Full Kitchen' || classified === 'Kitchenette') {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'PASS',
          classified,
          'ANY_COOKING',
          'Any cooking facility presence',
          `Cooking facilities verified: ${classified}.`
        );
      } else {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'FAIL',
          classified,
          'ANY_COOKING',
          'Any cooking facility presence',
          `Hotel does not provide verified cooking facilities (offers ${classified}).`
        );
      }
    } else if (reqType === 'MINI_FRIDGE_ONLY' || reqType === 'REFRIGERATOR') {
      if (classified === 'Full Kitchen' || classified === 'Kitchenette' || classified === 'Mini-fridge only' || classified === 'Mini-fridge Only') {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'PASS',
          classified,
          reqType,
          'Refrigeration facility presence',
          `Refrigeration verified: ${classified}.`
        );
      } else {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'FAIL',
          classified,
          reqType,
          'Refrigeration facility presence',
          `Refrigeration is not verified in room.`
        );
      }
    } else if (reqType === 'MICROWAVE_ONLY') {
      if (classified === 'Full Kitchen' || classified === 'Kitchenette' || classified.toLowerCase().includes('microwave')) {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'PASS',
          classified,
          reqType,
          'Microwave facility presence',
          `Microwave verified: ${classified}.`
        );
      } else {
        recordEvaluation(
          'kitchen_type',
          'REQ-KITCHEN-01',
          isMandatory,
          'FAIL',
          classified,
          reqType,
          'Microwave facility presence',
          `Microwave is not verified in room.`
        );
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 3. LAUNDRY FACILITIES EVALUATION (§11)
  // Invariant: In-suite washer/dryer != Shared laundry != Laundry service.
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.laundry && requirements.laundry.priority !== 'NOT_SPECIFIED') {
    const reqType = requirements.laundry.type;
    const isMandatory = requirements.laundry.priority === 'MANDATORY';
    const classified = classifyLaundry(hotel.laundry_type);
    const hasLaundryConflict = detectFieldConflict(hotel.laundry_type, [], hotel.must_confirm_checklist || []);

    if (hasLaundryConflict) {
      recordEvaluation(
        'laundry_type',
        'REQ-LAUNDRY-01',
        isMandatory,
        'CONFLICT',
        hotel.laundry_type,
        reqType,
        'Exact laundry facility classification',
        `Catalog records contain conflicting statements regarding laundry facilities at ${hotel.name}.`
      );
    } else if (classified === 'Unknown') {
      recordEvaluation(
        'laundry_type',
        'REQ-LAUNDRY-01',
        isMandatory,
        'UNKNOWN',
        'Unknown',
        reqType,
        'Explicit laundry facility presence',
        `Laundry facilities are not verified in catalog for ${hotel.name}.`
      );
    } else if (reqType === 'IN_SUITE_WASHER_DRYER' || reqType === 'IN_ROOM_LAUNDRY') {
      if (classified === 'In-Suite Washer and Dryer') {
        recordEvaluation(
          'laundry_type',
          'REQ-LAUNDRY-01',
          isMandatory,
          'PASS',
          hotel.laundry_type || 'In-Suite Washer and Dryer',
          reqType,
          'Verified in-suite washer and dryer',
          `In-suite washer and dryer explicitly verified: ${hotel.laundry_type}.`
        );
      } else {
        recordEvaluation(
          'laundry_type',
          'REQ-LAUNDRY-01',
          isMandatory,
          'FAIL',
          classified,
          reqType,
          'Verified in-suite washer and dryer',
          `Hotel offers ${classified}, which does not meet the requirement for an In-Suite Washer & Dryer.`
        );
      }
    } else if (reqType === 'SHARED_GUEST_LAUNDRY') {
      if (
        classified === 'In-Suite Washer and Dryer' ||
        classified === 'In-suite washer and dryer' ||
        classified === 'Shared Guest Laundry' ||
        classified === 'Shared guest laundry'
      ) {
        recordEvaluation(
          'laundry_type',
          'REQ-LAUNDRY-01',
          isMandatory,
          'PASS',
          classified,
          reqType,
          'Self-service laundry presence',
          `Self-service guest laundry verified: ${classified}.`
        );
      } else {
        recordEvaluation(
          'laundry_type',
          'REQ-LAUNDRY-01',
          isMandatory,
          'FAIL',
          classified,
          reqType,
          'Self-service laundry presence',
          `Self-service guest laundry is not available (offers ${classified}).`
        );
      }
    } else if (reqType === 'LAUNDRY_SERVICE') {
      if (classified !== 'Not available' && classified !== 'No Laundry Facilities') {
        recordEvaluation(
          'laundry_type',
          'REQ-LAUNDRY-01',
          isMandatory,
          'PASS',
          classified,
          reqType,
          'Any laundry service presence',
          `Laundry services verified: ${classified}.`
        );
      } else {
        recordEvaluation(
          'laundry_type',
          'REQ-LAUNDRY-01',
          isMandatory,
          'FAIL',
          classified,
          reqType,
          'Any laundry service presence',
          `Laundry services are not verified for ${hotel.name}.`
        );
      }
    } else if (reqType === 'ANY_LAUNDRY') {
      if (classified !== 'Not available' && classified !== 'No Laundry Facilities') {
        recordEvaluation(
          'laundry_type',
          'REQ-LAUNDRY-01',
          isMandatory,
          'PASS',
          classified,
          reqType,
          'Any laundry presence',
          `Laundry facilities verified: ${classified}.`
        );
      } else {
        recordEvaluation(
          'laundry_type',
          'REQ-LAUNDRY-01',
          isMandatory,
          'FAIL',
          classified,
          reqType,
          'Any laundry presence',
          `No laundry facilities verified at ${hotel.name}.`
        );
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 4. CONNECTING ROOMS EVALUATION (§11)
  // Invariant: Guaranteed Connecting Rooms != Request-only.
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.accommodation?.connectingRooms?.requested) {
    const isMandatory = requirements.accommodation.connectingRooms.priority === 'MANDATORY';
    const guaranteedRequired = requirements.accommodation.connectingRooms.guaranteedRequired;
    const rawConnecting = hotel.connecting_rooms_status || '';
    const isConflict = detectFieldConflict(rawConnecting, [], hotel.must_confirm_checklist || []);

    if (isConflict) {
      recordEvaluation(
        'connecting_rooms',
        'REQ-CONNECTING-01',
        isMandatory,
        'CONFLICT',
        rawConnecting,
        guaranteedRequired ? 'GUARANTEED' : 'AVAILABLE',
        'Documented connecting room policy',
        `Catalog records disagree on connecting room availability for ${hotel.name}.`
      );
    } else if (!rawConnecting) {
      recordEvaluation(
        'connecting_rooms',
        'REQ-CONNECTING-01',
        isMandatory,
        'UNKNOWN',
        'Unknown',
        guaranteedRequired ? 'GUARANTEED' : 'AVAILABLE',
        'Documented connecting room policy',
        `Connecting rooms policy is not documented in catalog for ${hotel.name}.`
      );
    } else if (guaranteedRequired) {
      if (rawConnecting.toLowerCase().includes('guaranteed')) {
        recordEvaluation(
          'connecting_rooms',
          'REQ-CONNECTING-01',
          isMandatory,
          'PASS',
          rawConnecting,
          'GUARANTEED',
          'Guaranteed at booking policy',
          `Connecting rooms are guaranteed at time of booking: ${rawConnecting}.`
        );
      } else if (isRequestOnly(rawConnecting) || rawConnecting.toLowerCase().includes('request')) {
        recordEvaluation(
          'connecting_rooms',
          'REQ-CONNECTING-01',
          isMandatory,
          'UNKNOWN',
          rawConnecting,
          'GUARANTEED',
          'Guaranteed at booking policy',
          `Connecting rooms are request-only and cannot be guaranteed prior to check-in.`
        );
      } else {
        recordEvaluation(
          'connecting_rooms',
          'REQ-CONNECTING-01',
          isMandatory,
          'FAIL',
          rawConnecting,
          'GUARANTEED',
          'Guaranteed at booking policy',
          `Connecting rooms are not guaranteed (${rawConnecting}).`
        );
      }
    } else {
      // General connecting rooms
      if (rawConnecting.toLowerCase().includes('guaranteed') || rawConnecting.toLowerCase().includes('available')) {
        recordEvaluation(
          'connecting_rooms',
          'REQ-CONNECTING-01',
          isMandatory,
          'PASS',
          rawConnecting,
          'AVAILABLE',
          'Connecting rooms availability',
          `Connecting rooms available: ${rawConnecting}.`
        );
      } else if (isRequestOnly(rawConnecting)) {
        recordEvaluation(
          'connecting_rooms',
          'REQ-CONNECTING-01',
          isMandatory,
          'UNKNOWN',
          rawConnecting,
          'AVAILABLE',
          'Connecting rooms availability',
          `Connecting rooms are request-only and require verification.`
        );
      } else {
        recordEvaluation(
          'connecting_rooms',
          'REQ-CONNECTING-01',
          isMandatory,
          'FAIL',
          rawConnecting,
          'AVAILABLE',
          'Connecting rooms availability',
          `Connecting rooms are not available.`
        );
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 5. ACCESSIBILITY EVALUATION (§11)
  // Invariant: Roll-in Accessible Bathroom != Elevator access.
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.accessibility && requirements.accessibility.priority !== 'NOT_SPECIFIED') {
    const isMandatory = requirements.accessibility.priority === 'MANDATORY';
    const accessFeatures = classifyAccessibilityFeatures(hotel);

    // Roll-in accessible bathroom
    if (requirements.accessibility.accessibleBathroom) {
      const bathEval = accessFeatures['Accessible bathroom features'];
      recordEvaluation(
        'accessible_bathroom',
        'REQ-ACCESS-BATH-01',
        isMandatory,
        bathEval.status,
        bathEval.value || 'Unspecified',
        'Roll-in shower with grab bars',
        'Strict room-level accessible bathroom verification',
        bathEval.notes
      );
    }

    // Elevator required
    if (requirements.accessibility.elevatorRequired) {
      const elevEval = accessFeatures['Elevator access'];
      recordEvaluation(
        'elevator_access',
        'REQ-ACCESS-ELEV-01',
        isMandatory,
        elevEval.status,
        elevEval.value || 'Unspecified',
        'Elevator servicing guest floors',
        'Elevator access to guest floors',
        elevEval.notes
      );
    }

    // Step-free access
    if (requirements.accessibility.stepFreeAccess) {
      const stepEval = accessFeatures['Step-free public areas'];
      recordEvaluation(
        'step_free_access',
        'REQ-ACCESS-STEP-01',
        isMandatory,
        stepEval.status,
        stepEval.value || 'Unspecified',
        'Step-free entrance and common areas',
        'Step-free property access',
        stepEval.notes
      );
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 6. INFANT CARE & GEAR EVALUATION (§11)
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.infantCare && requirements.infantCare.infantCareService.requested) {
    const isMandatory = requirements.infantCare.infantCareService.priority === 'MANDATORY';
    const supervisedReq = requirements.infantCare.infantCareService.supervisedRequired;
    const infantFac = classifyInfantFacilities(hotel);
    const careEval = infantFac['Supervised infant care'];

    if (supervisedReq && careEval.status === 'PASS' && !hotel.infant_care_status?.toLowerCase().includes('supervised')) {
      recordEvaluation(
        'infant_care',
        'REQ-INFANT-01',
        isMandatory,
        'UNKNOWN',
        hotel.infant_care_status,
        'Supervised infant nursery',
        'Supervised care verification',
        'Infant care is mentioned but staff supervision is unconfirmed in records.'
      );
    } else {
      recordEvaluation(
        'infant_care',
        'REQ-INFANT-01',
        isMandatory,
        careEval.status,
        careEval.value || 'Unspecified',
        supervisedReq ? 'Supervised infant care' : 'Infant care services',
        'Documented infant care facilities',
        careEval.notes
      );
    }
  }

  if (requirements.infantCare?.cribOrCot?.requested) {
    const isMandatory = requirements.infantCare.cribOrCot.priority === 'MANDATORY';
    const infantFac = classifyInfantFacilities(hotel);
    const cribEval = infantFac['Crib'];
    recordEvaluation(
      'crib_or_cot',
      'REQ-CRIB-01',
      isMandatory,
      cribEval.status,
      cribEval.value || 'Unspecified',
      'Complimentary or guaranteed crib/cot',
      'Documented crib availability',
      cribEval.notes
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 7. KIDS CLUB & POOL FACILITIES EVALUATION (§11)
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.kidsFacilities?.kidsClub.requested) {
    const isMandatory = requirements.kidsFacilities.kidsClub.priority === 'MANDATORY';
    const club = hotel.kids_club_age_range || '';
    if (!club) {
      recordEvaluation(
        'kids_club',
        'REQ-KIDSCLUB-01',
        isMandatory,
        'FAIL',
        'None',
        'Organized kids club',
        'Documented kids club facility',
        `No kids club is documented for ${hotel.name}.`
      );
    } else if (club.toLowerCase().includes('unknown') || club.toLowerCase().includes('unverified')) {
      recordEvaluation(
        'kids_club',
        'REQ-KIDSCLUB-01',
        isMandatory,
        'UNKNOWN',
        club,
        'Organized kids club',
        'Documented kids club facility',
        `Kids club details are unverified in records.`
      );
    } else {
      recordEvaluation(
        'kids_club',
        'REQ-KIDSCLUB-01',
        isMandatory,
        'PASS',
        club,
        'Organized kids club',
        'Documented kids club facility',
        `Kids club verified: ${club}.`
      );
    }
  }

  if (requirements.kidsFacilities?.pool.requested) {
    const isMandatory = requirements.kidsFacilities.pool.priority === 'MANDATORY';
    const poolText = `${hotel.amenities?.join(' ') || ''} ${hotel.pool_features || ''}`.toLowerCase();
    const hasPool = poolText.includes('pool') || poolText.includes('water park');

    if (hasPool) {
      recordEvaluation(
        'swimming_pool',
        'REQ-POOL-01',
        isMandatory,
        'PASS',
        hotel.pool_features || 'Swimming pool verified',
        'Swimming pool facility',
        'Documented pool amenities',
        `Swimming pool verified on property.`
      );
    } else {
      recordEvaluation(
        'swimming_pool',
        'REQ-POOL-01',
        isMandatory,
        'FAIL',
        'None',
        'Swimming pool facility',
        'Documented pool amenities',
        `No swimming pool is documented for ${hotel.name}.`
      );
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 8. TRANSPORTATION & SHUTTLE EVALUATION (§11)
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.transportation?.shuttleRequired) {
    const isMandatory = requirements.transportation.priority === 'MANDATORY';
    const rawShuttle = hotel.shuttle_transportation || '';
    if (rawShuttle && !rawShuttle.toLowerCase().includes('not available')) {
      recordEvaluation(
        'shuttle_transportation',
        'REQ-SHUTTLE-01',
        isMandatory,
        'PASS',
        rawShuttle,
        'Shuttle service',
        'Documented shuttle transportation',
        `Shuttle service verified: ${rawShuttle}.`
      );
    } else {
      recordEvaluation(
        'shuttle_transportation',
        'REQ-SHUTTLE-01',
        isMandatory,
        'FAIL',
        'None',
        'Shuttle service',
        'Documented shuttle transportation',
        `No shuttle transportation verified for ${hotel.name}.`
      );
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 9. BUDGET & PRICE EVALUATION (§13)
  // Invariant: $0 / Missing != Free (classified as PRICE_UNKNOWN).
  // ───────────────────────────────────────────────────────────────────────────
  if (requirements.budget?.maxBudgetPerNight && requirements.budget.maxBudgetPerNight > 0) {
    const isMandatory = Boolean(requirements.budget.isMandatory);
    const maxBudget = requirements.budget.maxBudgetPerNight;
    const budgetClass = evaluateBudgetClassification(hotel, maxBudget);
    const actualPrice = typeof hotel.starting_price === 'number' ? hotel.starting_price : parseFloat(String(hotel.starting_price || '0'));

    if (budgetClass === 'WITHIN_BUDGET') {
      recordEvaluation(
        'nightly_budget',
        'REQ-BUDGET-01',
        isMandatory,
        'PASS',
        `$${actualPrice}/night`,
        `<=$${maxBudget}/night`,
        'Documented starting price <= budget limit',
        `Starting rate of $${actualPrice}/night is within your budget of $${maxBudget}/night.`
      );
    } else if (budgetClass === 'PRICE_UNKNOWN') {
      recordEvaluation(
        'nightly_budget',
        'REQ-BUDGET-01',
        isMandatory,
        'UNKNOWN',
        'Price Unknown / Unlisted',
        `<=$${maxBudget}/night`,
        'Starting price must be explicitly documented',
        `Starting price is not listed in catalog for ${hotel.name}; rate cannot be verified against budget.`
      );
    } else if (budgetClass === 'ABOVE_BUDGET') {
      recordEvaluation(
        'nightly_budget',
        'REQ-BUDGET-01',
        isMandatory,
        'FAIL',
        `$${actualPrice}/night`,
        `<=$${maxBudget}/night`,
        'Documented starting price <= budget limit',
        `Starting rate of $${actualPrice}/night exceeds your budget limit of $${maxBudget}/night.`
      );
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 9. OVERALL ELIGIBILITY CLASSIFICATION (§9.2, §9.3)
  // Invariant:
  // - ELIGIBLE: Every applicable mandatory requirement is PASS.
  // - INELIGIBLE: At least one mandatory requirement is FAIL.
  // - NEEDS_VERIFICATION: No mandatory requirement is FAIL, but >= 1 is UNKNOWN or CONFLICT.
  // - INSUFFICIENT_INPUT: Destination is missing or input is unsearchable.
  // ───────────────────────────────────────────────────────────────────────────
  const hasDefinitiveMandatoryFailure = mandatoryFailed.length > 0;
  const hasUnresolvedMandatoryRequirements = mandatoryUnknown.length > 0 || mandatoryConflict.length > 0;
  const allMandatoryPassed = !hasDefinitiveMandatoryFailure && !hasUnresolvedMandatoryRequirements;

  let classification: EligibilityClassification = 'ELIGIBLE';

  if (!requirements.destination.resolvedDestination && !requirements.destination.rawMention) {
    classification = 'INSUFFICIENT_INPUT';
  } else if (hasDefinitiveMandatoryFailure) {
    classification = 'INELIGIBLE';
  } else if (hasUnresolvedMandatoryRequirements) {
    classification = 'NEEDS_VERIFICATION';
  } else {
    classification = 'ELIGIBLE';
  }

  // Update data quality unknown mandatory count
  if (evidence) {
    evidence.dataQuality.unknownMandatoryCount = mandatoryUnknown.length + mandatoryConflict.length;
    evidence.dataQuality.unknownPreferredCount = preferencesUnknown.length;
  }

  return {
    hotelId: hotel.id,
    classification,
    allMandatoryPassed,
    hasDefinitiveMandatoryFailure,
    hasUnresolvedMandatoryRequirements,
    evaluations,
    mandatoryPassed,
    mandatoryFailed,
    mandatoryUnknown,
    mandatoryConflict,
    preferencesPassed,
    preferencesFailed,
    preferencesUnknown,
    evaluationTimestamp: timestamp,
  };
}
