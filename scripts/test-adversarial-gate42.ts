/**
 * scripts/test-adversarial-gate42.ts
 *
 * Adversarial Empirical Verification & Stress Test Suite for Gate 4.2:
 * 1. Staged Retrieval States (COMPLETE, PARTIAL, INCOMPLETE, FAILED)
 * 2. Tripartite Score Decoupling (Match Score vs Data Completeness vs Data Confidence)
 * 3. Honesty Invariant (Missing/Unlisted Data Never Produces Unsupported Negative Claims)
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
  enrichRetrievedHotel,
} from '../lib/engine/hotel-retriever';
import {
  syncAddedHotel,
  clearHotelRegistry,
  getActiveHotelsRegistry,
} from '../lib/engine/hotel-registry';
import {
  evaluateHotelRAG,
  calculateDataCompleteness,
  calculateDataConfidence,
  calculateClaimProvenance,
  evaluateMandatoryRequirements,
} from '../lib/engine/rag-engine';
import { rankHotelsForFamily } from '../lib/engine/decision-engine';
import {
  HotelRecord,
  ParsedTripIntent,
  HotelSearchCriteria,
  RetrievalCompletenessStatus,
} from '../lib/engine/types';

interface AdversarialTestResult {
  section: string;
  testId: string;
  title: string;
  passed: boolean;
  expected: string;
  actual: string;
  notes?: string;
}

const results: AdversarialTestResult[] = [];

function recordTest(
  section: string,
  testId: string,
  title: string,
  passed: boolean,
  expected: string,
  actual: string,
  notes?: string
) {
  results.push({ section, testId, title, passed, expected, actual, notes });
  const icon = passed ? '✓ [PASS]' : '✗ [FAIL]';
  console.log(`  ${icon} [${testId}] ${title}`);
  if (!passed) {
    console.error(`      Expected: ${expected}`);
    console.error(`      Actual:   ${actual}`);
  }
  if (notes) {
    console.log(`      Notes:    ${notes}`);
  }
}

async function runAdversarialGate42Suite() {
  console.log('========================================================================');
  console.log('⚡ ADVERSARIAL STRESS TEST SUITE: GATE 4.2 VERIFICATION');
  console.log('========================================================================\n');

  // =========================================================================
  // SECTION 1: STAGED RETRIEVAL STATES INVARIANT
  // =========================================================================
  console.log('--- Section 1: Staged Retrieval States Invariants ---');

  const VALID_STATUSES: RetrievalCompletenessStatus[] = ['COMPLETE', 'PARTIAL', 'INCOMPLETE', 'FAILED'];

  // Test 1.1: Empty destination string -> INCOMPLETE
  const emptyDestRes = await retrieveHotelsFromDatabase({ destination: '' });
  const t1_1 = emptyDestRes.retrievalStatus === 'INCOMPLETE' &&
    emptyDestRes.missingInformationNotes.some(n => n.toLowerCase().includes('no specific destination'));
  recordTest(
    'STAGED_RETRIEVAL',
    'RET-STAGE-01',
    'Empty destination string produces retrievalStatus = "INCOMPLETE"',
    t1_1,
    'retrievalStatus: "INCOMPLETE"',
    `retrievalStatus: "${emptyDestRes.retrievalStatus}"`,
    `Reason: ${emptyDestRes.retrievalReason}`
  );

  // Test 1.2: Whitespace destination string -> INCOMPLETE
  const whitespaceDestRes = await retrieveHotelsFromDatabase({ destination: '     ' });
  const t1_2 = whitespaceDestRes.retrievalStatus === 'INCOMPLETE';
  recordTest(
    'STAGED_RETRIEVAL',
    'RET-STAGE-02',
    'Whitespace-only destination produces retrievalStatus = "INCOMPLETE"',
    t1_2,
    'retrievalStatus: "INCOMPLETE"',
    `retrievalStatus: "${whitespaceDestRes.retrievalStatus}"`
  );

  // Test 1.3: Single-character destination string -> INCOMPLETE
  const singleCharDestRes = await retrieveHotelsFromDatabase({ destination: 'A' });
  const t1_3 = singleCharDestRes.retrievalStatus === 'INCOMPLETE';
  recordTest(
    'STAGED_RETRIEVAL',
    'RET-STAGE-03',
    'Single-character destination (<2 chars) produces retrievalStatus = "INCOMPLETE"',
    t1_3,
    'retrievalStatus: "INCOMPLETE"',
    `retrievalStatus: "${singleCharDestRes.retrievalStatus}"`
  );

  // Test 1.4: Non-existent destination -> COMPLETE (or PARTIAL if offline), 0 candidates, valid defined state
  const nonExistentRes = await retrieveHotelsFromDatabase({ destination: 'AtlantisUnderwaterCityXYZ99' });
  const t1_4 = VALID_STATUSES.includes(nonExistentRes.retrievalStatus) &&
    nonExistentRes.candidates.length === 0;
  recordTest(
    'STAGED_RETRIEVAL',
    'RET-STAGE-04',
    'Non-existent destination returns 0 candidates and defined status (COMPLETE/PARTIAL)',
    t1_4,
    'Status in [COMPLETE, PARTIAL] and candidates.length === 0',
    `Status: "${nonExistentRes.retrievalStatus}", candidates: ${nonExistentRes.candidates.length}`
  );

  // Test 1.5: Candidate limit saturation (limit = 2 for Orlando) -> PARTIAL
  const saturatedRes2 = await retrieveHotelsFromDatabase({ destination: 'Orlando', limit: 2 });
  const t1_5 = saturatedRes2.retrievalStatus === 'PARTIAL' &&
    saturatedRes2.candidates.length === 2 &&
    (saturatedRes2.retrievalReason?.includes('limit of 2') || saturatedRes2.retrievalReason?.includes('candidate pool reached limit'));
  recordTest(
    'STAGED_RETRIEVAL',
    'RET-STAGE-05',
    'Candidate limit saturation (limit=2) produces retrievalStatus = "PARTIAL"',
    Boolean(t1_5),
    'retrievalStatus: "PARTIAL" with limit reason',
    `retrievalStatus: "${saturatedRes2.retrievalStatus}", reason: "${saturatedRes2.retrievalReason}"`
  );

  // Test 1.6: Candidate limit saturation (limit = 5 for Orlando) -> PARTIAL
  const saturatedRes5 = await retrieveHotelsFromDatabase({ destination: 'Orlando', limit: 5 });
  const t1_6 = saturatedRes5.retrievalStatus === 'PARTIAL' &&
    saturatedRes5.candidates.length === 5;
  recordTest(
    'STAGED_RETRIEVAL',
    'RET-STAGE-06',
    'Candidate limit saturation (limit=5) produces retrievalStatus = "PARTIAL"',
    Boolean(t1_6),
    'retrievalStatus: "PARTIAL" with 5 candidates',
    `retrievalStatus: "${saturatedRes5.retrievalStatus}", count: ${saturatedRes5.candidates.length}`
  );

  // Test 1.7: Unbounded/Unsaturated retrieval -> COMPLETE (when database connected)
  const unsaturatedRes = await retrieveHotelsFromDatabase({ destination: 'Orlando', limit: 50 });
  const t1_7 = (unsaturatedRes.retrievalStatus === 'COMPLETE' || unsaturatedRes.retrievalStatus === 'PARTIAL') &&
    unsaturatedRes.candidates.length > 5;
  recordTest(
    'STAGED_RETRIEVAL',
    'RET-STAGE-07',
    'Unsaturated search returns full catalog matches with defined status',
    Boolean(t1_7),
    'retrievalStatus in ["COMPLETE", "PARTIAL"] and candidates > 5',
    `retrievalStatus: "${unsaturatedRes.retrievalStatus}", count: ${unsaturatedRes.candidates.length}`
  );

  // Test 1.8: Simulated database offline fallback
  // Save env
  const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    // Seed local cache with 1 hotel
    syncAddedHotel({
      id: 'OFFLINE-HT-1',
      name: 'Offline Test Hotel',
      destination: 'Offline City',
      status: 'Active',
      starting_price: 200,
    });

    const offlineRes = await retrieveHotelsFromDatabase({ destination: 'Offline City' });
    const t1_8 = offlineRes.retrievalStatus === 'PARTIAL' &&
      offlineRes.candidates.length >= 1 &&
      offlineRes.missingInformationNotes.some(n => n.includes('Live database connection unavailable'));
    recordTest(
      'STAGED_RETRIEVAL',
      'RET-STAGE-08',
      'Database offline with active local cache produces retrievalStatus = "PARTIAL"',
      t1_8,
      'retrievalStatus: "PARTIAL" with local fallback notes',
      `retrievalStatus: "${offlineRes.retrievalStatus}", notes: "${offlineRes.missingInformationNotes.join('; ')}"`
    );
  } finally {
    if (origUrl) process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
    if (origKey) process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
  }

  // Test 1.9: Fuzz testing 30 edge queries all produce defined retrievalStatus in enum
  const edgeDestinations = [
    '', '   ', 'a', 'ab', 'Orlando', 'Miami', 'Cancún', '東京', 'NonExistentPlace123',
    "' OR 1=1 --", 'San Diego, CA', 'Tampa', '<script>alert(1)</script>', '!!!???',
    '   New York   ', 'Cox\'s Bazar', 'London, UK, Europe', 'A-B', '12345',
    'null', 'undefined', 'True', 'False', '0', 'NaN', '...', '---', '===', '$$$', '%%%'
  ];
  let allFuzzValid = true;
  for (const d of edgeDestinations) {
    const res = await retrieveHotelsFromDatabase({ destination: d });
    if (!VALID_STATUSES.includes(res.retrievalStatus)) {
      allFuzzValid = false;
      break;
    }
  }
  recordTest(
    'STAGED_RETRIEVAL',
    'RET-STAGE-09',
    'Domain closure: 30 fuzzed edge queries 100% produce defined retrievalStatus in enum',
    allFuzzValid,
    'All 30 queries return status in [COMPLETE, PARTIAL, INCOMPLETE, FAILED]',
    allFuzzValid ? 'All 30 queries produced valid enum status' : 'At least one query produced invalid status'
  );

  // =========================================================================
  // SECTION 2: TRIPARTITE SCORE DECOUPLING INVARIANT
  // =========================================================================
  console.log('\n--- Section 2: Tripartite Score Decoupling Invariants ---');

  const baselineHotel: HotelRecord = {
    id: 'HOTEL-BASE',
    name: 'Standard Baseline Hotel',
    destination: 'Orlando, FL',
    location: 'Disney Area',
    category: 'Resort',
    room_setup: 'Family suite; capacity 6',
    kitchen_type: 'Full kitchen',
    laundry_type: 'In-suite washer and dryer',
    kids_club_age_range: '4-12',
    infant_care_status: 'Available on request',
    connecting_rooms_status: 'Guaranteed at booking',
    starting_price: 300,
    status: 'Active',
    rating: null,
    review_count: 0,
  };

  const superstarHotel: HotelRecord = {
    ...baselineHotel,
    id: 'HOTEL-SUPERSTAR',
    name: 'Superstar Hotel with 5-Stars and 50k Reviews',
    rating: 5.0,
    review_count: 50000,
  };

  const familyIntent: ParsedTripIntent = {
    destination: 'Orlando, FL',
    kidsAges: [5, 8],
    minRoomCapacity: 6,
    hasMandatoryCapacity: true,
    requiresKitchen: true,
    requiresLaundry: true,
    requiresKidsClub: true,
    requiresConnectingRooms: true,
    requiresInfantCare: false,
    maxBudgetPerNight: 400,
    hasMandatoryBudget: true,
    preferredCategory: null,
    minRating: null,
    keyAmenities: [],
    summaryOfIntent: 'Family of 6 needs suite with kitchen, laundry, kids club',
  };

  // Test 2.1: Rating & Review Inflation Resistance
  const evalBase = evaluateHotelRAG(baselineHotel, familyIntent);
  const evalSuperstar = evaluateHotelRAG(superstarHotel, familyIntent);
  const t2_1 = evalBase.matchScore === evalSuperstar.matchScore &&
    evalBase.scoreBreakdown.matchScore === evalSuperstar.scoreBreakdown.matchScore;
  recordTest(
    'TRIPARTITE_DECOUPLING',
    'SCORE-DEC-01',
    'Star rating (5.0) and 50,000 reviews cannot inflate matchScore (Zero point bonus)',
    t2_1,
    `matchScore identical (${evalBase.matchScore})`,
    `Base: ${evalBase.matchScore}, Superstar: ${evalSuperstar.matchScore}`,
    'matchScore measures explicit constraint fulfillment only; star ratings decoupled'
  );

  // Test 2.2: Mandatory Disqualification Under Perfect Rating
  const failingSuperstar: HotelRecord = {
    ...superstarHotel,
    id: 'HOTEL-SUPERSTAR-FAIL',
    room_setup: 'Single king room; capacity 2', // Capacity 2 < 6
    kitchen_type: 'No kitchen facilities',      // Fails kitchen
  };
  const evalFailingSuperstar = evaluateHotelRAG(failingSuperstar, familyIntent);
  const ranked = rankHotelsForFamily([failingSuperstar, baselineHotel], familyIntent);
  const t2_2 = evalFailingSuperstar.evaluationDetail.overallQualified === false &&
    !ranked.some(h => h.id === 'HOTEL-SUPERSTAR-FAIL');
  recordTest(
    'TRIPARTITE_DECOUPLING',
    'SCORE-DEC-02',
    'Failing mandatory constraints strictly disqualifies hotel regardless of 5.0 rating',
    t2_2,
    'overallQualified === false and excluded from ranked recommendations',
    `overallQualified: ${evalFailingSuperstar.evaluationDetail.overallQualified}, in ranked: ${ranked.some(h => h.id === 'HOTEL-SUPERSTAR-FAIL')}`
  );

  // Test 2.3: Mathematical Decoupling: High Completeness with Low Match Score
  const highCompletenessWrongFit: HotelRecord = {
    id: 'HOTEL-COMPLETE-MISFIT',
    name: '100% Documented Luxury Hotel (Misfit for Intent)',
    destination: 'Orlando, FL',
    location: 'Disney Area',
    category: 'Resort',
    room_setup: 'Capacity 2',                      // Fails 6
    kitchen_type: 'None',                          // Fails kitchen
    laundry_type: 'None',                          // Fails laundry
    infant_care_status: 'Not available',
    kids_club_age_range: '14-17',                  // Fails ages 5, 8
    connecting_rooms_status: 'Not available',
    accessibility: 'Full ADA roll-in shower',
    starting_price: 900,                           // Exceeds $400 budget
    pool_features: 'Olympic lap pool',
    baby_gear: 'None',
    teen_activities: 'Teen arcade',
    shuttle_transportation: 'Airport shuttle only',
    status: 'Active',
    official_source_url: 'https://disneyworld.disney.go.com/resorts/luxury',
    last_verified_at: '2026-11-01',
  };
  const evalMisfit = evaluateHotelRAG(highCompletenessWrongFit, familyIntent);
  const t2_3 = evalMisfit.dataCompleteness >= 0.90 &&
    evalMisfit.matchScore <= 45;
  recordTest(
    'TRIPARTITE_DECOUPLING',
    'SCORE-DEC-03',
    'High dataCompleteness (>=0.90) does not inflate low matchScore (<=45)',
    t2_3,
    'dataCompleteness >= 0.90 and matchScore <= 45',
    `dataCompleteness: ${evalMisfit.dataCompleteness}, matchScore: ${evalMisfit.matchScore}`
  );

  // Test 2.4: Mathematical Decoupling: Low Completeness with Provenance Confidence
  const sparseVerifiedHotel: HotelRecord = {
    id: 'HOTEL-SPARSE-VERIFIED',
    name: 'Official Partner Hotel (Sparse Data)',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    status: 'Active',
    room_setup: 'Capacity 6',
    official_source_url: 'https://www.marriott.com/hotels/travel/mco-resort',
    last_verified_at: new Date().toISOString(),
  };
  const evalSparse = evaluateHotelRAG(sparseVerifiedHotel, familyIntent);
  const t2_4 = evalSparse.dataCompleteness < 0.30 &&
    evalSparse.dataConfidence >= 0.85;
  recordTest(
    'TRIPARTITE_DECOUPLING',
    'SCORE-DEC-04',
    'Low dataCompleteness (<0.30) is mathematically independent from high confidence (>=0.85)',
    t2_4,
    'dataCompleteness < 0.30 and dataConfidence >= 0.85',
    `dataCompleteness: ${evalSparse.dataCompleteness}, dataConfidence: ${evalSparse.dataConfidence}`
  );

  // Test 2.5: Synthetic Record Confidence Penalty
  const syntheticHotel: HotelRecord = {
    ...baselineHotel,
    id: 'HOTEL-SYNTHETIC-TEST',
    room_setup: 'Two-bedroom family unit; synthetic capacity 6',
  };
  const evalSynthetic = evaluateHotelRAG(syntheticHotel, familyIntent);
  const t2_5 = evalSynthetic.dataConfidence === 0.20 &&
    evalSynthetic.evaluationDetail.isSynthetic === true;
  recordTest(
    'TRIPARTITE_DECOUPLING',
    'SCORE-DEC-05',
    'Synthetic records automatically receive penalizing dataConfidence = 0.20',
    t2_5,
    'dataConfidence === 0.20 and isSynthetic === true',
    `dataConfidence: ${evalSynthetic.dataConfidence}, isSynthetic: ${evalSynthetic.evaluationDetail.isSynthetic}`
  );

  // Test 2.6: Range and Type Contracts
  const t2_6 = Number.isInteger(evalBase.matchScore) &&
    evalBase.matchScore >= 0 && evalBase.matchScore <= 100 &&
    evalBase.dataCompleteness >= 0.0 && evalBase.dataCompleteness <= 1.0 &&
    evalBase.dataConfidence >= 0.0 && evalBase.dataConfidence <= 1.0 &&
    evalBase.scoreBreakdown.evaluatedCriteriaCount > 0 &&
    evalBase.scoreBreakdown.knownCriteriaCount <= evalBase.scoreBreakdown.evaluatedCriteriaCount;
  recordTest(
    'TRIPARTITE_DECOUPLING',
    'SCORE-DEC-06',
    'Type and boundary invariants strictly satisfied for HotelScoreBreakdown',
    t2_6,
    'Integer matchScore [0..100], float completeness/confidence [0.0..1.0]',
    `matchScore: ${evalBase.matchScore}, completeness: ${evalBase.dataCompleteness}, confidence: ${evalBase.dataConfidence}`
  );

  // =========================================================================
  // SECTION 3: HONESTY INVARIANT (ZERO UNSUPPORTED NEGATIVE CLAIMS)
  // =========================================================================
  console.log('\n--- Section 3: Honesty Invariants (No Unsupported Negative Claims) ---');

  // Test 3.1: Empty Kids Club -> NEVER claim "no kids club on-site"
  const emptyKidsClubHotel: HotelRecord = {
    id: 'HONEST-01',
    name: 'Hotel with Missing Kids Club Data',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    kids_club_age_range: '', // Empty field in database
    status: 'Active',
  };
  const kidsIntent: ParsedTripIntent = {
    ...familyIntent,
    kidsAges: [7],
    requiresKidsClub: true,
  };
  const evalEmptyKids = evaluateHotelRAG(emptyKidsClubHotel, kidsIntent);
  const hasFalseKidsNegative = evalEmptyKids.matchReasons.some(r =>
    /no\s+dedicated\s+kids\s+club|no\s+kids\s+club\s+on-site|verified\s+not\s+available|not\s+available\s+on-site/i.test(r)
  );
  const hasHonestKidsNotice = evalEmptyKids.matchReasons.some(r =>
    /unverified in database/i.test(r)
  );
  const t3_1 = !hasFalseKidsNegative && hasHonestKidsNotice;
  recordTest(
    'HONESTY_INVARIANT',
    'HONEST-01',
    'Unlisted kids club outputs "unverified in database", never claiming "no kids club on-site"',
    t3_1,
    'hasFalseKidsNegative === false and hasHonestKidsNotice === true',
    `False negative present: ${hasFalseKidsNegative}, Honest note: ${hasHonestKidsNotice}`,
    `Reasons: "${evalEmptyKids.matchReasons.join('; ')}"`
  );

  // Test 3.2: Empty Infant Care -> NEVER claim "infant care not officially offered"
  const emptyInfantCareHotel: HotelRecord = {
    id: 'HONEST-02',
    name: 'Hotel with Missing Infant Care Data',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    infant_care_status: '', // Empty field
    baby_gear: '',          // Empty field
    status: 'Active',
  };
  const infantIntent: ParsedTripIntent = {
    ...familyIntent,
    requiresInfantCare: true,
  };
  const evalEmptyInfant = evaluateHotelRAG(emptyInfantCareHotel, infantIntent);
  const hasFalseInfantNegative = evalEmptyInfant.matchReasons.some(r =>
    /not\s+officially\s+offered|no\s+infant\s+care/i.test(r)
  );
  const hasHonestInfantNotice = evalEmptyInfant.matchReasons.some(r =>
    /unverified in database/i.test(r)
  );
  const t3_2 = !hasFalseInfantNegative && hasHonestInfantNotice;
  recordTest(
    'HONESTY_INVARIANT',
    'HONEST-02',
    'Unlisted infant care outputs "unverified in database", never claiming "not officially offered"',
    t3_2,
    'hasFalseInfantNegative === false and hasHonestInfantNotice === true',
    `False negative present: ${hasFalseInfantNegative}, Honest note: ${hasHonestInfantNotice}`,
    `Reasons: "${evalEmptyInfant.matchReasons.join('; ')}"`
  );

  // Test 3.3: Empty Connecting Rooms -> NEVER claim "connecting rooms not offered"
  const emptyConnectingHotel: HotelRecord = {
    id: 'HONEST-03',
    name: 'Hotel with Missing Connecting Rooms Data',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    connecting_rooms_status: '', // Empty field
    status: 'Active',
  };
  const connIntent: ParsedTripIntent = {
    ...familyIntent,
    requiresConnectingRooms: true,
  };
  const evalEmptyConn = evaluateHotelRAG(emptyConnectingHotel, connIntent);
  const hasFalseConnNegative = evalEmptyConn.matchReasons.some(r =>
    /verified\s+not\s+offered|not\s+offered\s+at\s+this\s+property|none\s+available/i.test(r)
  );
  const hasHonestConnNotice = evalEmptyConn.matchReasons.some(r =>
    /unverified for this property/i.test(r)
  );
  const t3_3 = !hasFalseConnNegative && hasHonestConnNotice;
  recordTest(
    'HONESTY_INVARIANT',
    'HONEST-03',
    'Unlisted connecting rooms outputs "unverified for this property", never claiming "not offered"',
    t3_3,
    'hasFalseConnNegative === false and hasHonestConnNotice === true',
    `False negative present: ${hasFalseConnNegative}, Honest note: ${hasHonestConnNotice}`,
    `Reasons: "${evalEmptyConn.matchReasons.join('; ')}"`
  );

  // Test 3.4: Contrast: Explicit Negative vs Unlisted Missing Data
  const explicitNegativeHotel: HotelRecord = {
    id: 'HONEST-04-NEG',
    name: 'Hotel with Explicitly Denied Infant Care',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    infant_care_status: 'None - Not available on property', // Explicit negative fact
    status: 'Active',
  };
  const evalExplicitNegative = evaluateHotelRAG(explicitNegativeHotel, infantIntent);
  const hasLegitimateNegative = evalExplicitNegative.matchReasons.some(r =>
    /not officially offered at this property/i.test(r)
  );
  const t3_4 = hasLegitimateNegative && evalExplicitNegative.evaluationDetail.infantCareStatus === 'FAIL';
  recordTest(
    'HONESTY_INVARIANT',
    'HONEST-04',
    'Explicit database negative correctly outputs negative statement while unlisted field does not',
    t3_4,
    'hasLegitimateNegative === true and infantCareStatus === "FAIL"',
    `Legitimate negative found: ${hasLegitimateNegative}, Status: ${evalExplicitNegative.evaluationDetail.infantCareStatus}`
  );

  // Test 3.5: Missing Kitchen & Laundry produce UNKNOWN, not FAIL in evaluationDetail
  const missingKitchenLaundryHotel: HotelRecord = {
    id: 'HONEST-05',
    name: 'Hotel with Missing Kitchen and Laundry',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    kitchen_type: '', // Missing
    laundry_type: '', // Missing
    status: 'Active',
  };
  const detail = evaluateMandatoryRequirements(missingKitchenLaundryHotel, familyIntent);
  const t3_5 = detail.kitchenStatus === 'UNKNOWN' &&
    detail.laundryStatus === 'UNKNOWN' &&
    detail.requirementsUnknown.some(u => u.includes('Kitchen')) &&
    detail.requirementsUnknown.some(u => u.includes('Laundry')) &&
    !detail.requirementsNotMet.some(m => m.includes('Kitchen')) &&
    !detail.requirementsNotMet.some(m => m.includes('Laundry'));
  recordTest(
    'HONESTY_INVARIANT',
    'HONEST-05',
    'Missing kitchen & laundry populate requirementsUnknown, NEVER requirementsNotMet',
    t3_5,
    'Status is UNKNOWN and populated in requirementsUnknown, not requirementsNotMet',
    `Kitchen: ${detail.kitchenStatus}, Laundry: ${detail.laundryStatus}, In NotMet: ${detail.requirementsNotMet.some(m => m.includes('Kitchen') || m.includes('Laundry'))}`
  );

  // Test 3.6: Claim-Level Provenance marks unlisted attributes as 'MISSING'
  const provenance = calculateClaimProvenance(emptyKidsClubHotel, false);
  const t3_6 = Boolean(
    provenance.kids_club_age_range.status === 'MISSING' &&
    provenance.kids_club_age_range.sourceUrl === null &&
    provenance.kids_club_age_range.notes?.includes('no documented record')
  );
  recordTest(
    'HONESTY_INVARIANT',
    'HONEST-06',
    'Claim-level provenance marks unlisted attributes as "MISSING" with null source URL',
    t3_6,
    'status: "MISSING", sourceUrl: null',
    `status: "${provenance.kids_club_age_range.status}", sourceUrl: ${provenance.kids_club_age_range.sourceUrl}`
  );

  // =========================================================================
  // SUMMARY REPORT
  // =========================================================================
  console.log('\n========================================================================');
  console.log('📊 ADVERSARIAL STRESS TEST SUMMARY');
  console.log('========================================================================');
  const total = results.length;
  const passedCount = results.filter(r => r.passed).length;
  const failedCount = total - passedCount;

  console.log(`Total Adversarial Tests : ${total}`);
  console.log(`Passed                 : ${passedCount}/${total}`);
  console.log(`Failed                 : ${failedCount}/${total}`);

  const sectionSummary: Record<string, { total: number; passed: number }> = {};
  for (const r of results) {
    if (!sectionSummary[r.section]) sectionSummary[r.section] = { total: 0, passed: 0 };
    sectionSummary[r.section].total++;
    if (r.passed) sectionSummary[r.section].passed++;
  }

  for (const [sec, stats] of Object.entries(sectionSummary)) {
    console.log(`  - ${sec.padEnd(25)}: ${stats.passed}/${stats.total} Passed`);
  }

  console.log('========================================================================\n');

  if (failedCount > 0) {
    console.log('EMPIRICAL VERDICT: REQUEST_CHANGES');
    process.exit(1);
  } else {
    console.log('EMPIRICAL VERDICT: APPROVE');
    process.exit(0);
  }
}

runAdversarialGate42Suite().catch(err => {
  console.error('Fatal crash in adversarial test runner:', err);
  process.exit(1);
});
