import assert from 'assert';
import {
  evaluateMandatoryRequirements,
  resolveHotelPriceClassification,
} from '../lib/engine/rag-engine';
import {
  evaluateHotelEligibility,
  evaluateBudgetClassificationDetails,
} from '../lib/matching/deterministic-eligibility';
import { normalizeMatchingRequirements } from '../lib/matching/input-adapter';
import { validateGeneratedResponse } from '../lib/engine/hotel-validator';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';

console.log('================================================================');
console.log('  HAPPYTRAVELER — FINAL BUDGET PRICE ELIGIBILITY PATCH REGRESSION');
console.log('================================================================\n');

// Base test intent
const baseIntent: ParsedTripIntent = {
  destination: 'Orlando, FL',
  maxBudgetPerNight: 400,
  hasMandatoryBudget: true,
  mandatoryRequirements: ['budget'],
  kidsAges: [7, 4],
  adultsCount: 2,
  childrenCount: 2,
  totalGuests: 4,
  minRoomCapacity: 4,
  hasMandatoryCapacity: true,
  minRating: null,
  requiresInfantCare: false,
  requiresConnectingRooms: false,
  preferredCategory: null,
  keyAmenities: [],
  summaryOfIntent: 'Orlando trip',
};

// Base test hotel
const baseHotel: HotelRecord = {
  id: 'HT-TEST-1',
  name: 'Grand Family Resort',
  destination: 'Orlando, FL',
  location: 'Orlando, FL',
  category: 'Resort',
  status: 'Active',
  room_setup: '2 Queen Beds Suite, sleeps up to 6 guests',
  kitchen_type: 'Full Kitchen',
  laundry_type: 'In-Suite Washer and Dryer',
  pool_features: 'Zero-entry resort pool with waterslides',
  starting_price: 350,
  currency: 'USD',
  review_count: 150,
  rating: 4.8,
  official_source_url: 'https://example.com/grand-family-resort',
  last_verified_at: '2026-03-01',
};

// =============================================================================
// TEST 1: Price Classification Resolution
// =============================================================================
console.log('--- TEST 1: 4 Price Classifications Resolution ---');

// 1. STATIC_SEED
const seedRes = resolveHotelPriceClassification({
  ...baseHotel,
  starting_price: 350,
  price_type: 'STATIC_SEED',
});
console.log('1. STATIC_SEED:', seedRes.priceType, '| Reliable Applicable:', seedRes.isReliableApplicablePrice);
assert.strictEqual(seedRes.priceType, 'STATIC_SEED');
assert.strictEqual(seedRes.isReliableApplicablePrice, true);

// 2. SOURCED_INDICATIVE
const indRes = resolveHotelPriceClassification({
  ...baseHotel,
  starting_price: 350,
  price_type: 'SOURCED_INDICATIVE',
  is_indicative: true,
});
console.log('2. SOURCED_INDICATIVE:', indRes.priceType, '| Reliable Applicable:', indRes.isReliableApplicablePrice);
assert.strictEqual(indRes.priceType, 'SOURCED_INDICATIVE');
assert.strictEqual(indRes.isReliableApplicablePrice, false);

// 3. VERIFIED_APPLICABLE
const verRes = resolveHotelPriceClassification({
  ...baseHotel,
  starting_price: 350,
  price_type: 'VERIFIED_APPLICABLE',
  is_verified_rate: true,
});
console.log('3. VERIFIED_APPLICABLE:', verRes.priceType, '| Reliable Applicable:', verRes.isReliableApplicablePrice);
assert.strictEqual(verRes.priceType, 'VERIFIED_APPLICABLE');
assert.strictEqual(verRes.isReliableApplicablePrice, true);

// 4. LIVE_BOOKABLE
const liveRes = resolveHotelPriceClassification({
  ...baseHotel,
  starting_price: 350,
  price_type: 'LIVE_BOOKABLE',
  is_live_bookable: true,
});
console.log('4. LIVE_BOOKABLE:', liveRes.priceType, '| Reliable Applicable:', liveRes.isReliableApplicablePrice);
assert.strictEqual(liveRes.priceType, 'LIVE_BOOKABLE');
assert.strictEqual(liveRes.isReliableApplicablePrice, true);

