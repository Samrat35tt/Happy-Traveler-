/**
 * scripts/test-challenger-gate42-r2.ts
 *
 * Empirical Challenger Verification Harness for Gate 4.2
 * Roles: critic, specialist (Empirical Challenger)
 *
 * Invariants Tested:
 * 1. Staged Retrieval Completeness States (COMPLETE, PARTIAL, INCOMPLETE, FAILED)
 *    - Catastrophic error & zero responding sources -> FAILED
 *    - Partial results never assert unsupported negative claims
 * 2. Tripartite Score Decoupling (Completeness vs Confidence vs MatchScore)
 *    - High match criteria + zero reviews -> matchScore HIGH, completeness HIGH/MED, confidence LOW
 *    - Low match criteria + hundreds of reviews -> matchScore LOW, completeness HIGH, confidence HIGH
 *    - Completely sparse record -> completeness near 0, confidence low, matchScore baseline
 * 3. Eligibility State Machine (PASS, FAIL, UNKNOWN, CONFLICT)
 *    - Inviolability of state distinctions
 *    - No collapsing of UNKNOWN into FAIL or PASS
 *    - CONFLICT isolation
 */

import * as fs from 'fs';
import * as path from 'path';

// Load .env.local if present
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  envText.split('\n').forEach(l => {
    const [k, ...v] = l.split('=');
    if (k && v.length) process.env[k.trim()] = v.join('=').trim().replace(/^['\"]|['\"]$/g, '');
  });
}

import {
  retrieveHotelsFromDatabase,
} from '../lib/engine/hotel-retriever';
import {
  clearHotelRegistry,
} from '../lib/engine/hotel-registry';
import {
  evaluateHotelRAG,
  evaluateMandatoryRequirements,
} from '../lib/engine/rag-engine';
import { rankHotelsForFamily } from '../lib/engine/decision-engine';
import {
  HotelRecord,
  ParsedTripIntent,
} from '../lib/engine/types';

interface ChallengerTestResult {
  dimension: string;
  testId: string;
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  details?: string;
}

const challengerResults: ChallengerTestResult[] = [];

function recordChallengerTest(
  dimension: string,
  testId: string,
  name: string,
  passed: boolean,
  expected: string,
  actual: string,
  details?: string
) {
  challengerResults.push({ dimension, testId, name, passed, expected, actual, details });
  const icon = passed ? '✓ [PASS]' : '✗ [FAIL]';
  console.log(`  ${icon} [${testId}] ${name}`);
  if (!passed) {
    console.error(`      Expected: ${expected}`);
    console.error(`      Actual:   ${actual}`);
  }
  if (details) {
    console.log(`      Detail:   ${details}`);
  }
}

async function runEmpiricalChallenge() {
  console.log('========================================================================');
  console.log('🧪 EMPIRICAL CHALLENGER STRESS HARNESS — GATE 4.2 VERIFICATION');
  console.log('========================================================================\n');

  // =========================================================================
  // 1. STAGED RETRIEVAL STATES & HONESTY UNDER PARTIAL CONDITIONS
  // =========================================================================
  console.log('--- 1. Staged Retrieval Completeness States & Honesty ---');

  // 1.1 COMPLETE state: Valid query, connected DB, limit > results count
  const completeRes = await retrieveHotelsFromDatabase({ destination: 'Orlando', limit: 100 });
  const isCompleteOrPartial = completeRes.retrievalStatus === 'COMPLETE' || completeRes.retrievalStatus === 'PARTIAL';
  recordChallengerTest(
    'STAGED_RETRIEVAL',
    'CH-RET-01',
    'Unsaturated valid destination query produces COMPLETE or PARTIAL status',
    Boolean(isCompleteOrPartial && completeRes.candidates.length > 0),
    'COMPLETE or PARTIAL with candidates > 0',
    `Status: ${completeRes.retrievalStatus}, candidates: ${completeRes.candidates.length}`
  );

  // 1.2 PARTIAL state: Saturation limit reached
  const partialRes = await retrieveHotelsFromDatabase({ destination: 'Orlando', limit: 3 });
  const isPartialSaturated = partialRes.retrievalStatus === 'PARTIAL' && partialRes.candidates.length === 3;
  recordChallengerTest(
    'STAGED_RETRIEVAL',
    'CH-RET-02',
    'Candidate limit saturation (limit=3) produces exact status "PARTIAL"',
    Boolean(isPartialSaturated),
    'PARTIAL with candidates.length === 3',
    `Status: ${partialRes.retrievalStatus}, count: ${partialRes.candidates.length}`
  );

  // 1.3 INCOMPLETE state: Empty / whitespace / short destination
  const incompleteRes1 = await retrieveHotelsFromDatabase({ destination: '' });
  const incompleteRes2 = await retrieveHotelsFromDatabase({ destination: '   ' });
  const incompleteRes3 = await retrieveHotelsFromDatabase({ destination: 'X' });
  const isIncompleteValid = incompleteRes1.retrievalStatus === 'INCOMPLETE' &&
    incompleteRes2.retrievalStatus === 'INCOMPLETE' &&
    incompleteRes3.retrievalStatus === 'INCOMPLETE';
  recordChallengerTest(
    'STAGED_RETRIEVAL',
    'CH-RET-03',
    'Insufficient destination input (empty/whitespace/single char) produces exact status "INCOMPLETE"',
    Boolean(isIncompleteValid),
    'All produce status: INCOMPLETE',
    `Res1: ${incompleteRes1.retrievalStatus}, Res2: ${incompleteRes2.retrievalStatus}, Res3: ${incompleteRes3.retrievalStatus}`
  );

  // 1.4 FAILED state: Catastrophic database error with zero responding sources
  const origDbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origDbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://invalid-nonexistent-project-0000.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'invalid-service-key-0000';
    clearHotelRegistry();

    const failedRes = await retrieveHotelsFromDatabase({ destination: 'Anywhere' });
    const isFailedStatus = failedRes.retrievalStatus === 'FAILED' &&
      failedRes.candidates.length === 0 &&
      Boolean(failedRes.retrievalReason?.toLowerCase().includes('failed'));
    recordChallengerTest(
      'STAGED_RETRIEVAL',
      'CH-RET-04',
      'Catastrophic error with zero responding sources produces exact status "FAILED"',
      Boolean(isFailedStatus),
      'Status: FAILED, candidates: 0',
      `Status: ${failedRes.retrievalStatus}, count: ${failedRes.candidates.length}, reason: ${failedRes.retrievalReason}`
    );
  } finally {
    if (origDbUrl) process.env.NEXT_PUBLIC_SUPABASE_URL = origDbUrl;
    else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (origDbKey) process.env.SUPABASE_SERVICE_ROLE_KEY = origDbKey;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }

  // 1.5 Edge Case: No Supabase Client configured and active local cache has zero records
  try {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    clearHotelRegistry();

    const noSourceRes = await retrieveHotelsFromDatabase({ destination: 'Orlando' });
    const isHandledDefined = ['FAILED', 'PARTIAL', 'INCOMPLETE'].includes(noSourceRes.retrievalStatus);
    recordChallengerTest(
      'STAGED_RETRIEVAL',
      'CH-RET-05',
      'Null client with empty local cache returns defined enum status',
      Boolean(isHandledDefined),
      'Status in [FAILED, PARTIAL]',
      `Status: ${noSourceRes.retrievalStatus}, candidates: ${noSourceRes.candidates.length}`
    );
  } finally {
    if (origDbUrl) process.env.NEXT_PUBLIC_SUPABASE_URL = origDbUrl;
    if (origDbKey) process.env.SUPABASE_SERVICE_ROLE_KEY = origDbKey;
  }

  // 1.6 Honesty Invariant on Partial Results:
  const partialMissingHotel: HotelRecord = {
    id: 'CH-PARTIAL-HOTEL-1',
    name: 'Partially Retrieved Grand Hotel',
    destination: 'Orlando, FL',
    location: 'Disney Area',
    category: 'Resort',
    status: 'Active',
    room_setup: 'Family suite; capacity 6',
    kids_club_age_range: '',
    infant_care_status: '',
    connecting_rooms_status: '',
    kitchen_type: '',
    laundry_type: '',
    starting_price: 250,
  };

  const familyStrictIntent: ParsedTripIntent = {
    destination: 'Orlando, FL',
    kidsAges: [6],
    requiresKidsClub: true,
    requiresInfantCare: true,
    requiresConnectingRooms: true,
    requiresKitchen: true,
    requiresLaundry: true,
    minRoomCapacity: 6,
    hasMandatoryCapacity: true,
    maxBudgetPerNight: 350,
    hasMandatoryBudget: true,
    summaryOfIntent: 'Family needs all family amenities',
    preferredCategory: null,
    minRating: null,
    keyAmenities: [],
  };

  const evalPartial = evaluateHotelRAG(partialMissingHotel, familyStrictIntent);

  const unsupportedNegativeRegex = /no\s+kids\s+club\s+on-site|verified\s+not\s+available|not\s+officially\s+offered|connecting\s+rooms\s+verified\s+not\s+offered|no\s+kitchen\s+facilities|no\s+laundry\s+facilities/i;
  const foundUnsupportedNegative = evalPartial.matchReasons.some(r => unsupportedNegativeRegex.test(r));

  const honestUnverifiedRegex = /unverified\s+in\s+database|unverified\s+for\s+this\s+property/i;
  const foundHonestNotice = evalPartial.matchReasons.some(r => honestUnverifiedRegex.test(r));

  recordChallengerTest(
    'STAGED_RETRIEVAL',
    'CH-RET-06',
    'Partial result with missing fields NEVER asserts unsupported negative claims',
    Boolean(!foundUnsupportedNegative && foundHonestNotice),
    'foundUnsupportedNegative === false and foundHonestNotice === true',
    `Unsupported negative found: ${foundUnsupportedNegative}, Honest notice found: ${foundHonestNotice}`,
    `Reasons generated: ${JSON.stringify(evalPartial.matchReasons)}`
  );

  // =========================================================================
  // 2. TRIPARTITE SCORE DECOUPLING
  // =========================================================================
  console.log('\n--- 2. Tripartite Score Decoupling (Completeness vs Confidence vs MatchScore) ---');

  // 2.1 Synthetic Extreme Case A:
  const caseAHotel: HotelRecord = {
    id: 'CH-SYNTH-A',
    name: 'High Match Synthetic Hotel',
    destination: 'Orlando, FL',
    location: 'Disney Area',
    category: 'Resort',
    status: 'Active',
    room_setup: '3-Bedroom Suite; max capacity 8 guests',
    kitchen_type: 'Full kitchen with stove and oven',
    laundry_type: 'In-suite washer and dryer',
    kids_club_age_range: '4-12',
    infant_care_status: 'Available on request with certified caregivers',
    connecting_rooms_status: 'Guaranteed at booking',
    accessibility: 'Roll-in shower with grab bars',
    starting_price: 220,
    pool_features: 'Resort lagoon pool and splash pad',
    baby_gear: 'Crib and high chair provided',
    teen_activities: 'Teen game lounge',
    shuttle_transportation: 'Complimentary park shuttle',
    rating: null,
    review_count: 0,
  };

  const evalCaseA = evaluateHotelRAG(caseAHotel, familyStrictIntent);
  const isCaseAValid = evalCaseA.matchScore >= 90 &&
    evalCaseA.dataCompleteness >= 0.80 &&
    evalCaseA.dataConfidence <= 0.50;
  recordChallengerTest(
    'TRIPARTITE_DECOUPLING',
    'CH-SCORE-01',
    'High match criteria + 0 reviews/no official URL -> matchScore HIGH, completeness HIGH, confidence LOW',
    Boolean(isCaseAValid),
    'matchScore >= 90, completeness >= 0.80, confidence <= 0.50',
    `matchScore: ${evalCaseA.matchScore}, completeness: ${evalCaseA.dataCompleteness}, confidence: ${evalCaseA.dataConfidence}`
  );

  // 2.2 Synthetic Extreme Case B:
  const caseBHotel: HotelRecord = {
    id: 'CH-POPULAR-MISFIT',
    name: 'Mega Popular Misfit Luxury Hotel',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    status: 'Active',
    room_setup: 'Standard Room; max capacity 2 guests',
    kitchen_type: 'No kitchen facilities',
    laundry_type: 'Dry cleaning valet only',
    kids_club_age_range: '14-17',
    infant_care_status: 'Not available on property',
    connecting_rooms_status: 'None available',
    accessibility: 'Standard ADA compliant routes',
    starting_price: 850,
    pool_features: 'Adult only infinity pool',
    baby_gear: 'None',
    teen_activities: 'Teen arcade',
    shuttle_transportation: 'Paid airport limo',
    rating: 5.0,
    review_count: 50000,
    official_source_url: 'https://marriott.com/resorts/mco-misfit',
    last_verified_at: new Date().toISOString(),
  };

  const evalCaseB = evaluateHotelRAG(caseBHotel, familyStrictIntent);
  const isCaseBValid = evalCaseB.matchScore <= 45 &&
    evalCaseB.dataCompleteness >= 0.90 &&
    evalCaseB.dataConfidence >= 0.85;
  recordChallengerTest(
    'TRIPARTITE_DECOUPLING',
    'CH-SCORE-02',
    'Low match criteria + 50k reviews/5-stars -> matchScore LOW, completeness HIGH, confidence HIGH',
    Boolean(isCaseBValid),
    'matchScore <= 45, completeness >= 0.90, confidence >= 0.85',
    `matchScore: ${evalCaseB.matchScore}, completeness: ${evalCaseB.dataCompleteness}, confidence: ${evalCaseB.dataConfidence}`
  );

  // 2.3 Synthetic Extreme Case C:
  const caseCHotel: HotelRecord = {
    id: 'CH-COMPLETELY-SPARSE',
    name: 'Sparse Ghost Hotel',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Hotel',
    status: 'Active',
  };

  const evalCaseC = evaluateHotelRAG(caseCHotel, familyStrictIntent);
  const isCaseCValid = evalCaseC.dataCompleteness < 0.15 &&
    evalCaseC.dataConfidence <= 0.50 &&
    evalCaseC.matchScore === 50;
  recordChallengerTest(
    'TRIPARTITE_DECOUPLING',
    'CH-SCORE-03',
    'Completely sparse record -> completeness near 0, confidence low, matchScore baseline 50',
    Boolean(isCaseCValid),
    'completeness < 0.15, confidence <= 0.50, matchScore === 50',
    `matchScore: ${evalCaseC.matchScore}, completeness: ${evalCaseC.dataCompleteness}, confidence: ${evalCaseC.dataConfidence}`
  );

  // 2.4 Mathematical Decoupling Matrix: Zero Correlation Between Rating and Match Score
  const caseAWith5Stars: HotelRecord = {
    ...caseAHotel,
    rating: 5.0,
    review_count: 100000,
  };
  const evalCaseA5Star = evaluateHotelRAG(caseAWith5Stars, familyStrictIntent);
  const ratingDelta = evalCaseA5Star.matchScore - evalCaseA.matchScore;
  recordChallengerTest(
    'TRIPARTITE_DECOUPLING',
    'CH-SCORE-04',
    'Adding 5.0 stars and 100,000 reviews yields exactly 0 points delta to matchScore',
    Boolean(ratingDelta === 0),
    'Delta === 0',
    `Original matchScore: ${evalCaseA.matchScore}, 5-star matchScore: ${evalCaseA5Star.matchScore}, Delta: ${ratingDelta}`
  );

  // =========================================================================
  // 3. ELIGIBILITY STATE MACHINE (PASS, FAIL, UNKNOWN, CONFLICT)
  // =========================================================================
  console.log('\n--- 3. Eligibility State Machine Edge Cases ---');

  const baselineIntent: ParsedTripIntent = {
    destination: 'Orlando, FL',
    kidsAges: [7],
    minRoomCapacity: 4,
    hasMandatoryCapacity: true,
    requiresKitchen: true,
    requiresLaundry: true,
    requiresKidsClub: true,
    requiresConnectingRooms: false,
    requiresInfantCare: false,
    maxBudgetPerNight: 300,
    hasMandatoryBudget: true,
    summaryOfIntent: 'Test intent for eligibility states',
    preferredCategory: null,
    minRating: null,
    keyAmenities: [],
  };

  // 3.1 PASS Edge Case: All mandatory criteria met
  const passHotel: HotelRecord = {
    id: 'CH-STATE-PASS',
    name: 'Flawless Pass Hotel',
    destination: 'Orlando, FL',
    location: 'Disney Area',
    category: 'Resort',
    room_setup: 'Capacity 5 guests',
    kitchen_type: 'Full kitchen',
    laundry_type: 'In-suite washer and dryer',
    kids_club_age_range: '4-12',
    starting_price: 250,
    status: 'Active',
  };
  const evalPass = evaluateMandatoryRequirements(passHotel, baselineIntent);
  const conflictPassList = evalPass.requirementsConflict ?? [];
  const isPassStateValid = evalPass.capacityStatus === 'PASS' &&
    evalPass.kitchenStatus === 'PASS' &&
    evalPass.laundryStatus === 'PASS' &&
    evalPass.kidsClubStatus === 'PASS' &&
    evalPass.budgetStatus === 'PASS' &&
    evalPass.requirementsNotMet.length === 0 &&
    evalPass.requirementsUnknown.length === 0 &&
    conflictPassList.length === 0;
  recordChallengerTest(
    'ELIGIBILITY_STATE_MACHINE',
    'CH-STATE-01',
    'PASS edge case: All requirements PASS, zero in notMet, unknown, or conflict',
    Boolean(isPassStateValid),
    'All statuses PASS, notMet: 0, unknown: 0, conflict: 0',
    `capacity: ${evalPass.capacityStatus}, kitchen: ${evalPass.kitchenStatus}, laundry: ${evalPass.laundryStatus}, notMet: ${evalPass.requirementsNotMet.length}`
  );

  // 3.2 FAIL Edge Case: Explicit violation of a mandatory constraint
  const failHotel: HotelRecord = {
    ...passHotel,
    id: 'CH-STATE-FAIL',
    room_setup: 'Capacity 2 guests',
    kitchen_type: 'No kitchen facilities',
  };
  const evalFail = evaluateMandatoryRequirements(failHotel, baselineIntent);
  const isFailStateValid = evalFail.capacityStatus === 'FAIL' &&
    evalFail.kitchenStatus === 'FAIL' &&
    evalFail.requirementsNotMet.some(m => m.includes('Room Capacity')) &&
    evalFail.requirementsNotMet.some(m => m.includes('Kitchen'));
  recordChallengerTest(
    'ELIGIBILITY_STATE_MACHINE',
    'CH-STATE-02',
    'FAIL edge case: Violations produce FAIL and populate requirementsNotMet',
    Boolean(isFailStateValid),
    'capacityStatus: FAIL, kitchenStatus: FAIL, in requirementsNotMet',
    `capacity: ${evalFail.capacityStatus}, kitchen: ${evalFail.kitchenStatus}, notMet: ${evalFail.requirementsNotMet.join('; ')}`
  );

  // 3.3 UNKNOWN Edge Case: Attribute completely missing/unlisted
  const unknownHotel: HotelRecord = {
    ...passHotel,
    id: 'CH-STATE-UNKNOWN',
    kitchen_type: '',
    laundry_type: 'unverified in database',
  };
  const evalUnknown = evaluateMandatoryRequirements(unknownHotel, baselineIntent);
  const isUnknownStateValid = evalUnknown.kitchenStatus === 'UNKNOWN' &&
    evalUnknown.laundryStatus === 'UNKNOWN' &&
    evalUnknown.requirementsUnknown.some(u => u.includes('Kitchen')) &&
    evalUnknown.requirementsUnknown.some(u => u.includes('Laundry')) &&
    !evalUnknown.requirementsNotMet.some(m => m.includes('Kitchen') || m.includes('Laundry'));
  recordChallengerTest(
    'ELIGIBILITY_STATE_MACHINE',
    'CH-STATE-03',
    'UNKNOWN edge case: Missing/unverified attributes produce UNKNOWN, NEVER FAIL',
    Boolean(isUnknownStateValid),
    'kitchenStatus: UNKNOWN, laundryStatus: UNKNOWN, in requirementsUnknown and NOT in requirementsNotMet',
    `kitchen: ${evalUnknown.kitchenStatus}, laundry: ${evalUnknown.laundryStatus}, unknown: ${evalUnknown.requirementsUnknown.join('; ')}`
  );

  // 3.4 CONFLICT Edge Case: Conflicting database sources or must_confirm_checklist
  const conflictHotel: HotelRecord = {
    ...passHotel,
    id: 'CH-STATE-CONFLICT',
    room_setup: 'Capacity 6 guests [CONFLICT: Website states max 2 adults only]',
    must_confirm_checklist: [
      'Discrepancy: Website claims capacity 2, but room setup specifies capacity 6',
      'Discrepancy: full kitchen vs kitchenette',
    ],
  };
  const evalConflict = evaluateMandatoryRequirements(conflictHotel, baselineIntent);
  const conflictList = evalConflict.requirementsConflict ?? [];
  const isConflictStateValid = evalConflict.capacityStatus === 'CONFLICT' &&
    conflictList.length > 0 &&
    conflictList.some(c => c.includes('Room Capacity'));
  recordChallengerTest(
    'ELIGIBILITY_STATE_MACHINE',
    'CH-STATE-04',
    'CONFLICT edge case: Data discrepancy produces CONFLICT, never collapsed into PASS/UNKNOWN/FAIL',
    Boolean(isConflictStateValid),
    'capacityStatus: CONFLICT and in requirementsConflict',
    `capacity: ${evalConflict.capacityStatus}, conflictList: ${conflictList.join('; ')}`
  );

  // 3.5 Disqualification Invariant: Non-PASS hotels strictly excluded from recommendations
  const rankedResults = rankHotelsForFamily([passHotel, failHotel, unknownHotel, conflictHotel], baselineIntent);
  const onlyPassRecommended = rankedResults.every(h => h.id === 'CH-STATE-PASS') &&
    rankedResults.length === 1;
  recordChallengerTest(
    'ELIGIBILITY_STATE_MACHINE',
    'CH-STATE-05',
    'Disqualification invariant: Only hotels with 100% PASS on mandatory requirements are recommended',
    Boolean(onlyPassRecommended),
    'Only CH-STATE-PASS is recommended, count === 1',
    `Recommended count: ${rankedResults.length}, ids: ${rankedResults.map(h => h.id).join(', ')}`
  );

  // =========================================================================
  // EMPIRICAL CHALLENGE SUMMARY
  // =========================================================================
  console.log('\n========================================================================');
  console.log('📊 EMPIRICAL CHALLENGER STRESS HARNESS SUMMARY');
  console.log('========================================================================');
  const total = challengerResults.length;
  const passedCount = challengerResults.filter(r => r.passed).length;
  const failedCount = total - passedCount;

  console.log(`Total Challenger Stress Tests : ${total}`);
  console.log(`Passed                        : ${passedCount}/${total}`);
  console.log(`Failed                        : ${failedCount}/${total}`);

  const dimSummary: Record<string, { total: number; passed: number }> = {};
  for (const r of challengerResults) {
    if (!dimSummary[r.dimension]) dimSummary[r.dimension] = { total: 0, passed: 0 };
    dimSummary[r.dimension].total++;
    if (r.passed) dimSummary[r.dimension].passed++;
  }

  for (const [dim, stats] of Object.entries(dimSummary)) {
    console.log(`  - ${dim.padEnd(28)}: ${stats.passed}/${stats.total} Passed`);
  }
  console.log('========================================================================\n');

  if (failedCount > 0) {
    console.log('EMPIRICAL CHALLENGER VERDICT: REQUEST_CHANGES');
    process.exit(1);
  } else {
    console.log('EMPIRICAL CHALLENGER VERDICT: APPROVE');
    process.exit(0);
  }
}

runEmpiricalChallenge().catch(err => {
  console.error('Fatal crash in challenger stress runner:', err);
  process.exit(1);
});
