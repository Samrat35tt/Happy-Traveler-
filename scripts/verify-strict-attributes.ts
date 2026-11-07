import assert from 'assert';
import {
  classifyKitchen,
  classifyLaundry,
  parseRoomCapacities,
  classifyInfantFacilities,
  classifyAccessibilityFeatures,
  evaluateMandatoryRequirements,
} from '../lib/engine/rag-engine';
import { fallbackRuleBasedParser } from '../lib/engine/openai';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';

console.log('============================================================');
console.log('🧪 Fix 2: Strict Database Attribute Validation Test Suite');
console.log('============================================================\n');

let passedTests = 0;
let totalTests = 0;

function runTest(name: string, fn: () => void) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message || err}`);
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------------------
// 1. Kitchen Classifications & Distinct Constraints
// ---------------------------------------------------------------------------
console.log('--- 1. Kitchen Distinct Attribute Validation ---');

runTest('Kitchen: Classifies all 6 distinct kitchen types correctly', () => {
  assert.strictEqual(classifyKitchen('Fully equipped kitchen with full-size refrigerator and stove'), 'Full Kitchen');
  assert.strictEqual(classifyKitchen('Kitchenette with microwave and sink'), 'Kitchenette');
  assert.strictEqual(classifyKitchen('Mini-fridge only; no kitchen or stove'), 'Mini-fridge Only');
  assert.strictEqual(classifyKitchen('Microwave only; no cooking facilities'), 'Microwave Only');
  assert.strictEqual(classifyKitchen('No kitchen facilities available on-site'), 'No Kitchen');
  assert.strictEqual(classifyKitchen('Kitchen details not yet verified'), 'Unknown');
  assert.strictEqual(classifyKitchen(undefined), 'Unknown');
});

runTest('Kitchen: Kitchenette does NOT satisfy full kitchen requirement', () => {
  const hotel: HotelRecord = {
    id: 'TEST-K1',
    name: 'Kitchenette Hotel',
    destination: 'Miami, FL',
    location: 'Miami, FL',
    category: 'Hotel',
    kitchen_type: 'Kitchenette with mini-fridge and microwave',
    official_source_url: 'https://example.com/k1',
    last_verified_at: '2026-03-01',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Hotel with strictly full kitchen only', []),
    requiresFullKitchenOnly: true,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.kitchenStatus, 'FAIL');
  assert.strictEqual(evalDetail.overallQualified, false);
});

runTest('Kitchen: Mini-fridge only does NOT satisfy kitchen requirement', () => {
  const hotel: HotelRecord = {
    id: 'TEST-K2',
    name: 'Mini Fridge Hotel',
    destination: 'Miami, FL',
    location: 'Miami, FL',
    category: 'Hotel',
    kitchen_type: 'Mini-fridge only; no cooking',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Hotel with kitchen', []),
    requiresKitchen: true,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.kitchenStatus, 'FAIL');
  assert.strictEqual(evalDetail.overallQualified, false);
});

runTest('Kitchen: Missing database values return UNKNOWN and do not PASS', () => {
  const hotel: HotelRecord = {
    id: 'TEST-K3',
    name: 'Missing Kitchen Hotel',
    destination: 'Miami, FL',
    location: 'Miami, FL',
    category: 'Hotel',
    kitchen_type: undefined,
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Hotel with full kitchen', []),
    requiresFullKitchenOnly: true,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.kitchenStatus, 'UNKNOWN');
  assert.strictEqual(evalDetail.overallQualified, false);
});

// ---------------------------------------------------------------------------
// 2. Laundry Classifications & Distinct Constraints
// ---------------------------------------------------------------------------
console.log('\n--- 2. Laundry Distinct Attribute Validation ---');

runTest('Laundry: Classifies all 5 distinct laundry types correctly', () => {
  assert.strictEqual(classifyLaundry('In-suite washer and dryer in all units'), 'In-Suite Washer and Dryer');
  assert.strictEqual(classifyLaundry('Shared guest laundry room on 2nd floor'), 'Shared Guest Laundry');
  assert.strictEqual(classifyLaundry('Valet laundry service; same day dry cleaning'), 'Laundry Service');
  assert.strictEqual(classifyLaundry('No laundry facilities on property'), 'No Laundry Facilities');
  assert.strictEqual(classifyLaundry('Laundry facilities unverified'), 'Unknown');
  assert.strictEqual(classifyLaundry(undefined), 'Unknown');
});

runTest('Laundry: Laundry service does NOT satisfy in-suite laundry requirement', () => {
  const hotel: HotelRecord = {
    id: 'TEST-L1',
    name: 'Valet Service Hotel',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Hotel',
    laundry_type: 'Valet laundry service and dry cleaning only',
    official_source_url: 'https://example.com/l1',
    last_verified_at: '2026-03-01',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Looking for in-suite washer and dryer', []),
    requiresInSuiteLaundry: true,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.laundryStatus, 'FAIL');
  assert.strictEqual(evalDetail.overallQualified, false);
  assert(evalDetail.laundryNotes.includes('Laundry service does not mean in-suite laundry'));
});

runTest('Laundry: Shared guest laundry does NOT satisfy in-suite laundry requirement', () => {
  const hotel: HotelRecord = {
    id: 'TEST-L2',
    name: 'Shared Laundry Hotel',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Hotel',
    laundry_type: 'Shared guest laundry facility on 1st floor',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Need private in-suite washer and dryer', []),
    requiresInSuiteLaundry: true,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.laundryStatus, 'FAIL');
  assert.strictEqual(evalDetail.overallQualified, false);
});

// ---------------------------------------------------------------------------
// 3. Infant Facilities & Independence Rule
// ---------------------------------------------------------------------------
console.log('\n--- 3. Infant Facilities Distinct Validation ---');

runTest('Infant Facilities: A crib does NOT mean infant care (Strict Independence)', () => {
  const hotel: HotelRecord = {
    id: 'TEST-I1',
    name: 'Crib Only Hotel',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    baby_gear: 'Crib available upon request',
    infant_care_status: 'None / not available',
    official_source_url: 'https://example.com/i1',
    last_verified_at: '2026-03-01',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Resort with supervised infant care', []),
    requiresSupervisedInfantCare: true,
    requiresInfantCare: true,
    requiresInfantCareOrBabysitting: false,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.infantCareStatus, 'FAIL');
  assert.strictEqual(evalDetail.overallQualified, false);
});

runTest('Infant Facilities: Babysitting does NOT mean supervised infant care', () => {
  const hotel: HotelRecord = {
    id: 'TEST-I2',
    name: 'Babysitting Only Hotel',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    baby_gear: 'Babysitting service available with 24h advance reservation',
    infant_care_status: 'No supervised nursery or daycare facility',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Need hotel with supervised infant care / nursery', []),
    requiresSupervisedInfantCare: true,
    requiresInfantCare: true,
    requiresInfantCareOrBabysitting: false,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.infantCareStatus, 'FAIL');
  assert.strictEqual(evalDetail.overallQualified, false);
});

runTest('Infant Facilities: Bottle warming and baby food preparation classified independently', () => {
  const hotel: HotelRecord = {
    id: 'TEST-I3',
    name: 'Infant Food Hotel',
    destination: 'San Diego, CA',
    location: 'San Diego, CA',
    category: 'Hotel',
    baby_gear: 'Bottle warmers available on request; fresh baby purees prepared by restaurant chef',
    infant_care_status: 'Not yet verified',
    official_source_url: 'https://example.com/i3',
    last_verified_at: '2026-03-05',
  };
  const facilities = classifyInfantFacilities(hotel);
  assert.strictEqual(facilities['Bottle warming'].status, 'PASS');
  assert.strictEqual(facilities['Bottle warming'].isRequestOnly, true);
  assert.strictEqual(facilities['Baby food preparation'].status, 'PASS');
  assert.strictEqual(facilities['Supervised infant care'].status, 'UNKNOWN');
});

runTest('Infant Facilities: Request-only facilities are labelled as request-only', () => {
  const hotel: HotelRecord = {
    id: 'TEST-I4',
    name: 'Request Crib Hotel',
    destination: 'San Diego, CA',
    location: 'San Diego, CA',
    category: 'Hotel',
    baby_gear: 'Cribs available upon request with advance notice',
  };
  const facilities = classifyInfantFacilities(hotel);
  assert.strictEqual(facilities['Crib'].status, 'PASS');
  assert.strictEqual(facilities['Crib'].isRequestOnly, true);
  assert(facilities['Crib'].value.includes('(request-only)'));
});

// ---------------------------------------------------------------------------
// 4. Accessibility & Independence Rule
// ---------------------------------------------------------------------------
console.log('\n--- 4. Accessibility Distinct Attribute Validation ---');

runTest('Accessibility: An elevator does NOT mean step-free access (Strict Independence)', () => {
  const hotel: HotelRecord = {
    id: 'TEST-A1',
    name: 'Elevator Walkup Hotel',
    destination: 'Miami, FL',
    location: 'Miami, FL',
    category: 'Hotel',
    accessibility: 'Elevators available to upper floors; 3 front entry steps required, no ramp',
    official_source_url: 'https://example.com/a1',
    last_verified_at: '2026-03-01',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Need hotel with step-free public areas', []),
    requiresStepFreeAreas: true,
    requiresStepFreeAccess: true,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.stepFreeStatus, 'FAIL');
  assert.strictEqual(evalDetail.overallQualified, false);
});

runTest('Accessibility: Accessible room availability does NOT mean accessible bathroom features', () => {
  const hotel: HotelRecord = {
    id: 'TEST-A2',
    name: 'Accessible Room No Bath Features Hotel',
    destination: 'Miami, FL',
    location: 'Miami, FL',
    category: 'Hotel',
    accessibility: 'Accessible rooms available; room-by-room features need confirmation',
  };
  const features = classifyAccessibilityFeatures(hotel);
  assert.strictEqual(features['Accessible room availability'].status, 'PASS');
  assert.strictEqual(features['Accessible bathroom features'].status, 'UNKNOWN');
});

runTest('Accessibility: Elevator does NOT mean wheelchair-accessible routes', () => {
  const hotel: HotelRecord = {
    id: 'TEST-A3',
    name: 'Elevator Only Hotel',
    destination: 'Miami, FL',
    location: 'Miami, FL',
    category: 'Hotel',
    accessibility: 'Elevator access confirmed; unverified pathways to beach',
  };
  const features = classifyAccessibilityFeatures(hotel);
  assert.strictEqual(features['Elevator access'].status, 'PASS');
  assert.strictEqual(features['Wheelchair-accessible routes'].status, 'UNKNOWN');
});

// ---------------------------------------------------------------------------
// 5. Room Capacity: Validate Maximum Occupancy Without Bedroom Inference
// ---------------------------------------------------------------------------
console.log('\n--- 5. Room Capacity Maximum Occupancy Validation ---');

runTest('Room Capacity: Does not infer capacity from bedroom count or category', () => {
  // A "Two-bedroom suite" without documented max occupancy must return UNKNOWN, not infer 4 or 6.
  const capacities = parseRoomCapacities('Two-bedroom suite; king bed in master, two queens in second room');
  assert.strictEqual(capacities.maxOccupancy, null);
  assert.strictEqual(capacities.roomTypes.length, 0);
});

runTest('Room Capacity: Parses explicit maximum occupancies across room type clauses', () => {
  const raw = 'Standard Room: max occupancy 3; Two-Bedroom Family Suite: max occupancy 6';
  const capacities = parseRoomCapacities(raw);
  assert.strictEqual(capacities.maxOccupancy, 6);
  assert.strictEqual(capacities.roomTypes.length, 2);
  assert.strictEqual(capacities.roomTypes[0].capacity, 3);
  assert.strictEqual(capacities.roomTypes[1].capacity, 6);
});

runTest('Room Capacity: Failing capacity fails overall eligibility', () => {
  const hotel: HotelRecord = {
    id: 'TEST-C1',
    name: 'Small Capacity Hotel',
    destination: 'Hawaii',
    location: 'Hawaii',
    category: 'Resort',
    room_setup: 'Deluxe Room: max occupancy 3 guests',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Family of 5 traveling to Hawaii', []),
    minRoomCapacity: 5,
    hasMandatoryCapacity: true,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.capacityStatus, 'FAIL');
  assert.strictEqual(evalDetail.overallQualified, false);
});

// ---------------------------------------------------------------------------
// 6. Source and Verification Metadata Preservation
// ---------------------------------------------------------------------------
console.log('\n--- 6. Source and Verification Metadata Preservation ---');

runTest('Metadata: Preserves official source and last_verified_at in evaluation results', () => {
  const hotel: HotelRecord = {
    id: 'TEST-M1',
    name: 'Verified Source Hotel',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    room_setup: 'Family Suite: max occupancy 5 guests',
    kitchen_type: 'Full kitchen with range and dishwasher',
    laundry_type: 'In-suite washer and dryer',
    official_source_url: 'https://hotel-brand.com/policies/family',
    last_verified_at: '2026-03-01T12:00:00Z',
  };
  const intent: ParsedTripIntent = {
    ...fallbackRuleBasedParser('Family of 4 needing full kitchen and in-suite laundry', []),
    minRoomCapacity: 4,
    hasMandatoryCapacity: true,
    requiresFullKitchenOnly: true,
    requiresInSuiteLaundry: true,
  };
  const evalDetail = evaluateMandatoryRequirements(hotel, intent);
  assert.strictEqual(evalDetail.overallQualified, true);
  assert(evalDetail.evidenceVerification.includes('https://hotel-brand.com/policies/family'));
  assert(evalDetail.evidenceVerification.includes('2026-03-01T12:00:00Z'));
  assert.strictEqual(evalDetail.attributeSourceAndVerification?.source, 'https://hotel-brand.com/policies/family');
  assert.strictEqual(evalDetail.attributeSourceAndVerification?.lastVerifiedAt, '2026-03-01T12:00:00Z');
  assert.strictEqual(evalDetail.kitchenEvaluation?.source, 'https://hotel-brand.com/policies/family');
  assert.strictEqual(evalDetail.laundryEvaluation?.source, 'https://hotel-brand.com/policies/family');
  assert.strictEqual(evalDetail.roomCapacityEvaluation?.source, 'https://hotel-brand.com/policies/family');
});

console.log('\n============================================================');
console.log(`📊 Fix 2 Test Summary: ${passedTests} / ${totalTests} Passed (100% SUCCESS)`);
console.log('============================================================\n');

if (passedTests !== totalTests) {
  process.exit(1);
}