console.log('✔ Test 1 Passed: All 4 price classifications resolved correctly.\n');

// =============================================================================
// TEST 2: Scenarios A through F Regression Battery
// =============================================================================
console.log('--- TEST 2: Scenarios A through F Regression Battery ---');

// SCENARIO A: Budget $400, hotel has only static $350 seed price
// Expected: budget status UNKNOWN, not PASS
const hotelA: HotelRecord = {
  ...baseHotel,
  id: 'HT-SCENARIO-A',
  name: 'Hotel A (Static Seed)',
  starting_price: 350,
  price_type: 'STATIC_SEED',
};
const evalA = evaluateMandatoryRequirements(hotelA, baseIntent);
console.log('Scenario A (Static $350 Seed Price):');
console.log('  Budget Status:', evalA.budgetStatus);
console.log('  Overall Qualified:', evalA.overallQualified);
console.log('  Overall Eligibility Status:', evalA.overallEligibilityStatus);
console.log('  Notes:', evalA.budgetNotes);
assert.strictEqual(evalA.budgetStatus, 'UNKNOWN', 'Scenario A: Static seed price must result in budgetStatus UNKNOWN');
assert.notStrictEqual(evalA.budgetStatus, 'PASS', 'Scenario A: Static seed price must NEVER PASS mandatory budget');
assert.strictEqual(evalA.overallQualified, false, 'Scenario A: overallQualified must be false when mandatory budget is unknown');
assert.strictEqual(evalA.overallEligibilityStatus, 'NEEDS_VERIFICATION', 'Scenario A: overall eligibility must be NEEDS_VERIFICATION');

// SCENARIO B: Budget $400, hotel has verified applicable rate of $350
// Expected: budget status PASS
const hotelB: HotelRecord = {
  ...baseHotel,
  id: 'HT-SCENARIO-B',
  name: 'Hotel B (Verified Applicable $350)',
  starting_price: 350,
  verified_rate: 350,
  price_type: 'VERIFIED_APPLICABLE',
  is_verified_rate: true,
};
const evalB = evaluateMandatoryRequirements(hotelB, { ...baseIntent, budgetCurrency: 'USD' });
console.log('\nScenario B (Verified Applicable $350 Rate):');
console.log('  Budget Status:', evalB.budgetStatus);
console.log('  Overall Qualified:', evalB.overallQualified);
console.log('  Overall Eligibility Status:', evalB.overallEligibilityStatus);
console.log('  Notes:', evalB.budgetNotes);
assert.strictEqual(evalB.budgetStatus, 'PASS', 'Scenario B: Verified applicable rate <= budget must PASS');
assert.strictEqual(evalB.overallQualified, true, 'Scenario B: overallQualified must be true when all pass');
assert.strictEqual(evalB.overallEligibilityStatus, 'PASS', 'Scenario B: overall eligibility must be PASS');

// SCENARIO C: Budget $400, hotel has verified applicable rate of $450
// Expected: budget status FAIL
const hotelC: HotelRecord = {
  ...baseHotel,
  id: 'HT-SCENARIO-C',
  name: 'Hotel C (Verified Applicable $450)',
  starting_price: 450,
  verified_rate: 450,
  price_type: 'VERIFIED_APPLICABLE',
  is_verified_rate: true,
};
const evalC = evaluateMandatoryRequirements(hotelC, { ...baseIntent, budgetCurrency: 'USD' });
console.log('\nScenario C (Verified Applicable $450 Rate):');
console.log('  Budget Status:', evalC.budgetStatus);
console.log('  Overall Qualified:', evalC.overallQualified);
console.log('  Overall Eligibility Status:', evalC.overallEligibilityStatus);
console.log('  Notes:', evalC.budgetNotes);
assert.strictEqual(evalC.budgetStatus, 'FAIL', 'Scenario C: Verified applicable rate > budget must FAIL');
assert.strictEqual(evalC.overallQualified, false, 'Scenario C: overallQualified must be false on budget FAIL');
assert.strictEqual(evalC.overallEligibilityStatus, 'FAIL', 'Scenario C: overall eligibility must be FAIL');

