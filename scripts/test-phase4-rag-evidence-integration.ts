/**
 * scripts/test-phase4-rag-evidence-integration.ts
 *
 * Test suite verifying the integration of Phase 4 hotel attribute verification evidence
 * directly into the live RAG recommendation engine, confidence scoring, and claim provenance.
 */

import assert from 'assert';
import {
  calculateDataConfidence,
  calculateClaimProvenance,
  evaluateMandatoryRequirements,
  evaluateHotelRAG,
} from '../lib/engine/rag-engine';
import { normalizeHotelRecord } from '../lib/engine/decision-engine';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';

console.log('========================================================================');
console.log('🧪 TESTING PHASE 4 EVIDENCE -> RAG ENGINE INTEGRATION');
console.log('========================================================================\n');

let totalPassed = 0;
function pass(msg: string) {
  console.log(`  ✓ [PASS] ${msg}`);
  totalPassed++;
}

// Baseline Hotel
const baseHotel: HotelRecord = {
  id: 'HT-VERIF-TEST-1',
  name: 'Seaside Family Resort',
  destination: 'San Diego, CA',
  location: 'San Diego, CA',
  category: 'Resort',
  status: 'Active',
  starting_price: 350,
  currency: 'USD',
  room_setup: 'Two-bedroom family suite; sleeps 6',
  kitchen_type: 'Full Kitchen',
  laundry_type: 'In-Suite Washer and Dryer',
  connecting_rooms_status: 'Guaranteed connecting rooms available',
  infant_care_status: 'Certified nursery with trained staff',
  kids_club_age_range: '4-12 years',
  pool_features: 'Resort pool with splash pad',
  accessibility: 'Elevator access; step-free public areas',
  official_source_url: 'https://seaside-resort.com',
};

// Baseline Intent
const baseIntent: ParsedTripIntent = {
  destination: 'San Diego, CA',
  maxBudgetPerNight: 500,
  hasMandatoryBudget: true,
  budgetCurrency: 'USD',
  kidsAges: [5, 8],
  adultsCount: 2,
  childrenCount: 2,
  totalGuests: 4,
  minRoomCapacity: 4,
  hasMandatoryCapacity: true,
  requiresKitchen: true,
  requiresFullKitchenOnly: true,
  requiresLaundry: true,
  requiresInSuiteLaundry: true,
  requiresConnectingRooms: false,
  requiresInfantCare: false,
  minRating: null,
  preferredCategory: 'Resort',
  keyAmenities: [],
  summaryOfIntent: 'San Diego family trip',
};

// -----------------------------------------------------------------------------
// Test 1: Data Confidence Scoring with Verified Attributes
// -----------------------------------------------------------------------------
console.log('--- Test 1: Data Confidence Scoring with Verified Attributes ---');

const unverifiedHotel = { ...baseHotel };
const baselineConfidence = calculateDataConfidence(unverifiedHotel, false);

const verifiedHotel: HotelRecord = {
  ...baseHotel,
  verified_attributes: {
    kitchen: {
      attributeKey: 'kitchen',
      status: 'VERIFIED',
      decisionRationale: 'Confirmed full kitchen with stove and full-size refrigerator from official inspection',
      lastVerifiedAt: new Date().toISOString(),
      verifiedBy: 'admin@happytraveler.test',
    },
    laundry: {
      attributeKey: 'laundry',
      status: 'VERIFIED',
      decisionRationale: 'In-suite washer and dryer verified via property documentation',
      lastVerifiedAt: new Date().toISOString(),
      verifiedBy: 'admin@happytraveler.test',
    },
  },
};

const boostedConfidence = calculateDataConfidence(verifiedHotel, false);
assert.ok(
  boostedConfidence > baselineConfidence,
  `Verified attributes must boost data confidence (${boostedConfidence} > ${baselineConfidence})`
);
pass('Verified attributes dynamically boost data confidence score');

const conflictingHotel: HotelRecord = {
  ...baseHotel,
  verified_attributes: {
    kitchen: {
      attributeKey: 'kitchen',
      status: 'CONFLICT',
      decisionRationale: 'Guest reports contradict property claims of in-unit stove',
      lastVerifiedAt: new Date().toISOString(),
    },
  },
};

