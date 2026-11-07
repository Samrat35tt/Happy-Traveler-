import assert from 'assert';
import { evaluateMandatoryRequirements, parseCapacity, detectFieldConflict } from '../lib/engine/rag-engine';
import { runHappyTravelerEngine, rankHotelsForFamily } from '../lib/engine/decision-engine';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';

console.log('\n============================================================');
console.log('🧪 Testing Fix 1: Deterministic Hotel Eligibility Validation');
console.log('============================================================\n');

// 1. Test 4 Statuses: PASS, FAIL, UNKNOWN, CONFLICT
console.log('--- 1. Verification of 4 Statuses (PASS, FAIL, UNKNOWN, CONFLICT) ---');

const baseHotel: HotelRecord = {
  id: 'HT-TEST-DYN-01',
  name: 'Dynamic Test Resort',
  destination: 'Orlando, FL',
  location: 'Orlando, FL',
  category: 'Resort',
  rating: 4.8,
  review_count: 50,
  starting_price: 300,
  kids_club_age_range: 'Ages 4–12',
  infant_care_status: 'Available on request',
  connecting_rooms_status: 'Guaranteed at booking',
  room_setup: 'Family suites sleep up to 6 guests',
  kitchen_type: 'Full Kitchen in all suites',
  laundry_type: 'In-Suite Washer and Dryer',
  shuttle_transportation: 'Complimentary park shuttle',
};

// Test PASS
const intentAllPass: ParsedTripIntent = {
  destination: 'Orlando, FL',
  maxBudgetPerNight: 400,
  minRating: null,
  kidsAges: [5, 8],
  totalGuests: 5,
  minRoomCapacity: 5,
  hasMandatoryCapacity: true,
  requiresKitchen: true,
  requiresFullKitchenOnly: true,
  requiresLaundry: true,
  requiresInSuiteLaundry: true,
  requiresInfantCare: false,
  requiresConnectingRooms: true,
  requiresShuttle: true,
  preferredCategory: null,
  keyAmenities: [],
  summaryOfIntent: 'Test all pass',
};

const evalPass = evaluateMandatoryRequirements(baseHotel, intentAllPass);
assert.strictEqual(evalPass.capacityStatus, 'PASS', 'Capacity >= 5 must be PASS');
assert.strictEqual(evalPass.kitchenStatus, 'PASS', 'Full kitchen must be PASS');
assert.strictEqual(evalPass.laundryStatus, 'PASS', 'In-suite laundry must be PASS');
assert.strictEqual(evalPass.connectingRoomsStatus, 'PASS', 'Guaranteed connecting rooms must be PASS');
assert.strictEqual(evalPass.shuttleStatus, 'PASS', 'Park shuttle must be PASS');
assert.strictEqual(evalPass.overallQualified, true, 'Every mandatory requirement PASS -> overallQualified is true');
console.log('  ✓ PASS status correctly assigned to explicitly verified requirements');

// Test FAIL
const hotelFailing: HotelRecord = {
  ...baseHotel,
  room_setup: 'Standard room sleeps up to 2 guests only',
  kitchen_type: 'Mini-fridge only, no cooking facilities',
  laundry_type: 'Laundry service only (dry cleaning), no guest facilities',
  connecting_rooms_status: 'Not available at this property',
  shuttle_transportation: 'No theme park transportation provided',
  starting_price: 600,
};

const evalFail = evaluateMandatoryRequirements(hotelFailing, intentAllPass);
assert.strictEqual(evalFail.capacityStatus, 'FAIL', 'Documented capacity 2 < required 5 must be FAIL');
assert.strictEqual(evalFail.kitchenStatus, 'FAIL', 'Mini-fridge only must be FAIL for full kitchen');
assert.strictEqual(evalFail.laundryStatus, 'FAIL', 'Valet service must be FAIL for in-suite laundry');
assert.strictEqual(evalFail.connectingRoomsStatus, 'FAIL', 'Not available must be FAIL');
assert.strictEqual(evalFail.shuttleStatus, 'FAIL', 'No transportation must be FAIL');
assert.strictEqual(evalFail.overallQualified, false, 'FAIL on any mandatory requirement -> overallQualified is false');
console.log('  ✓ FAIL status correctly assigned when database confirms requirement not met');

// Test UNKNOWN
const hotelUnknown: HotelRecord = {
  ...baseHotel,
  room_setup: 'Not yet verified',
  kitchen_type: 'Not yet verified',
  laundry_type: 'Not yet verified',
  connecting_rooms_status: 'Not yet verified',
  shuttle_transportation: 'Not yet verified',
};

const evalUnknown = evaluateMandatoryRequirements(hotelUnknown, intentAllPass);
assert.strictEqual(evalUnknown.capacityStatus, 'UNKNOWN', 'Unverified room setup must be UNKNOWN');
assert.strictEqual(evalUnknown.kitchenStatus, 'UNKNOWN', 'Unverified kitchen must be UNKNOWN');
assert.strictEqual(evalUnknown.laundryStatus, 'UNKNOWN', 'Unverified laundry must be UNKNOWN');
assert.strictEqual(evalUnknown.connectingRoomsStatus, 'UNKNOWN', 'Unverified connecting rooms must be UNKNOWN');
assert.strictEqual(evalUnknown.shuttleStatus, 'UNKNOWN', 'Unverified shuttle must be UNKNOWN');
assert.strictEqual(evalUnknown.overallQualified, false, 'UNKNOWN must NEVER be converted to PASS; overallQualified is false');
console.log('  ✓ UNKNOWN status correctly assigned and NEVER converted to PASS');

