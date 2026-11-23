import fs from 'fs';
import path from 'path';

// Load .env.local into process.env before initializing database clients
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  envText.split('\n').forEach(l => {
    const [k, ...v] = l.split('=');
    if (k && v.length) process.env[k.trim()] = v.join('=').trim().replace(/^['\"]|['\"]$/g, '');
  });
}

process.env.HAPPYTRAVELER_ALLOW_SYNTHETIC_TEST_DATA = 'true';

import { runHappyTravelerEngine, rankHotelsForFamily, fetchHotelsFromDatabase, normalizeHotelRecord, syncUploadedHotels } from '../lib/engine/decision-engine';
import {
  classifyKitchen,
  classifyLaundry,
  parseCapacity,
  evaluateMandatoryRequirements,
  evaluateHotelRAG,
  isSyntheticHotel
} from '../lib/engine/rag-engine';
import { fallbackRuleBasedParser } from '../lib/engine/openai';
import { validateGeneratedResponse, validateHotelCardData } from '../lib/engine/hotel-validator';
import { HotelRecord, ParsedTripIntent, RecommendedHotel } from '../lib/engine/types';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;
const failures: { section: string; desc: string; reason?: string }[] = [];

function assert(section: string, desc: string, condition: boolean, reason?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ [PASS] ${desc}`);
  } else {
    failedTests++;
    failures.push({ section, desc, reason });
    console.error(`  ✗ [FAIL] ${desc}`);
    if (reason) console.error(`         Note: ${reason}`);
  }
}

async function runTestSuite() {
  console.log('================================================================');
  console.log('  HappyTraveler Fix 4: Automated Matching QA & Regression Suite  ');
  console.log('================================================================\n');

  // ===========================================================================
  // SECTION 1: RE-RUN ALL 22 HAPPYTRAVELER QA SCENARIOS
  // ===========================================================================
  console.log('--- Section 1: All 22 HappyTraveler QA Scenarios ---');

  // Scenario 1: Family occupancy and room capacity (Sufficient)
  const hotelCap6: HotelRecord = {
    id: 'HT-TEST-CAP6',
    name: 'Cedar Vista Resort',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    rating: 4.8,
    review_count: 50,
    starting_price: 250,
    currency: 'USD',
    kids_club_age_range: '4-12',
    infant_care_status: 'Available',
    connecting_rooms_status: 'Available',
    image_url: 'https://example.com/cedar.jpg',
    room_setup: 'Family suite; synthetic capacity 6',
  };
  const intentCap6 = fallbackRuleBasedParser('Looking for a family resort in Orlando that can accommodate a family of 6', []);
  const evalCap6 = evaluateMandatoryRequirements(hotelCap6, intentCap6);
  assert('S1', '1. Family occupancy: party of 6 with documented capacity 6 yields PASS', evalCap6.capacityStatus === 'PASS' && evalCap6.overallQualified === true);

  // Scenario 2: Family occupancy and room capacity (Insufficient -> FAIL)
  const intentCap8 = fallbackRuleBasedParser('Resort in Orlando for a family of 8 guests', []);
  const evalCap8 = evaluateMandatoryRequirements(hotelCap6, intentCap8);
  assert('S1', '2. Family occupancy: party of 8 with documented capacity 6 yields FAIL', evalCap8.capacityStatus === 'FAIL' && evalCap8.overallQualified === false);

  // Scenario 3: Kids club age restrictions (Within range -> PASS)
  const intentKidsClubPass = fallbackRuleBasedParser('Orlando resort with kids club for my 7 year old child', []);
  const evalClubPass = evaluateMandatoryRequirements(hotelCap6, intentKidsClubPass);
  assert('S1', '3. Kids club: 7yo child inside verified 4-12 program yields PASS', evalClubPass.kidsClubStatus === 'PASS' && evalClubPass.overallQualified === true);

  // Scenario 4: Kids club age restrictions (Outside range -> FAIL)
  const intentKidsClubFail = fallbackRuleBasedParser('Orlando resort with kids club for our 2 year old child', []);
  const evalClubFail = evaluateMandatoryRequirements(hotelCap6, intentKidsClubFail);
  assert('S1', '4. Kids club: 2yo child outside 4-12 program yields FAIL', evalClubFail.kidsClubStatus === 'FAIL' && evalClubFail.overallQualified === false);

  // Scenario 5: Infant care (Supervised nursery / infant care -> PASS)
  const hotelInfantCare: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-INFANT',
    infant_care_status: 'Available (Licensed Daycare & Nursery for 0-2)',
  };
  const intentInfantCare = fallbackRuleBasedParser('Need an Orlando resort with supervised infant care nursery', []);
  const evalInfantCare = evaluateMandatoryRequirements(hotelInfantCare, intentInfantCare);
  assert('S1', '5. Infant care: verified licensed daycare yields PASS', evalInfantCare.infantCareStatus === 'PASS' && evalInfantCare.overallQualified === true);

  // Scenario 6: Babysitting vs infant care distinction
  const hotelBabysitOnly: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-BABYSIT',
    infant_care_status: 'Not available',
    baby_gear: 'Babysitting available on request with advance notice',
  };
  const intentBabysitOnly = fallbackRuleBasedParser('We need on-site babysitting for dinner date', []);
  const evalBabysitOnly = evaluateMandatoryRequirements(hotelBabysitOnly, intentBabysitOnly);
  assert('S1', '6. Babysitting distinction: babysitting requested passes while infant care is not required', evalBabysitOnly.babysittingStatus === 'PASS' && evalBabysitOnly.overallQualified === true);

  // Scenario 7: Guaranteed connecting rooms (Confirmed -> PASS)
  const hotelGuaranteedConn: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-CONN-G',
    connecting_rooms_status: 'Guaranteed 2 connecting rooms under family package',
  };
  const intentGuaranteedConn = fallbackRuleBasedParser('We must have guaranteed connecting rooms in Orlando', []);
  const evalGuaranteedConn = evaluateMandatoryRequirements(hotelGuaranteedConn, intentGuaranteedConn);
  assert('S1', '7. Guaranteed connecting rooms: confirmed package yields PASS', evalGuaranteedConn.connectingRoomsStatus === 'PASS' && evalGuaranteedConn.overallQualified === true);

  // Scenario 8: Guaranteed connecting rooms (Request-only -> FAIL)
  const hotelReqConn: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-CONN-REQ',
    connecting_rooms_status: 'Available on request upon arrival only; not guaranteed',
  };
  const evalReqConn = evaluateMandatoryRequirements(hotelReqConn, intentGuaranteedConn);
  assert('S1', '8. Guaranteed connecting rooms: request-only facility FAILS guaranteed requirement', evalReqConn.connectingRoomsStatus === 'FAIL' && evalReqConn.overallQualified === false);

  // Scenario 9: Kitchen requirements (Full kitchen required -> PASS)
  const hotelFullKitchen: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-KITCHEN-FULL',
    kitchen_type: 'Full kitchen with range, refrigerator, and dishwasher',
  };
  const intentFullKitchen = fallbackRuleBasedParser('Need a villa in Orlando with full kitchen only', []);
  const evalFullKitchen = evaluateMandatoryRequirements(hotelFullKitchen, intentFullKitchen);
  assert('S1', '9. Kitchen requirements: full kitchen satisfies full kitchen only requirement', evalFullKitchen.kitchenStatus === 'PASS' && evalFullKitchen.overallQualified === true);

  // Scenario 10: Kitchen requirements (Kitchenette / mini-fridge when Full Kitchen required -> FAIL)
  const hotelKitchenette: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-KITCHENETTE',
    kitchen_type: 'Kitchenette with mini-fridge and microwave',
  };
  const evalKitchenetteFail = evaluateMandatoryRequirements(hotelKitchenette, intentFullKitchen);
  assert('S1', '10. Kitchen requirements: kitchenette FAILS when full kitchen only is required', evalKitchenetteFail.kitchenStatus === 'FAIL' && evalKitchenetteFail.overallQualified === false);

  // Scenario 11: Laundry requirements (In-suite washer and dryer -> PASS)
  const hotelInSuiteLaundry: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-LAUNDRY-INSUITE',
    laundry_type: 'In-suite washer and dryer',
  };
  const intentInSuiteLaundry = fallbackRuleBasedParser('Orlando accommodation with in-suite washer and dryer', []);
  const evalInSuiteLaundry = evaluateMandatoryRequirements(hotelInSuiteLaundry, intentInSuiteLaundry);
  assert('S1', '11. Laundry requirements: in-suite washer/dryer yields PASS', evalInSuiteLaundry.laundryStatus === 'PASS' && evalInSuiteLaundry.overallQualified === true);

  // Scenario 12: Laundry requirements (Valet service when laundry required -> FAIL)
  const hotelValetLaundry: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-LAUNDRY-VALET',
    laundry_type: 'Laundry service (valet dry cleaning only)',
  };
  const intentLaundry = fallbackRuleBasedParser('Need guest laundry facilities in Orlando', []);
  const evalValetLaundry = evaluateMandatoryRequirements(hotelValetLaundry, intentLaundry);
  assert('S1', '12. Laundry requirements: valet laundry service FAILS guest laundry facilities requirement', evalValetLaundry.laundryStatus === 'FAIL' && evalValetLaundry.overallQualified === false);

  // Scenario 13: Wheelchair accessibility (ADA roll-in shower -> PASS)
  const hotelADA: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-ADA',
    accessibility: 'Accessible rooms available with roll-in shower and grab bars',
    room_setup: 'ADA 2-bedroom suite; synthetic capacity 6',
  };
  const intentADA = fallbackRuleBasedParser('Looking for an ADA accessible family room in Orlando with roll-in shower', []);
  const evalADA = evaluateMandatoryRequirements(hotelADA, intentADA);
  assert('S1', '13. Wheelchair accessibility: verified roll-in shower room yields PASS', evalADA.accessibleRoomStatus === 'PASS' && evalADA.overallQualified === true);

  // Scenario 14: Wheelchair accessibility (Elevator without step-free -> UNKNOWN for step-free)
  const hotelElevatorOnly: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-ELEVATOR',
    accessibility: 'Elevator access confirmed; step-free public routes unverified',
  };
  const intentStepFree = fallbackRuleBasedParser('Need step-free public areas in Orlando resort', []);
  const evalStepFree = evaluateMandatoryRequirements(hotelElevatorOnly, intentStepFree);
  assert('S1', '14. Wheelchair accessibility: elevator does NOT imply step-free (remains UNKNOWN)', evalStepFree.stepFreeStatus === 'UNKNOWN' && evalStepFree.overallQualified === false);

  // Scenario 15: Airport transportation and child car seats
  const hotelCarSeatsUnverified: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-CARSEAT-UNK',
    airport_transportation: 'Private airport shuttle arranged; car-seat availability not yet verified',
  };
  const intentCarSeat = fallbackRuleBasedParser('Need airport transportation with verified child car seats in Orlando', []);
  const evalCarSeat = evaluateMandatoryRequirements(hotelCarSeatsUnverified, intentCarSeat);
  assert('S1', '15. Airport car seats: unverified car-seat status returns UNKNOWN and cannot qualify', evalCarSeat.airportCarSeatStatus === 'UNKNOWN' && evalCarSeat.overallQualified === false);

  // Scenario 16: Dietary and allergy requirements
  const hotelAllergyUnverified: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-ALLERGY-UNK',
    dining_allergy_info: 'Children menus available; dietary/allergy specifics need confirmation',
  };
  const intentAllergy = fallbackRuleBasedParser('Our child has severe dairy allergies; need verified allergy dining in Orlando', []);
  const evalAllergy = evaluateMandatoryRequirements(hotelAllergyUnverified, intentAllergy);
  assert('S1', '16. Dietary & allergy: unconfirmed allergy dining returns UNKNOWN and cannot qualify', evalAllergy.dietaryAllergyStatus === 'UNKNOWN' && evalAllergy.overallQualified === false);

  // Scenario 17: Price limits (Within budget -> PASS)
  const hotelBudgetPass: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-PRICE-PASS',
    starting_price: 280,
  };
  const intentBudget = fallbackRuleBasedParser('Orlando family resort under $300 a night', []);
  const evalBudgetPass = evaluateMandatoryRequirements(hotelBudgetPass, intentBudget);
  assert('S1', '17. Price limits: starting price $280 <= budget $300 yields PASS', evalBudgetPass.budgetStatus === 'PASS' && evalBudgetPass.overallQualified === true);

  // Scenario 18: Price limits (Exceeded budget -> FAIL)
  const hotelBudgetFail: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-PRICE-FAIL',
    starting_price: 380,
  };
  const evalBudgetFail = evaluateMandatoryRequirements(hotelBudgetFail, intentBudget);
  assert('S1', '18. Price limits: starting price $380 > budget $300 yields FAIL', evalBudgetFail.budgetStatus === 'FAIL' && evalBudgetFail.overallQualified === false);

  // Scenario 19: Missing hotel records / unseeded destination
  const resultExotic = await runHappyTravelerEngine('Looking for family hotels on the Moon under $100');
  assert('S1', '19. Missing hotel records: uncataloged destination returns 0 recommended hotels', resultExotic.recommendedHotels.length === 0);

  // Scenario 20: Unknown mandatory information
  const hotelUnknownKitchen: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-UNK-KITCHEN',
    kitchen_type: 'Not yet verified',
  };
  const intentKitchen = fallbackRuleBasedParser('Looking for an Orlando suite with a kitchen', []);
  const evalUnknownKitchen = evaluateMandatoryRequirements(hotelUnknownKitchen, intentKitchen);
  assert('S1', '20. Unknown information: unverified mandatory kitchen returns UNKNOWN and fails qualification', evalUnknownKitchen.kitchenStatus === 'UNKNOWN' && evalUnknownKitchen.overallQualified === false);

  // Scenario 21: Multiple mandatory requirements (All satisfied -> PASS)
  const hotelMultiAllPass: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-MULTI-PASS',
    room_setup: 'Large 3-bedroom villa; synthetic capacity 8',
    kitchen_type: 'Full kitchen with all appliances',
    laundry_type: 'In-suite washer and dryer',
  };
  const intentMulti = fallbackRuleBasedParser('Villa in Orlando for family of 6 with full kitchen and in-suite laundry', []);
  const evalMultiAllPass = evaluateMandatoryRequirements(hotelMultiAllPass, intentMulti);
  assert('S1', '21. Multiple mandatory requirements: Capacity 8 + Full Kitchen + In-suite Laundry all PASS', evalMultiAllPass.overallQualified === true);

  // Scenario 22: Multiple mandatory requirements (One failing -> whole hotel FAILS)
  const hotelMultiOneFail: HotelRecord = {
    ...hotelMultiAllPass,
    id: 'HT-TEST-MULTI-ONE-FAIL',
    laundry_type: 'Valet laundry service only',
  };
  const evalMultiOneFail = evaluateMandatoryRequirements(hotelMultiOneFail, intentMulti);
  assert('S1', '22. Multiple mandatory requirements: 1 failed mandatory (laundry) disqualifies hotel completely', evalMultiOneFail.laundryStatus === 'FAIL' && evalMultiOneFail.overallQualified === false);

  // ===========================================================================
  // SECTION 2: MANDATORY NEGATIVE TESTS
  // ===========================================================================
  console.log('\n--- Section 2: Mandatory Negative Tests ---');

  // N1: System fails when hotel fails even one mandatory requirement
  assert(
    'N1',
    'System disqualifies hotel when 1 of 3 mandatory requirements fails',
    evalMultiOneFail.overallQualified === false
  );

  // N2: System fails when a mandatory attribute is unknown
  assert(
    'N2',
    'System disqualifies hotel when mandatory attribute is UNKNOWN',
    evalUnknownKitchen.overallQualified === false && evalUnknownKitchen.kitchenStatus === 'UNKNOWN'
  );

  // N3: Room capacity is insufficient
  assert(
    'N3',
    'System disqualifies hotel when room capacity is insufficient (capacity 6 < guests 8)',
    evalCap8.capacityStatus === 'FAIL' && evalCap8.overallQualified === false
  );

  // N4: Request-only facility is incorrectly presented as guaranteed
  assert(
    'N4',
    'Request-only facility FAILS when guaranteed is required',
    evalReqConn.connectingRoomsStatus === 'FAIL' && evalReqConn.overallQualified === false
  );

  // N5: Different facilities are treated as equivalent (Elevator != Step-free, Valet != Guest Laundry, Microwave != Full Kitchen)
  assert(
    'N5',
    'Elevator access does NOT satisfy step-free public areas requirement',
    evalStepFree.stepFreeStatus === 'UNKNOWN'
  );
  assert(
    'N5',
    'Valet laundry service does NOT satisfy guest laundry requirement',
    classifyLaundry('Laundry service (valet only)') === 'Laundry Service'
  );
  assert(
    'N5',
    'Microwave only does NOT satisfy full kitchen requirement',
    classifyKitchen('Microwave only; no kitchen') === 'Microwave Only'
  );

  // N6: AI invents a missing attribute -> caught by response validation
  const fakeAiReplyWithFullKitchen = 'Yay! Cedar Vista Resort is a fantastic match! It offers a full kitchen and private chef.';
  const validationN6 = validateGeneratedResponse(fakeAiReplyWithFullKitchen, [
    { ...hotelCap6, matchScore: 90, matchReasons: ['Clean pool'], evaluationDetail: evalCap6 } as RecommendedHotel
  ], intentFullKitchen);
  assert(
    'N6',
    'Response validator catches AI hallucinated full kitchen claim and rejects response',
    validationN6.isValid === false && validationN6.errors.some(e => e.includes('Fabricated kitchen'))
  );

  // N7: Hotel card displays unsupported information -> caught by card validator
  const cardWithBadData = {
    id: '',
    name: '',
    rating: 6.2, // invalid rating
    image_url: 'https://example.com/loews.jpg', // forbidden reused image
  };
  const cardValidation = validateHotelCardData(cardWithBadData);
  assert(
    'N7',
    'Hotel card validator rejects card with missing ID/name, invalid rating, and reused image',
    cardValidation.isValid === false && cardValidation.validationErrors.length > 0
  );

  // ===========================================================================
  // SECTION 3: NO-MATCH TESTS
  // ===========================================================================
  console.log('\n--- Section 3: No-Match Tests ---');

  // Seed benchmark hotels into registry for deterministic offline/CI evaluation
  syncUploadedHotels([
    {
      id: 'HT-2003',
      name: 'Suntrail Orlando Hotel 03',
      destination: 'Orlando, FL',
      location: 'Orlando, FL',
      category: 'Hotel',
      rating: 4.6,
      review_count: 100,
      starting_price: 260,
      kids_club_age_range: '4-12',
      infant_care_status: 'Available',
      connecting_rooms_status: 'Connecting rooms on request only upon check-in; subject to availability',
      room_setup: 'Standard double; synthetic capacity 4',
      kitchen_type: 'Full kitchen in suites only',
      laundry_type: 'Shared guest laundry',
      status: 'Active',
      isSynthetic: true,
    },
    {
      id: 'HT-2011',
      name: 'Suntrail San Diego Residence 01',
      destination: 'San Diego, CA',
      location: 'San Diego',
      category: 'Hotel',
      rating: 4.5,
      review_count: 0,
      starting_price: 220,
      kids_club_age_range: '4-12',
      infant_care_status: 'Available',
      connecting_rooms_status: 'Available',
      image_url: '',
      room_setup: 'One-bedroom suite; synthetic capacity 5',
      kitchen_type: 'No kitchen (synthetic test value)',
      laundry_type: 'Shared guest laundry (synthetic test value)',
      status: 'Active',
      isSynthetic: true,
    },
    {
      id: 'HT-2014',
      name: 'Northstar San Diego Hotel 04',
      destination: 'San Diego, CA',
      location: 'San Diego',
      category: 'Hotel',
      rating: 4.7,
      review_count: 0,
      starting_price: 250,
      kids_club_age_range: '4-12',
      infant_care_status: 'Available',
      connecting_rooms_status: 'Available',
      image_url: '',
      room_setup: 'Family suite; synthetic capacity 4; 1 king + sofa bed',
      kitchen_type: 'Full kitchen in selected suites (synthetic test value)',
      laundry_type: 'Laundry service; fees and hours not verified',
      status: 'Active',
      isSynthetic: true,
    },
    {
      id: 'HT-2015',
      name: 'Palm Haven San Diego Beach Resort 05',
      destination: 'San Diego, CA',
      location: 'Mission Beach',
      category: 'Resort',
      rating: 4.7,
      review_count: 0,
      starting_price: 250,
      kids_club_age_range: '4-12',
      infant_care_status: 'Available',
      connecting_rooms_status: 'Available',
      image_url: '',
      room_setup: 'Two-bedroom family unit; synthetic capacity 6',
      kitchen_type: 'Kitchenette with mini-fridge and microwave (synthetic test value)',
      laundry_type: 'In-suite washer and dryer (synthetic test value)',
      official_source_url: 'https://example.com/palm-haven',
      last_verified_at: '2026-11-01',
      status: 'Active',
      isSynthetic: true,
    },
    {
      id: 'HT-2048',
      name: 'Maple Grove Honolulu Family Resort 03',
      destination: 'Honolulu, HI',
      location: 'Honolulu',
      category: 'Resort',
      rating: 4.8,
      review_count: 0,
      starting_price: 320,
      room_setup: 'Three-bedroom suite; synthetic capacity 6',
      kitchen_type: 'Full kitchen',
      laundry_type: 'In-suite washer and dryer',
      status: 'Active',
      isSynthetic: true,
      verification_status: 'NOT VERIFIED — SYNTHETIC TEST DATA',
    },
  ]);

  // M1: When no hotel satisfies all mandatory requirements, 0 recommendations returned
  const noMatchResult = await runHappyTravelerEngine('Find hotels in San Diego accommodating 6 people with a full kitchen only and in-suite laundry');
  assert(
    'M1',
    'Zero eligible recommendations returned when no hotel satisfies all mandatory criteria',
    noMatchResult.recommendedHotels.length === 0,
    `Received: ${noMatchResult.recommendedHotels.length}`
  );

  // M2: Response explains why candidates were excluded using database-backed reasons
  assert(
    'M2',
    'No-match reply explains candidate exclusions using database-backed criteria',
    noMatchResult.reply.length > 20 &&
    (noMatchResult.reply.includes('database') || noMatchResult.reply.includes('catalog')) &&
    (noMatchResult.reply.includes('mandatory') || noMatchResult.reply.includes('requirement'))
  );

  // M3: Exactly 1 hotel qualifies in San Diego for family of 6 with kitchen & laundry (No padding to 3)
  const sanDiegoResult = await runHappyTravelerEngine('Find hotels in San Diego, California, that can accommodate a family of 6 and offer a kitchen and laundry facilities.');
  assert(
    'M3',
    'System returns exactly 1 qualifying hotel for San Diego (No padding to 3)',
    sanDiegoResult.recommendedHotels.length === 1 && sanDiegoResult.recommendedHotels[0].id === 'HT-2015',
    `Count: ${sanDiegoResult.recommendedHotels.length}`
  );

  // M4: Shows every known failed requirement, not just unknown requirements
  assert(
    'M4',
    'Potential candidate breakdown shows known failed requirements (e.g. kitchen or laundry failure)',
    noMatchResult.reply.includes('fails requested') || noMatchResult.reply.includes('lacks requested')
  );

  // M5: Shows room capacity and flags insufficient occupancy
  assert(
    'M5',
    'Potential candidate breakdown shows room capacity and flags insufficient occupancy',
    noMatchResult.reply.includes('Room capacity:') && noMatchResult.reply.includes('insufficient occupancy:')
  );

  // M6: Distinguishes request-only facilities from confirmed availability
  const orlandoNoMatch = await runHappyTravelerEngine('Hotels in Orlando with guaranteed connecting rooms and full kitchen only for family of 8');
  assert(
    'M6',
    'Distinguishes request-only facilities from confirmed availability',
    (noMatchResult.reply.includes('(confirmed)') || orlandoNoMatch.reply.includes('(confirmed)')) &&
    (orlandoNoMatch.reply.includes('request only') || orlandoNoMatch.reply.includes('request-only'))
  );

  // M7: Includes known facilities that pass, but does not treat them as proof that other requirements pass
  assert(
    'M7',
    'Includes known passing facilities with disclaimer that they do not substitute for failed requirements',
    noMatchResult.reply.includes('Known passing facilities:') &&
    noMatchResult.reply.includes('does not confirm or substitute for the missing or failed requirements')
  );

  // M8: Explains exactly why each candidate is excluded
  assert(
    'M8',
    'Explains exactly why each candidate is excluded with database-backed reason',
    noMatchResult.reply.includes('Exclusion reason: Excluded because')
  );

  // ===========================================================================
  // SECTION 4: RESPONSE VALIDATION TESTS
  // ===========================================================================
  console.log('\n--- Section 4: Response Validation Tests ---');

  // R1: Blocks recommendation when 0 hotels qualify
  const badNoMatchReply = "Here is why Grand Hotel is a fantastic match for your family!";
  const valR1 = validateGeneratedResponse(badNoMatchReply, [], intentCap6);
  assert(
    'R1',
    'Blocks recommendation claims when zero hotels qualify and returns safe no-match message',
    valR1.isValid === false && !valR1.sanitizedReply.includes('fantastic match')
  );

  // R2: Blocks inflated capacity claims
  const inflatedCapReply = "Yay! Cedar Vista Resort is a fantastic match! It easily sleeps 12 guests in comfort.";
  const valR2 = validateGeneratedResponse(inflatedCapReply, [
    { ...hotelCap6, matchScore: 90, matchReasons: ['Clean pool'], evaluationDetail: evalCap6 } as RecommendedHotel
  ], intentCap6);
  assert(
    'R2',
    'Blocks inflated capacity claim (sleeps 12 > documented 6) and sanitizes reply',
    valR2.isValid === false && valR2.errors.some(e => e.includes('Fabricated capacity'))
  );

  // R3: Blocks fabricated guaranteed connecting rooms claim
  const fakeGuaranteedReply = "Cedar Vista Resort offers guaranteed connecting rooms for your family.";
  const valR3 = validateGeneratedResponse(fakeGuaranteedReply, [
    { ...hotelReqConn, matchScore: 90, matchReasons: [], evaluationDetail: evalReqConn } as unknown as RecommendedHotel
  ], intentGuaranteedConn);
  assert(
    'R3',
    'Blocks fabricated guaranteed connecting rooms claim when hotel only offers request-only',
    valR3.isValid === false && valR3.errors.some(e => e.includes('Fabricated guarantee'))
  );

  // R4: Blocks price violations
  const valR4 = validateGeneratedResponse("Great match for your family!", [
    { ...hotelBudgetFail, matchScore: 90, matchReasons: [], evaluationDetail: evalBudgetFail } as unknown as RecommendedHotel
  ], intentBudget);
  assert(
    'R4',
    'Blocks recommended hotel when starting price exceeds budget limit',
    valR4.isValid === false && valR4.errors.some(e => e.includes('Price limit violated'))
  );

  // R5: Every recommendation traceable to its database record and source
  const topSanDiego = sanDiegoResult.recommendedHotels[0];
  assert(
    'R5',
    'Top recommended hotel is traceable to database record and source URL',
    Boolean(topSanDiego?.id) && Boolean(topSanDiego?.evaluationDetail?.evidenceVerification)
  );

  // ===========================================================================
  // SECTION 5: REGRESSION PROTECTION
  // ===========================================================================
  console.log('\n--- Section 5: Regression Protection ---');

  // REG1: Zero mock/demo IDs (HT-0001..HT-0004) anywhere
  const mockCheck = await runHappyTravelerEngine('Show me family resorts in Orlando with pools');
  assert(
    'REG1',
    'Zero hardcoded mock hotels (HT-0001..HT-0004) returned in recommendations',
    !mockCheck.recommendedHotels.some(h => ['HT-0001', 'HT-0002', 'HT-0003', 'HT-0004'].includes(h.id))
  );

  // REG2: Reviews must strictly reflect genuine numbers (never 1,250 or 2,400 default)
  assert(
    'REG2',
    'Zero auto-generated reviews (> 1000) on active catalog hotels without verified source',
    !mockCheck.recommendedHotels.some(h => (h.review_count || 0) > 1000)
  );

  // REG3: Multilingual Bengali intent and reply regression protection
  const bengaliResult = await runHappyTravelerEngine('আমাদের ২ বছর ও ৭ বছরের বাচ্চা নিয়ে অরল্যান্ডো যেতে চাই, বাজেট ৪০০ ডলার');
  assert(
    'REG3',
    'Bengali query generates Bengali reply and Bengali follow-up suggestions',
    /[\u0980-\u09FF]/.test(bengaliResult.reply) &&
    bengaliResult.followUpSuggestions.length > 0 &&
    /[\u0980-\u09FF]/.test(bengaliResult.followUpSuggestions[0])
  );

  // REG4: Unicode en-dash (\u2013) age range matching regression protection
  const enDashIntent = fallbackRuleBasedParser('Orlando resort suitable for an 8 year old that has verified age 4-12 program', []);
  const enDashHotel: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-ENDASH',
    kids_club_age_range: 'Ages 4\u201312 years',
  };
  const evalEnDash = evaluateHotelRAG(enDashHotel, enDashIntent);
  assert(
    'REG4',
    'Unicode en-dash (4\u201312) in kids club age range matches 8yo child',
    evalEnDash.criteria.kidsClubMatch === true && evalEnDash.matchScore >= 80
  );

  // REG5: Unseeded destination zero-hallucination regression protection
  const unseededResult = await runHappyTravelerEngine('Looking for a family resort in Reykjavik, Iceland for a family of 4 under $350');
  assert(
    'REG5',
    'Reykjavik query under $350 returns 0 recommended hotels for uncataloged destination',
    unseededResult.recommendedHotels.length === 0
  );

  // ===========================================================================
  // SECTION 6: QA 5 REQUIRED IMPROVEMENTS
  // ===========================================================================
  console.log('\n--- Section 6: QA 5 Required Improvements ---');

  // QA5-1: Interpret "ideally", "preferably", and "would be nice" as preferences, not mandatory requirements
  const prefIntent1 = fallbackRuleBasedParser('Looking for a family resort in Honolulu for a family of 6. Ideally with laundry', []);
  assert(
    'QA5-1a',
    '"ideally with laundry" parsed as preference requirement (not mandatory)',
    prefIntent1.preferenceRequirements?.includes('laundry') === true &&
    prefIntent1.mandatoryRequirements?.includes('laundry') === false &&
    prefIntent1.mandatoryRequirements?.includes('occupancy') === true
  );

  const prefIntent2 = fallbackRuleBasedParser('Resort in Orlando for 4 guests, preferably with full kitchen and a pool would be nice', []);
  assert(
    'QA5-1b',
    '"preferably with full kitchen" and "pool would be nice" parsed as preferences',
    prefIntent2.preferenceRequirements?.includes('full_kitchen') === true &&
    prefIntent2.preferenceRequirements?.includes('pool') === true &&
    prefIntent2.mandatoryRequirements?.includes('full_kitchen') === false &&
    prefIntent2.mandatoryRequirements?.includes('pool') === false
  );

  const mandatoryIntent = fallbackRuleBasedParser('Must strictly have guaranteed connecting rooms and in-suite laundry in Orlando', []);
  assert(
    'QA5-1c',
    '"strictly have guaranteed connecting rooms" remains mandatory requirement',
    mandatoryIntent.mandatoryRequirements?.includes('guaranteed_connecting_rooms') === true &&
    mandatoryIntent.mandatoryRequirements?.includes('in_suite_laundry') === true
  );

  // QA5-2: Ask clarification when the distinction between mandatory requirements and preferences is unclear
  const ambiguousQuery = 'Thinking of a full kitchen for our family trip to Orlando for 4';
  const ambiguousIntent = fallbackRuleBasedParser(ambiguousQuery, []);
  assert(
    'QA5-2a',
    'Ambiguous modal phrasing ("thinking of a full kitchen") triggers isClarificationNeeded',
    ambiguousIntent.isClarificationNeeded === true &&
    Boolean(ambiguousIntent.clarificationPrompt) &&
    ambiguousIntent.clarificationPrompt!.includes('full kitchen')
  );

  const ambiguousEngineResult = await runHappyTravelerEngine('Thinking of a full kitchen for our family trip to Orlando for 4');
  assert(
    'QA5-2b',
    'Ambiguous request generates clarification follow-up suggestions',
    ambiguousEngineResult.followUpSuggestions.includes('Yes, this is a strict requirement') &&
    ambiguousEngineResult.followUpSuggestions.includes("No, it's just a preference")
  );

  // QA5-3: Do not reject a hotel solely because a preferred facility is unknown
  const hotelUnknownPref: HotelRecord = {
    ...hotelCap6,
    id: 'HT-TEST-PREF-UNKNOWN',
    laundry_type: 'Unknown or not verified in database',
  };
  const evalPrefUnknown = evaluateMandatoryRequirements(hotelUnknownPref, prefIntent1);
  assert(
    'QA5-3',
    'Hotel with unknown preferred facility is NOT rejected (overallQualified remains true)',
    evalPrefUnknown.overallQualified === true && evalPrefUnknown.capacityStatus === 'PASS'
  );

  // QA5-4: Include all relevant database candidates, including Maple Grove Honolulu Family Resort 03 (HT-2048)
  const honoluluResult = await runHappyTravelerEngine('Looking for a family resort in Honolulu for a family of 6. Ideally with laundry');
  const hasMapleGrove = honoluluResult.recommendedHotels.some(h => h.id === 'HT-2048');
  assert(
    'QA5-4',
    'Includes relevant database candidate Maple Grove Honolulu Family Resort 03 (HT-2048)',
    hasMapleGrove === true
  );

  // QA5-5: Do not introduce unrelated information such as infant care, connecting rooms, or budget when user did not request them
  const replyHonolulu = honoluluResult.reply.toLowerCase();
  const mentionsUnrelatedInfant = /\b(infant\s*care|babysitt|nursery|daycare)\b/i.test(replyHonolulu);
  const mentionsUnrelatedConnecting = /\b(connecting\s*rooms?)\b/i.test(replyHonolulu);
  const mentionsUnrelatedBudget = /\b(within\s+your\s+budget|starting\s+price:\s*\$|budget\s*cap)\b/i.test(replyHonolulu);
  assert(
    'QA5-5',
    'Does not introduce unrelated information (infant care, connecting rooms, budget) when unrequested',
    !mentionsUnrelatedInfant && !mentionsUnrelatedConnecting && !mentionsUnrelatedBudget
  );

  // QA5-6: Distinguish accessible room availability from confirmed room-level accessibility
  const hotelGeneralAcc: HotelRecord = {
    ...hotelCap6,
    id: 'HT-ACC-GENERAL',
    accessibility: 'Accessible rooms available; elevator access in main building',
  };
  const hotelConfirmedAcc: HotelRecord = {
    ...hotelCap6,
    id: 'HT-ACC-CONFIRMED',
    accessibility: 'Accessible rooms available; roll-in shower and grab bars confirmed in designated units',
  };
  const intentAccRoom = fallbackRuleBasedParser('Need confirmed room-level accessibility with roll-in shower', []);
  const evalGen = evaluateMandatoryRequirements(hotelGeneralAcc, intentAccRoom);
  const evalConf = evaluateMandatoryRequirements(hotelConfirmedAcc, intentAccRoom);
  assert(
    'QA5-6',
    'Distinguishes general accessible room availability from confirmed room-level accessibility',
    evalGen.confirmedRoomLevelAccessibilityStatus !== 'PASS' &&
    evalConf.confirmedRoomLevelAccessibilityStatus === 'PASS'
  );

  // QA5-7: Never label synthetic test records as verified real-world properties
  const syntheticRecord = honoluluResult.recommendedHotels.find(h => h.id === 'HT-2048');
  const syntheticReply = honoluluResult.reply;
  assert(
    'QA5-7a',
    'Synthetic hotel record is flagged as isSynthetic and verification_status is NOT VERIFIED — SYNTHETIC TEST DATA',
    Boolean(syntheticRecord?.isSynthetic) &&
    syntheticRecord?.verification_status === 'NOT VERIFIED — SYNTHETIC TEST DATA'
  );

  assert(
    'QA5-7b',
    'Synthetic record is never labeled as a verified real-world property in reply',
    syntheticReply.includes('NOT VERIFIED — SYNTHETIC TEST DATA') &&
    syntheticReply.includes('not a verified real-world property') &&
    !syntheticReply.includes('is a verified match for your family')
  );

  // ===========================================================================
  // SUMMARY
  // ===========================================================================
  console.log('\n================================================================');
  console.log(`  QA & Regression Suite Execution Summary`);
  console.log(`  Total: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
  console.log(`  Pass Rate: ${Math.round((passedTests / totalTests) * 100)}%`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    console.error('Failed test details:');
    failures.forEach(f => console.error(` - [${f.section}] ${f.desc} (${f.reason || 'Assertion failed'})`));
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('Fatal test runner exception:', err);
  process.exit(1);
});