const penalizedConfidence = calculateDataConfidence(conflictingHotel, false);
assert.ok(
  penalizedConfidence < baselineConfidence,
  `Conflict attributes must penalize data confidence (${penalizedConfidence} < ${baselineConfidence})`
);
pass('Conflicting attributes penalize data confidence score');

// -----------------------------------------------------------------------------
// Test 2: Claim-Level Provenance Mapping
// -----------------------------------------------------------------------------
console.log('\n--- Test 2: Claim-Level Provenance Mapping ---');

const provenanceVerified = calculateClaimProvenance(verifiedHotel, false);
assert.strictEqual(provenanceVerified.kitchen_type.status, 'VERIFIED');
assert.ok(
  provenanceVerified.kitchen_type.notes?.includes('Confirmed full kitchen'),
  'Provenance notes reflect Phase 4 decision rationale'
);
assert.strictEqual(provenanceVerified.laundry_type.status, 'VERIFIED');
pass('Claim provenance reflects Phase 4 verified attribute rationale');

const provenanceConflict = calculateClaimProvenance(conflictingHotel, false);
assert.strictEqual(
  provenanceConflict.kitchen_type.status,
  'UNVERIFIED',
  'Conflicting attribute must not be marked as verified'
);
assert.ok(
  provenanceConflict.kitchen_type.notes?.includes('Conflict in evidence'),
  'Provenance notes cite evidence conflict'
);
pass('Claim provenance for conflicting attribute surfaces conflict notes and revokes verified status');

// -----------------------------------------------------------------------------
// Test 3: Mandatory Conflict Safety in Hotel Evaluation
// -----------------------------------------------------------------------------
console.log('\n--- Test 3: Mandatory Conflict Safety in Evaluation ---');

const evalBaseline = evaluateMandatoryRequirements(verifiedHotel, baseIntent);
assert.strictEqual(evalBaseline.kitchenStatus, 'PASS', 'Verified kitchen passes mandatory check');
assert.strictEqual(evalBaseline.laundryStatus, 'PASS', 'Verified laundry passes mandatory check');
pass('Verified attributes cleanly pass mandatory requirements evaluation');

const evalConflict = evaluateMandatoryRequirements(conflictingHotel, baseIntent);
assert.strictEqual(
  evalConflict.kitchenStatus,
  'CONFLICT',
  'Conflicting verification must strictly produce CONFLICT status'
);
assert.strictEqual(
  evalConflict.overallQualified,
  false,
  'Property with mandatory attribute conflict cannot qualify'
);
assert.ok(
  evalConflict.requirementsConflict?.some(r => r.includes('Kitchen')),
  'Requirements conflict list includes kitchen conflict note'
);
pass('Mandatory requirement evaluation safely disqualifies properties with conflicting research evidence');

// -----------------------------------------------------------------------------
// Test 4: Record Normalization Preserves Verified Attributes
// -----------------------------------------------------------------------------
console.log('\n--- Test 4: Record Normalization Preserves Verified Attributes ---');

const normalized = normalizeHotelRecord(verifiedHotel);
assert.ok(normalized.verified_attributes, 'Normalized record retains verified_attributes object');
assert.strictEqual(normalized.verified_attributes?.kitchen?.status, 'VERIFIED');
assert.strictEqual(normalized.verified_attributes?.laundry?.status, 'VERIFIED');
pass('Hotel normalization reliably preserves Phase 4 verified attributes');

// -----------------------------------------------------------------------------
// Test 5: End-to-End RAG Recommendation Evaluation
// -----------------------------------------------------------------------------
console.log('\n--- Test 5: End-to-End RAG Recommendation Evaluation ---');

const ragResult = evaluateHotelRAG(verifiedHotel, baseIntent);
assert.ok(ragResult.dataConfidence >= 0.85, `High data confidence for verified hotel: ${ragResult.dataConfidence}`);
assert.strictEqual(ragResult.claimProvenance.kitchen_type.status, 'VERIFIED');
assert.strictEqual(ragResult.claimProvenance.laundry_type.status, 'VERIFIED');
assert.strictEqual(ragResult.evaluationDetail.overallQualified, true);
pass('End-to-end evaluateHotelRAG cleanly incorporates Phase 4 verified evidence');

console.log('\n========================================================================');
console.log(`📊 ALL PHASE 4 RAG EVIDENCE INTEGRATION TESTS PASSED: ${totalPassed} / ${totalPassed}`);
console.log('========================================================================\n');