// Test CONFLICT
const hotelConflict: HotelRecord = {
  ...baseHotel,
  kitchen_type: 'Full kitchen in main building; official sources disagree on in-room cooking availability (conflict reported)',
  connecting_rooms_status: 'Guaranteed connecting rooms',
  must_confirm_checklist: ['Connecting rooms cannot be guaranteed per secondary official source (sources disagree)'],
  room_setup: 'Disputed capacity: official site states sleeps 6, but booking partner states max occupancy is 2 (conflict between sources)',
};

const evalConflict = evaluateMandatoryRequirements(hotelConflict, intentAllPass);
assert.strictEqual(evalConflict.capacityStatus, 'CONFLICT', 'Conflicting capacity sources must be CONFLICT');
assert.strictEqual(evalConflict.kitchenStatus, 'CONFLICT', 'Conflicting kitchen sources must be CONFLICT');
assert.strictEqual(evalConflict.connectingRoomsStatus, 'CONFLICT', 'Conflicting connecting room sources must be CONFLICT');
assert.strictEqual(evalConflict.overallQualified, false, 'CONFLICT must NEVER be converted to PASS; overallQualified is false');
console.log('  ✓ CONFLICT status correctly assigned when database sources disagree');

// 2. Validate Room Capacity against Total Number of Guests (including children & infants)
console.log('\n--- 2. Room Capacity Validation against Adults, Children, and Infants ---');

// Family: 2 adults + 2 children + 1 infant = 5 total guests
const intentWithInfant: ParsedTripIntent = {
  destination: 'Orlando, FL',
  maxBudgetPerNight: null,
  minRating: null,
  kidsAges: [1, 5, 8], // age 1 is infant
  adultsCount: 2,
  childrenCount: 2,
  infantsCount: 1,
  totalGuests: 5, // 2 adults + 2 children + 1 infant = 5
  minRoomCapacity: 5,
  hasMandatoryCapacity: true,
  requiresInfantCare: true,
  requiresConnectingRooms: false,
  preferredCategory: null,
  keyAmenities: [],
  summaryOfIntent: 'Family of 5 including baby',
};

const hotelSleeps4: HotelRecord = {
  ...baseHotel,
  room_setup: 'One-bedroom suite sleeps up to 4 guests',
};
const evalSleeps4 = evaluateMandatoryRequirements(hotelSleeps4, intentWithInfant);
assert.strictEqual(evalSleeps4.capacityStatus, 'FAIL', 'Sleeps 4 < 5 guests (including infant) must FAIL');
assert.strictEqual(evalSleeps4.overallQualified, false);

const hotelSleeps6: HotelRecord = {
  ...baseHotel,
  room_setup: 'Two-bedroom suite accommodates up to 6 guests',
};
const evalSleeps6 = evaluateMandatoryRequirements(hotelSleeps6, intentWithInfant);
assert.strictEqual(evalSleeps6.capacityStatus, 'PASS', 'Accommodates 6 >= 5 guests (including infant) must PASS');
assert.strictEqual(evalSleeps6.overallQualified, true);
console.log('  ✓ Room capacity accurately validated against total guests including children and infants');

// 3. Pre-Ranking Eligibility Filtering & No-Match Response
console.log('\n--- 3. Pre-Ranking Eligibility Filtering & Clear No-Match Invariant ---');

// Ranking with ineligible hotels must return empty list
const ineligibleList = [hotelFailing, hotelUnknown, hotelConflict, hotelSleeps4];
const ranked = rankHotelsForFamily(ineligibleList, intentWithInfant);
assert.strictEqual(ranked.length, 0, 'No ineligible hotel may be recommended');

// Ranking with mixed eligible and ineligible must only return the eligible hotel
const mixedList = [hotelFailing, hotelSleeps6, hotelUnknown];
const mixedRanked = rankHotelsForFamily(mixedList, intentWithInfant);
assert.strictEqual(mixedRanked.length, 1, 'Only the eligible hotel may be returned');
assert.strictEqual(mixedRanked[0].id, hotelSleeps6.id);
console.log('  ✓ Ineligible hotels strictly excluded before ranking');

// End-to-end engine call with impossible mandatory requirements
async function testEngineNoMatch() {
  const result = await runHappyTravelerEngine('Looking for a resort in Orlando with guaranteed connecting rooms for our family of 25 people under $50 per night');
  assert.strictEqual(result.recommendedHotels.length, 0, 'Must return 0 recommended hotels when no hotel passes all mandatory requirements');
  assert.ok(result.reply.length > 20, 'Must return clear no-match explanation reply');
  assert.ok(
    result.reply.toLowerCase().includes('live verified hotel catalog') ||
    result.reply.toLowerCase().includes('couldn\'t find an exact match') ||
    result.reply.toLowerCase().includes('mandatory'),
    'Reply must clearly explain that no hotel in live verified catalog met the requirements'
  );
  console.log('  ✓ Engine returns clear no-match response when no hotel satisfies all mandatory requirements');
  console.log('  Preview: "' + result.reply.slice(0, 120) + '..."');
}

testEngineNoMatch().then(() => {
  console.log('\n🎉 ALL FIX 1 DETERMINISTIC ELIGIBILITY TESTS PASSED SUCCESSFULLY!\n');
});