// SCENARIO D: Budget $400, hotel has no price
// Expected: budget status UNKNOWN
const hotelD: HotelRecord = {
  ...baseHotel,
  id: 'HT-SCENARIO-D',
  name: 'Hotel D (Missing Price)',
  starting_price: null,
};
const evalD = evaluateMandatoryRequirements(hotelD, baseIntent);
console.log('\nScenario D (No Price / Unlisted):');
console.log('  Budget Status:', evalD.budgetStatus);
console.log('  Overall Qualified:', evalD.overallQualified);
console.log('  Overall Eligibility Status:', evalD.overallEligibilityStatus);
console.log('  Notes:', evalD.budgetNotes);
assert.strictEqual(evalD.budgetStatus, 'UNKNOWN', 'Scenario D: Missing price must result in budgetStatus UNKNOWN');
assert.strictEqual(evalD.overallQualified, false, 'Scenario D: overallQualified must be false when price is missing');
assert.strictEqual(evalD.overallEligibilityStatus, 'NEEDS_VERIFICATION', 'Scenario D: overall eligibility must be NEEDS_VERIFICATION');

// SCENARIO E: Budget $400, hotel has static $350 seed price but requested room configuration is unknown
// Expected: budget status UNKNOWN
const hotelE: HotelRecord = {
  ...baseHotel,
  id: 'HT-SCENARIO-E',
  name: 'Hotel E (Static $350 with Room Config Unknown)',
  starting_price: 350,
  room_setup: undefined, // Room configuration unknown
  price_type: 'STATIC_SEED',
};
const evalE = evaluateMandatoryRequirements(hotelE, baseIntent);
console.log('\nScenario E (Static Seed with Unknown Room Setup):');
console.log('  Budget Status:', evalE.budgetStatus);
console.log('  Capacity Status:', evalE.capacityStatus);
console.log('  Overall Qualified:', evalE.overallQualified);
console.log('  Overall Eligibility Status:', evalE.overallEligibilityStatus);
console.log('  Notes:', evalE.budgetNotes);
assert.strictEqual(evalE.budgetStatus, 'UNKNOWN', 'Scenario E: Static seed price with unknown room setup must be UNKNOWN');
assert.strictEqual(evalE.overallQualified, false, 'Scenario E: overallQualified must be false');
assert.strictEqual(evalE.overallEligibilityStatus, 'NEEDS_VERIFICATION', 'Scenario E: overall eligibility must be NEEDS_VERIFICATION');

// SCENARIO F: Budget $400, hotel has indicative estimate of $350 but no live rate
// Expected: estimate may be disclosed, but must not satisfy mandatory budget -> UNKNOWN
const hotelF: HotelRecord = {
  ...baseHotel,
  id: 'HT-SCENARIO-F',
  name: 'Hotel F (Indicative Estimate $350)',
  starting_price: 350,
  indicative_price: 350,
  price_type: 'SOURCED_INDICATIVE',
  is_indicative: true,
};
const evalF = evaluateMandatoryRequirements(hotelF, baseIntent);
console.log('\nScenario F (Indicative Estimate $350):');
console.log('  Budget Status:', evalF.budgetStatus);
console.log('  Overall Qualified:', evalF.overallQualified);
console.log('  Overall Eligibility Status:', evalF.overallEligibilityStatus);
console.log('  Notes:', evalF.budgetNotes);
assert.strictEqual(evalF.budgetStatus, 'UNKNOWN', 'Scenario F: Indicative estimate must not satisfy mandatory budget -> UNKNOWN');
assert.strictEqual(evalF.overallQualified, false, 'Scenario F: overallQualified must be false');
assert.strictEqual(evalF.overallEligibilityStatus, 'NEEDS_VERIFICATION', 'Scenario F: overall eligibility must be NEEDS_VERIFICATION');

console.log('\n✔ Test 2 Passed: All Scenarios A through F satisfied expectations exactly.\n');

