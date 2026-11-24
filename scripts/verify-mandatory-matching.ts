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
// Allow synthetic test records exclusively for this benchmark test suite
process.env.HAPPYTRAVELER_ALLOW_SYNTHETIC_TEST_DATA = 'true';

import { runHappyTravelerEngine, rankHotelsForFamily, fetchHotelsFromDatabase, syncUploadedHotels } from '../lib/engine/decision-engine';
import {
  classifyKitchen,
  classifyLaundry,
  parseCapacity,
  parseRoomCapacities,
  evaluateMandatoryRequirements,
  isSyntheticHotel
} from '../lib/engine/rag-engine';
import { fallbackRuleBasedParser } from '../lib/engine/openai';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';

async function runRegressionSuite() {
  console.log('================================================================');
  console.log('  HappyTraveler Mandatory Requirement Matching & Accuracy Suite  ');
  console.log('================================================================\n');

  let totalTests = 0;
  let passedTests = 0;

  function assert(desc: string, condition: boolean, extraInfo?: string) {
    totalTests++;
    if (condition) {
      passedTests++;
      console.log(`  [PASS] ${desc}`);
    } else {
      console.error(`  [FAIL] ${desc}`);
      if (extraInfo) console.error(`         Note: ${extraInfo}`);
    }
  }

  // ---------------------------------------------------------------------------
  // SCENARIO 1: The Benchmark San Diego Query
  // "Find hotels in San Diego, California, that can accommodate a family of 6 and offer a kitchen and laundry facilities."
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 1: San Diego Benchmark Query (Family of 6, Kitchen, Laundry) ---');

  // Seed benchmark hotels into registry for deterministic offline/CI evaluation
  syncUploadedHotels([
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
      id: 'HT-2012',
      name: 'Oceanview San Diego Inn 02',
      destination: 'San Diego, CA',
      location: 'San Diego',
      category: 'Hotel',
      rating: 4.2,
      review_count: 0,
      starting_price: 180,
      kids_club_age_range: '4-12',
      infant_care_status: 'Available',
      connecting_rooms_status: 'Available',
      image_url: '',
      room_setup: 'Standard room; synthetic capacity 2',
      kitchen_type: 'Unknown',
      laundry_type: 'No laundry facilities',
      status: 'Active',
      isSynthetic: true,
    },
    {
      id: 'HT-2013',
      name: 'Bayside San Diego Suites 03',
      destination: 'San Diego, CA',
      location: 'San Diego',
      category: 'Hotel',
      rating: 4.3,
      review_count: 0,
      starting_price: 210,
      kids_club_age_range: '4-12',
      infant_care_status: 'Available',
      connecting_rooms_status: 'Available',
      image_url: '',
      room_setup: 'Double suite; synthetic capacity 4',
      kitchen_type: 'Mini-fridge only',
      laundry_type: 'Unknown',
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
      status: 'Active',
      isSynthetic: true,
    },
  ]);

  const benchmarkPrompt = 'Find hotels in San Diego, California, that can accommodate a family of 6 and offer a kitchen and laundry facilities.';
  const benchmarkResult = await runHappyTravelerEngine(benchmarkPrompt);

  assert(
    'Intent parser detects destination San Diego, CA',
    benchmarkResult.parsedIntent.destination?.toLowerCase().includes('san diego') === true,
    `Parsed: ${benchmarkResult.parsedIntent.destination}`
  );

  assert(
    'Intent parser calculates minRoomCapacity = 6',
    benchmarkResult.parsedIntent.minRoomCapacity === 6 || benchmarkResult.parsedIntent.totalGuests === 6,
    `minRoomCapacity: ${benchmarkResult.parsedIntent.minRoomCapacity}, totalGuests: ${benchmarkResult.parsedIntent.totalGuests}`
  );

  assert(
    'Intent parser sets requiresKitchen = true and requiresLaundry = true',
    benchmarkResult.parsedIntent.requiresKitchen === true && benchmarkResult.parsedIntent.requiresLaundry === true
  );

  assert(
    'Exactly 1 hotel qualifies in San Diego (No padding to 3)',
    benchmarkResult.recommendedHotels.length === 1,
    `Returned ${benchmarkResult.recommendedHotels.length} hotels`
  );

  const topSanDiego = benchmarkResult.recommendedHotels[0];
  assert(
    'Qualifying hotel is strictly HT-2015 Palm Haven San Diego Beach Resort 05',
    topSanDiego?.id === 'HT-2015',
    `Received: ${topSanDiego?.id} - ${topSanDiego?.name}`
  );

  assert(
    'HT-2014 Northstar San Diego Hotel 04 is excluded (capacity 4 < 6, laundry service only)',
    !benchmarkResult.recommendedHotels.some(h => h.id === 'HT-2014')
  );

  assert(
    'HT-2011 Suntrail San Diego Residence 01 is excluded (capacity 5 < 6, no kitchen)',
    !benchmarkResult.recommendedHotels.some(h => h.id === 'HT-2011')
  );

  assert(
    'HT-2012 and HT-2013 are excluded',
    !benchmarkResult.recommendedHotels.some(h => h.id === 'HT-2012' || h.id === 'HT-2013')
  );

  assert(
    'HT-2015 has isSynthetic = true',
    topSanDiego?.isSynthetic === true
  );

  assert(
    'HT-2015 evaluationDetail shows overallQualified = true and correct breakdown',
    topSanDiego?.evaluationDetail?.overallQualified === true &&
    topSanDiego?.evaluationDetail?.capacityStatus === 'PASS' &&
    topSanDiego?.evaluationDetail?.kitchenStatus === 'PASS' &&
    topSanDiego?.evaluationDetail?.laundryStatus === 'PASS'
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 2: Family of 4 with kitchen and laundry in San Diego
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 2: Family of 4 with Kitchen & Laundry in San Diego ---');
  const familyOf4Prompt = 'Find family hotels in San Diego for 2 adults and 2 children with a kitchen and guest laundry facilities.';
  const resFamily4 = await runHappyTravelerEngine(familyOf4Prompt);

  assert(
    'HT-2015 qualifies for family of 4',
    resFamily4.recommendedHotels.some(h => h.id === 'HT-2015')
  );

  assert(
    'HT-2014 is STILL excluded for family of 4 due to laundry service only',
    !resFamily4.recommendedHotels.some(h => h.id === 'HT-2014'),
    'HT-2014 must not pass laundry facilities requirement because it only offers valet laundry service'
  );

  assert(
    'HT-2011 is STILL excluded for family of 4 due to no kitchen',
    !resFamily4.recommendedHotels.some(h => h.id === 'HT-2011')
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 3: Family of 6 requiring Full Kitchen ONLY in San Diego
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 3: Family of 6 requiring Full Kitchen ONLY ---');
  const fullKitchenPrompt = 'Find hotels in San Diego accommodating a family of 6 that have a full kitchen only (no kitchenettes).';
  const resFullKitchen = await runHappyTravelerEngine(fullKitchenPrompt);

  assert(
    'Zero hotels qualify when Full Kitchen only is required for family of 6',
    resFullKitchen.recommendedHotels.length === 0,
    `HT-2015 has kitchenette so it must fail; HT-2014 has full kitchen but only accommodates 4. Found: ${resFullKitchen.recommendedHotels.length}`
  );

  assert(
    'Engine response provides clear explanation when 0 hotels qualify',
    resFullKitchen.reply.length > 20 && !resFullKitchen.reply.includes('undefined')
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 4: Family of 6 requiring In-Suite Laundry
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 4: Family of 6 requiring In-Suite Laundry ---');
  const inSuitePrompt = 'Hotels in San Diego for 6 people with in-suite washer and dryer and kitchenette.';
  const resInSuite = await runHappyTravelerEngine(inSuitePrompt);

  assert(
    'HT-2015 qualifies for in-suite laundry (it has in-suite washer and dryer)',
    resInSuite.recommendedHotels.length === 1 && resInSuite.recommendedHotels[0].id === 'HT-2015'
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 5: Deterministic Unit Tests for Capacity Parser
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 5: Room Capacity Validation (No Bedroom Assumptions) ---');
  assert('Extracts "synthetic capacity 6" -> 6', parseCapacity('Two-bedroom family unit; synthetic capacity 6') === 6);
  assert('Extracts "synthetic capacity 4" -> 4', parseCapacity('Family suite; synthetic capacity 4; 1 king + sofa bed') === 4);
  assert('Extracts "sleeps up to 8" -> 8', parseCapacity('Presidential suite; sleeps up to 8 guests') === 8);
  assert('Extracts "max occupancy: 5" -> 5', parseCapacity('Deluxe villa, max occupancy: 5') === 5);
  assert('Does NOT assume 6 for two-bedroom without capacity', parseCapacity('Two-bedroom luxury oceanfront suite') === null);
  assert('Does NOT assume capacity from description', parseCapacity('Spacious suite with king bed and pullout couch') === null);

  // ---------------------------------------------------------------------------
  // SCENARIO 6: Deterministic Kitchen Classification
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 6: Kitchen Classification ---');
  assert(
    'HT-2015 classified as Kitchenette',
    classifyKitchen('Kitchenette with mini-fridge and microwave (synthetic test value)') === 'Kitchenette'
  );
  assert(
    'HT-2014 classified as Full Kitchen',
    classifyKitchen('Full kitchen in selected suites (synthetic test value)') === 'Full Kitchen'
  );
  assert(
    'HT-2011 classified as No Kitchen',
    classifyKitchen('Not available in standard rooms; suite details vary') === 'No Kitchen'
  );
  assert(
    'HT-2012 classified as Unknown',
    classifyKitchen('Not yet verified') === 'Unknown'
  );
  assert(
    'HT-2013 classified as Mini-fridge Only',
    classifyKitchen('Shared kitchenette not applicable; in-room mini-fridge only') === 'Mini-fridge Only'
  );
  assert(
    'Microwave only classification',
    classifyKitchen('Microwave only; no stove or cooking facilities') === 'Microwave Only'
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 7: Deterministic Laundry Classification
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 7: Laundry Classification ---');
  assert(
    'HT-2015 classified as In-Suite Washer and Dryer',
    classifyLaundry('In-suite washer and dryer (synthetic test value)') === 'In-Suite Washer and Dryer'
  );
  assert(
    'HT-2014 classified as Laundry Service',
    classifyLaundry('Laundry service; fees and hours not verified') === 'Laundry Service'
  );
  assert(
    'HT-2011 classified as Shared Guest Laundry',
    classifyLaundry('Guest laundry room (synthetic test value)') === 'Shared Guest Laundry'
  );
  assert(
    'HT-2012 classified as No Laundry Facilities',
    classifyLaundry('Not available in standard rooms') === 'No Laundry Facilities'
  );
  assert(
    'HT-2013 classified as Unknown',
    classifyLaundry('Not yet verified') === 'Unknown'
  );

  // ---------------------------------------------------------------------------
  // SCENARIO 8: Mandatory Requirement Evaluation Unit Matrix
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 8: Mandatory Requirements Evaluation Matrix ---');
  const mockIntent: ParsedTripIntent = {
    destination: 'San Diego, CA',
    maxBudgetPerNight: null,
    minRating: null,
    kidsAges: [4, 6, 8, 10],
    adultsCount: 2,
    childrenCount: 4,
    totalGuests: 6,
    minRoomCapacity: 6,
    hasMandatoryCapacity: true,
    requiresInfantCare: false,
    requiresConnectingRooms: false,
    requiresKitchen: true,
    requiresKitchenetteOrFull: true,
    requiresLaundry: true,
    preferredCategory: 'Resort',
    keyAmenities: ['Pool'],
    summaryOfIntent: 'Test family of 6'
  };

  const eval2015 = evaluateMandatoryRequirements({
    id: 'HT-2015',
    name: 'Palm Haven',
    destination: 'San Diego, CA',
    location: 'San Diego',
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
    laundry_type: 'In-suite washer and dryer (synthetic test value)'
  }, mockIntent);

  assert('HT-2015 evaluation: capacityStatus = PASS', eval2015.capacityStatus === 'PASS');
  assert('HT-2015 evaluation: kitchenStatus = PASS', eval2015.kitchenStatus === 'PASS');
  assert('HT-2015 evaluation: laundryStatus = PASS', eval2015.laundryStatus === 'PASS');
  assert('HT-2015 evaluation: overallQualified = true', eval2015.overallQualified === true);

  const eval2014 = evaluateMandatoryRequirements({
    id: 'HT-2014',
    name: 'Northstar',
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
    laundry_type: 'Laundry service; fees and hours not verified'
  }, mockIntent);

  assert('HT-2014 evaluation: capacityStatus = FAIL', eval2014.capacityStatus === 'FAIL');
  assert('HT-2014 evaluation: laundryStatus = FAIL (valet service != facility)', eval2014.laundryStatus === 'FAIL');
  assert('HT-2014 evaluation: overallQualified = false', eval2014.overallQualified === false);

  const eval2011 = evaluateMandatoryRequirements({
    id: 'HT-2011',
    name: 'Suntrail',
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
    room_setup: 'Two rooms; synthetic capacity 5; room configuration varies',
    kitchen_type: 'Not available in standard rooms; suite details vary',
    laundry_type: 'Guest laundry room (synthetic test value)'
  }, mockIntent);

  assert('HT-2011 evaluation: capacityStatus = FAIL', eval2011.capacityStatus === 'FAIL');
  assert('HT-2011 evaluation: kitchenStatus = FAIL', eval2011.kitchenStatus === 'FAIL');
  assert('HT-2011 evaluation: overallQualified = false', eval2011.overallQualified === false);

  // ---------------------------------------------------------------------------
  // SCENARIO 9: Unknown Mandatory Fields Must Never Qualify as PASS
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 9: Unknown Mandatory Requirement Handling ---');
  const evalUnknown = evaluateMandatoryRequirements({
    id: 'HT-UNKNOWN',
    name: 'Unknown Hotel',
    destination: 'San Diego, CA',
    location: 'San Diego',
    category: 'Hotel',
    rating: 4.5,
    review_count: 0,
    starting_price: 200,
    kids_club_age_range: '4-12',
    infant_care_status: 'Available',
    connecting_rooms_status: 'Available',
    image_url: '',
    room_setup: 'Two-bedroom suite; details unverified',
    kitchen_type: 'Not yet verified',
    laundry_type: 'Not yet verified'
  }, mockIntent);

  assert('Unknown capacity evaluated as UNKNOWN', evalUnknown.capacityStatus === 'UNKNOWN');
  assert('Unknown kitchen evaluated as UNKNOWN', evalUnknown.kitchenStatus === 'UNKNOWN');
  assert('Unknown laundry evaluated as UNKNOWN', evalUnknown.laundryStatus === 'UNKNOWN');
  assert('UNKNOWN must NEVER qualify as PASS (overallQualified = false)', evalUnknown.overallQualified === false);

  // Regression: occupancy must remain a hard gate even if the extracted mandatory list is incomplete.
  const evalCapacityWithIncompleteList = evaluateMandatoryRequirements({
    id: 'HT-CAPACITY-LIST-GAP',
    name: 'Capacity List Gap Hotel',
    destination: 'San Diego, CA',
    location: 'San Diego',
    category: 'Hotel',
    rating: 4.5,
    review_count: 0,
    starting_price: 200,
    image_url: '',
    room_setup: 'Family suite; capacity 4',
    kitchen_type: 'Full kitchen',
    laundry_type: 'Guest laundry room'
  }, { ...mockIntent, mandatoryRequirements: ['kitchen'] });
  assert('Mandatory capacity cannot be bypassed by an incomplete mandatoryRequirements list',
    evalCapacityWithIncompleteList.capacityStatus === 'FAIL' && evalCapacityWithIncompleteList.overallQualified === false);

  const evalConflictingCapacity = evaluateMandatoryRequirements({
    id: 'HT-CAPACITY-CONFLICT',
    name: 'Conflicting Capacity Hotel',
    destination: 'San Diego, CA',
    location: 'San Diego',
    category: 'Hotel',
    rating: 4.5,
    review_count: 0,
    starting_price: 200,
    image_url: '',
    room_setup: 'Family suite; capacity 8; conflicting sources disagree about occupancy',
    kitchen_type: 'Full kitchen',
    laundry_type: 'Guest laundry room'
  }, mockIntent);
  assert('Conflicting capacity sources are marked CONFLICT and cannot qualify',
    evalConflictingCapacity.capacityStatus === 'CONFLICT' && evalConflictingCapacity.overallQualified === false);

  const multiRoomCapacities = parseRoomCapacities('Standard room sleeps 2; Family suite sleeps 6; Villa sleeps 8');
  assert('Multiple documented room configurations are parsed independently',
    multiRoomCapacities.roomTypes.length === 3 && multiRoomCapacities.roomTypes[0].capacity === 2 &&
    multiRoomCapacities.roomTypes[1].capacity === 6 && multiRoomCapacities.roomTypes[2].capacity === 8);
  assert('Maximum documented room capacity uses the largest explicit room configuration',
    multiRoomCapacities.maxOccupancy === 8);

  // ---------------------------------------------------------------------------
  // SCENARIO 10: Synthetic Data Protection Check
  // ---------------------------------------------------------------------------
  console.log('\n--- Scenario 10: Synthetic Data Protection Check ---');
  assert('isSyntheticHotel correctly flags HT-2001..HT-2050', isSyntheticHotel({ id: 'HT-2015' } as HotelRecord));
  assert('isSyntheticHotel correctly identifies non-synthetic records', !isSyntheticHotel({ id: 'HT-1001', name: 'Four Seasons Resort Orlando' } as HotelRecord));

  // ---------------------------------------------------------------------------
  // SUMMARY
  // ---------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`  Regression Suite Summary: ${passedTests}/${totalTests} Passed (${Math.round((passedTests/totalTests)*100)}%)`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runRegressionSuite().catch(err => {
  console.error('Test execution error:', err);
  process.exit(1);
});