// =============================================================================
// TEST 3: Deterministic Eligibility Engine (Phase 7) Regression
// =============================================================================
console.log('--- TEST 3: Phase 7 Deterministic Eligibility Evaluation ---');

const phase7Requirements = normalizeMatchingRequirements({
  legacyIntent: {
    ...baseIntent,
    maxBudgetPerNight: 400,
    hasMandatoryBudget: true,
  },
});

// Check Phase 7 on Hotel A (Static Seed): Must be classified as NEEDS_VERIFICATION
const phase7ResA = evaluateHotelEligibility(hotelA, phase7Requirements);
console.log('Phase 7 Hotel A (Static Seed Price):');
console.log('  Classification:', phase7ResA.classification);
console.log('  All Mandatory Passed:', phase7ResA.allMandatoryPassed);
console.log('  Mandatory Unknowns:', phase7ResA.mandatoryUnknown);
assert.strictEqual(phase7ResA.classification, 'NEEDS_VERIFICATION');
assert.strictEqual(phase7ResA.allMandatoryPassed, false);
assert.ok(phase7ResA.mandatoryUnknown.includes('nightly_budget'));

// Check Phase 7 on Hotel B (Verified Applicable $350): Must be classified as ELIGIBLE
const phase7ResB = evaluateHotelEligibility(hotelB, phase7Requirements);
console.log('\nPhase 7 Hotel B (Verified Applicable $350):');
console.log('  Classification:', phase7ResB.classification);
console.log('  All Mandatory Passed:', phase7ResB.allMandatoryPassed);
console.log('  Mandatory Passed:', phase7ResB.mandatoryPassed);
assert.strictEqual(phase7ResB.classification, 'ELIGIBLE');
assert.strictEqual(phase7ResB.allMandatoryPassed, true);
assert.ok(phase7ResB.mandatoryPassed.includes('nightly_budget'));

// Check Phase 7 on Hotel C (Verified Applicable $450): Must be classified as INELIGIBLE
const phase7ResC = evaluateHotelEligibility(hotelC, phase7Requirements);
console.log('\nPhase 7 Hotel C (Verified Applicable $450):');
console.log('  Classification:', phase7ResC.classification);
console.log('  All Mandatory Passed:', phase7ResC.allMandatoryPassed);
console.log('  Mandatory Failed:', phase7ResC.mandatoryFailed);
assert.strictEqual(phase7ResC.classification, 'INELIGIBLE');
assert.strictEqual(phase7ResC.allMandatoryPassed, false);
assert.ok(phase7ResC.mandatoryFailed.includes('nightly_budget'));

console.log('\n✔ Test 3 Passed: Phase 7 Deterministic Eligibility accurately guards mandatory budgets.\n');

// =============================================================================
// TEST 4: LLM Budget Override & Hallucination Sanitization
// =============================================================================
console.log('--- TEST 4: LLM Budget Override Sanitization ---');

const hallucinatedReply = 'Here is why Hotel A is a fantastic match: It has a guaranteed rate of $350 and is confirmed under budget!';
const topHotel = {
  ...hotelA,
  matchScore: 85,
  evaluationDetail: evalA,
};

const validationRes = validateGeneratedResponse(hallucinatedReply, [topHotel as any], baseIntent, [hotelA]);
console.log('LLM Validation on Static Seed Hotel claiming guaranteed budget:');
console.log('  Is Valid:', validationRes.isValid);
console.log('  Errors:', validationRes.errors);
assert.strictEqual(validationRes.isValid, false, 'AI claiming guaranteed budget for static seed hotel must be marked invalid');
assert.ok(
  validationRes.errors.some(e => e.includes('mandatory requirements') || e.includes('Budget misrepresentation')),
  'Must report budget misrepresentation or unverified mandatory requirements'
);

console.log('\n✔ Test 4 Passed: LLM price hallucination was strictly rejected and sanitized.\n');

console.log('================================================================');
console.log('  ALL BUDGET PRICE ELIGIBILITY PATCH TESTS PASSED SUCCESSFULLY! ');
console.log('================================================================\n');
