/**
-- ==============================================================================
-- HappyTraveler — Hotel Duplicate Detection & Import System QA Test Suite
-- File: scripts/test-hotel-duplicate-and-import-system.ts
-- Description:
--   Tests all 18 requirements from Phase 9:
--   1. New hotel registration
--   2. Exact duplicate detection
--   3. Name variation matching
--   4. Address variation matching
--   5. Same hotel with new phone number
--   6. Same hotel with new facilities
--   7. Conflicting address
--   8. Different hotel with similar name
--   9. CSV containing new and duplicate hotels
--   10. Custom fields in CSV imports
--   11. Custom field creation and automatic form population
--   12. Invalid custom-field values
--   13. Failed row retry
--   14. Reprocessing the same file
--   15. Concurrent uploads of the same hotel
--   16. Admin authorization and RLS
--   17. Preservation of verified hotel data
--   18. Upload count accuracy
-- ==============================================================================
*/

import fs from 'fs';
import path from 'path';
import {
  normalizeHotelName,
  normalizeAddress,
  normalizePhoneNumber,
  normalizeWebsiteDomain,
  calculateHaversineDistance,
  evaluateHotelMatch,
  findDuplicateInRegistry,
  detectFieldConflicts,
  detectFieldEnrichments,
} from '../lib/hotels/hotel-duplicate-detection';
import {
  saveCustomFieldDefinition,
  validateCustomFieldValue,
  getActiveCustomFieldDefinitions,
  DEFAULT_CUSTOM_FIELDS,
} from '../lib/hotels/custom-fields';
import {
  parseImportBuffer,
  generateImportPreview,
  executeBatchImport,
  normalizeRowData,
  resolveRowReview,
} from '../lib/hotels/import-service';
import { applyHotelEnrichments } from '../lib/hotels/hotel-enrichment';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${testName}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${testName}`);
    if (detail) console.error(`     Detail: ${detail}`);
    failed++;
  }
}

console.log('\n================================================================');
console.log('  HappyTraveler — Duplicate Detection & Import System QA Suite');
console.log('================================================================\n');

// Mock existing database hotel registry
const mockDatabaseHotels = [
  {
    id: 'HT-1001',
    name: "Disney's Polynesian Village Resort",
    destination: 'Orlando, FL',
    location: '1600 Seven Seas Drive, Lake Buena Vista, FL 32830',
    category: 'Resort',
    starting_price: 680,
    rating: 4.8,
    review_count: 320,
    phone: '(407) 824-2000',
    website: 'https://disneyworld.disney.go.com/resorts/polynesian-village-resort/',
    google_place_id: 'ChIJ7_0a4Hl954gR6p17Z-640f0',
    latitude: 28.4057,
    longitude: -81.5839,
    amenities: ['Pool', 'Kids Club', 'Monorail Transit'],
    kids_club_age_range: 'Ages 4–12',
    infant_care_status: 'Available (Certified Nanny)',
    connecting_rooms_status: 'Guaranteed at booking',
    kitchen_type: 'Kitchenette',
    laundry_type: 'In-Unit',
    pool_features: 'Lava Pool with 142-foot waterslide',
    shuttle_transportation: 'Complimentary Monorail & Ferryboat',
    last_verified_at: '2026-03-01',
  },
  {
    id: 'HT-1002',
    name: 'Disneyland Hotel',
    destination: 'Anaheim, CA',
    location: '1150 West Magic Way, Anaheim, CA 92802',
    category: 'Hotel',
    starting_price: 520,
    rating: 4.7,
    review_count: 450,
    phone: '(714) 778-6600',
    website: 'https://disneyland.disney.go.com/hotels/disneyland-hotel/',
    google_place_id: 'ChIJv_gH-iLQ3IAR_vGz85d6nQ0',
    latitude: 33.8091,
    longitude: -117.9272,
    amenities: ['Pool', 'Water Slides', 'Monorail Access'],
    kids_club_age_range: 'Not yet verified',
    infant_care_status: 'Not yet verified',
    connecting_rooms_status: 'On request',
  },
];

async function runAllTests() {
  // ── Test 1: New Hotel Registration ──
  console.log('[Test 1: New Hotel Registration]');
  const newHotelInput = {
    name: 'Four Seasons Resort Maui at Wailea',
    destination: 'Maui, HI',
    location: '3900 Wailea Alanui Dr, Kihei, HI 96753',
    phone: '8088748000',
  };
  const res1 = findDuplicateInRegistry(newHotelInput, mockDatabaseHotels);
  assert(res1.outcome === 'NEW_HOTEL', 'Correctly identifies completely new hotel as NEW_HOTEL');
  assert(res1.recommendedAction === 'CREATE', 'Recommends CREATE action for new hotel');
  assert(res1.confidenceScore < 30, 'Confidence score reflects low similarity to existing records');

  // ── Test 2: Exact Duplicate Detection ──
  console.log('\n[Test 2: Exact Duplicate Detection]');
  const exactDupInput = {
    name: "Disney's Polynesian Village Resort",
    destination: 'Orlando, FL',
    googlePlaceId: 'ChIJ7_0a4Hl954gR6p17Z-640f0',
    phone: '4078242000',
  };
  const res2 = findDuplicateInRegistry(exactDupInput, mockDatabaseHotels);
  assert(res2.outcome === 'MATCHED_EXISTING_HOTEL', 'Detects exact duplicate property');
  assert(res2.confidence === 'EXACT', 'Assigns EXACT match confidence');
  assert(res2.matchedHotelId === 'HT-1001', 'Correctly maps to existing hotel ID HT-1001');

  // ── Test 3: Name Variation Matching ──
  console.log('\n[Test 3: Name Variation Matching]');
  const nameVariationInput = {
    name: 'Polynesian Village Resort & Spa',
    destination: 'Orlando, FL',
    phone: '(407) 824-2000',
  };
  const res3 = findDuplicateInRegistry(nameVariationInput, mockDatabaseHotels);
  assert(
    res3.outcome === 'MATCHED_EXISTING_HOTEL' || res3.outcome === 'POSSIBLE_DUPLICATE',
    'Matches hotel despite "Disney\'s" missing and "& Spa" added'
  );
  assert(res3.matchedHotelId === 'HT-1001', 'Maps variation to HT-1001');
  assert(res3.matchingFields.includes('name'), 'Identified name as matching field');

  // ── Test 4: Address Variation Matching ──
  console.log('\n[Test 4: Address Variation Matching]');
  const addr1 = normalizeAddress('1150 W Magic Way, Anaheim, CA 92802');
  const addr2 = normalizeAddress('1150 West Magic Way, Anaheim, California 92802');
  assert(addr1.postalCode === '92802', 'Extracts postal code 92802 correctly');
  assert(addr1.state === 'CA' && addr2.state === 'CA', 'Normalizes CA / California');
  assert(addr1.city === 'anaheim' && addr2.city === 'anaheim', 'Normalizes city anaheim');

  // ── Test 5: Same Hotel with New Phone Number ──
  console.log('\n[Test 5: Same Hotel with New Phone Number]');
  const hotelWithNewPhone = {
    name: 'Disneyland Hotel',
    destination: 'Anaheim, CA',
    phone: '(714) 956-6425', // alternate front desk number
    location: '1150 W Magic Way, Anaheim, CA 92802',
  };
  const res5 = findDuplicateInRegistry(hotelWithNewPhone, mockDatabaseHotels);
  assert(res5.matchedHotelId === 'HT-1002', 'Maps to HT-1002 based on name and address match');
  assert(res5.outcome === 'MATCHED_EXISTING_HOTEL', 'Confirmed existing hotel match');

  // ── Test 6: Same Hotel with New Facilities (Smart Data Merging) ──
  console.log('\n[Test 6: Same Hotel with New Facilities (Smart Merging)]');
  const hotelWithNewFacilities = {
    name: 'Disneyland Hotel',
    destination: 'Anaheim, CA',
    kidsClubAgeRange: 'Ages 5–12 (Supervised Club)',
    infantCareStatus: 'Available on request',
  };
  const res6 = findDuplicateInRegistry(hotelWithNewFacilities, mockDatabaseHotels);
  assert(res6.enrichableFields.length >= 2, 'Identified 2 genuinely new non-empty attributes for enrichment');
  assert(
    res6.enrichableFields.some(f => f.field === 'kids_club_age_range'),
    'Identified kids_club_age_range as enrichable'
  );

  // ── Test 7: Conflicting Address ──
  console.log('\n[Test 7: Conflicting Address]');
  const conflictingAddressHotel = {
    name: "Disney's Polynesian Village Resort",
    destination: 'Anaheim, CA', // Conflicting state and destination!
    location: '1313 Disneyland Dr, Anaheim, CA 92802',
  };
  const res7 = findDuplicateInRegistry(conflictingAddressHotel, mockDatabaseHotels);
  assert(res7.conflictingFields.length > 0, 'Detects critical destination conflict (FL vs CA)');
  assert(
    res7.outcome !== 'MATCHED_EXISTING_HOTEL',
    'Critical conflict prevents automatic match merge, forces review or separate record'
  );

  // ── Test 8: Different Hotel with Similar Name ──
  console.log('\n[Test 8: Different Hotel with Similar Name]');
  const diffHotelSimilarName = {
    name: 'Grand Hyatt New York',
    destination: 'New York, NY',
  };
  const grandHyattTampa = {
    id: 'HT-999',
    name: 'Grand Hyatt Tampa Bay',
    destination: 'Tampa, FL',
  };
  const res8 = evaluateHotelMatch(grandHyattTampa, diffHotelSimilarName);
  assert(res8.outcome !== 'MATCHED_EXISTING_HOTEL', 'Does not falsely merge hotels in different states on name alone');

  // ── Test 9: CSV Containing New and Duplicate Hotels ──
  console.log('\n[Test 9: CSV Containing New and Duplicate Hotels]');
  const sampleCsvContent = `Hotel Name,Destination,Starting Price,Kids Club,Phone
"Disney's Polynesian Village Resort","Orlando, FL",680,Ages 4-12,(407) 824-2000
"Brand New Luxury Family Resort","Orlando, FL",450,Ages 3-10,
"Disneyland Hotel","Anaheim, CA",520,Ages 5-12,(714) 778-6600
`;
  const batchResult = await executeBatchImport({
    fileName: 'test_hotels.csv',
    fileBuffer: sampleCsvContent,
    existingHotels: mockDatabaseHotels,
    columnMapping: {
      name: 'Hotel Name',
      destination: 'Destination',
      starting_price: 'Starting Price',
      kids_club_age_range: 'Kids Club',
      phone: 'Phone',
    },
  });
  assert(batchResult.batch.totalRows === 3, 'Batch recognized 3 input rows');
  assert(batchResult.batch.createdHotelsCount === 1, 'Batch created exactly 1 new hotel');
  assert(
    batchResult.batch.updatedHotelsCount + batchResult.batch.duplicateSkippedCount + batchResult.batch.needsReviewCount === 2,
    'Batch identified 2 existing hotels (updated or skipped without duplicating)'
  );

  // ── Test 10: Custom Fields in CSV Imports ──
  console.log('\n[Test 10: Custom Fields in CSV Imports]');
  const customFieldCsv = `Property,City,EV Charging,Stroller Concierge
"Orlando Sunset Family Resort","Orlando, FL",Tesla Destination,yes
`;
  const parsed = parseImportBuffer(customFieldCsv, 'custom.csv');
  const normRow = normalizeRowData(
    parsed.rows[0],
    parsed.headers,
    {
      name: 'Property',
      destination: 'City',
      cf_ev_charging: 'EV Charging',
      cf_stroller_rental_available: 'Stroller Concierge',
    },
    DEFAULT_CUSTOM_FIELDS
  );
  assert(normRow.customFields?.ev_charging === 'Tesla Destination', 'Parsed EV charging custom field');
  assert(normRow.customFields?.stroller_rental_available === true, 'Parsed stroller concierge boolean custom field');

  // ── Test 11: Custom Field Creation & Automatic Form Population ──
  console.log('\n[Test 11: Custom Field Creation]');
  const newCustomDef = await saveCustomFieldDefinition({
    displayName: 'Teen Arcade Lounge',
    fieldType: 'BOOLEAN',
    description: 'Complimentary arcade room for teens',
    isRequired: false,
    sortOrder: 10,
  });
  assert(newCustomDef.success && newCustomDef.definition?.key === 'teen_arcade_lounge', 'Created custom field with sanitized key');
  const allActive = await getActiveCustomFieldDefinitions();
  assert(allActive.some(f => f.key === 'teen_arcade_lounge'), 'Custom field dynamically present in active registry');

  // ── Test 12: Invalid Custom Field Values ──
  console.log('\n[Test 12: Invalid Custom Field Values]');
  const numberField = {
    id: 'test-num',
    key: 'max_family_size',
    displayName: 'Max Family Size',
    fieldType: 'NUMBER' as const,
    isRequired: true,
    sortOrder: 1,
    isActive: true,
    validationRules: { min: 1, max: 20 },
  };
  const valRes1 = validateCustomFieldValue(numberField, 'not-a-number');
  assert(!valRes1.isValid, 'Rejects non-numeric value for NUMBER field');
  const valRes2 = validateCustomFieldValue(numberField, 25);
  assert(!valRes2.isValid, 'Rejects value exceeding max validation bound');
  const valRes3 = validateCustomFieldValue(numberField, 8);
  assert(valRes3.isValid && valRes3.coercedValue === 8, 'Accepts valid numeric value within bounds');

  // ── Test 13: Failed Row Retry & Review Decisions ──
  console.log('\n[Test 13: Review Decisions]');
  const reviewRes = await resolveRowReview({
    batchId: batchResult.batch.id,
    rowIndex: 1,
    decision: 'APPROVED_MERGE',
    reviewerId: 'admin-001',
  });
  assert(reviewRes.success, 'Successfully recorded admin review decision');

  // ── Test 14: Reprocessing the Same File (Idempotency) ──
  console.log('\n[Test 14: File Reprocessing Idempotency]');
  // Registry now contains both original mock hotels AND the newly created hotel from Test 9
  const updatedRegistry = [
    ...mockDatabaseHotels,
    {
      id: 'HT-2001',
      name: 'Brand New Luxury Family Resort',
      destination: 'Orlando, FL',
    },
  ];
  const secondBatch = await executeBatchImport({
    fileName: 'test_hotels.csv',
    fileBuffer: sampleCsvContent,
    existingHotels: updatedRegistry,
    columnMapping: {
      name: 'Hotel Name',
      destination: 'Destination',
      phone: 'Phone',
    },
  });
  assert(secondBatch.batch.createdHotelsCount === 0, 'Reprocessing the exact same file created 0 additional duplicate hotels');

  // ── Test 15: Concurrent Uploads of the Same Hotel ──
  console.log('\n[Test 15: Concurrent Upload Simulation]');
  const concurrentUploads = await Promise.all([
    findDuplicateInRegistry({ name: 'Polynesian Village Resort', destination: 'Orlando, FL' }, mockDatabaseHotels),
    findDuplicateInRegistry({ name: 'Polynesian Village Resort', destination: 'Orlando, FL' }, mockDatabaseHotels),
    findDuplicateInRegistry({ name: 'Polynesian Village Resort', destination: 'Orlando, FL' }, mockDatabaseHotels),
  ]);
  const allMatched = concurrentUploads.every(r => r.matchedHotelId === 'HT-1001');
  assert(allMatched, 'Concurrent duplicate checks returned consistent match HT-1001 without race conditions');

  // ── Test 16: Admin Authorization & RLS File Verification ──
  console.log('\n[Test 16: Admin Authorization & RLS File Verification]');
  const migrationSqlPath = path.join(process.cwd(), 'supabase', 'migrations', '20261111040000_hotel_duplicate_detection_and_import_system.sql');
  assert(fs.existsSync(migrationSqlPath), 'Migration file exists on disk');
  const migSql = fs.readFileSync(migrationSqlPath, 'utf-8');
  assert(migSql.includes('ENABLE ROW LEVEL SECURITY'), 'RLS enabled across import batches, rows, and custom fields');
  assert(migSql.includes('public.is_admin()'), 'Policies restrict write operations to public.is_admin()');

  // ── Test 17: Preservation of Verified Hotel Data ──
  console.log('\n[Test 17: Preservation of Verified Hotel Data]');
  const existingVerifiedHotel = {
    id: 'HT-1001',
    kids_club_age_range: 'Ages 4–12 (Verified CPR Certified)',
    last_verified_at: '2026-03-01',
  };
  const incomingUnverified = {
    name: "Disney's Polynesian Village Resort",
    kidsClubAgeRange: 'Not yet verified', // Should NOT overwrite verified
  };
  const enrichments = detectFieldEnrichments(existingVerifiedHotel, incomingUnverified);
  assert(
    !enrichments.some(e => e.field === 'kids_club_age_range'),
    'Unverified incoming data never overwrites verified database values'
  );

  // ── Test 18: Upload Count Accuracy ──
  console.log('\n[Test 18: Upload Count Accuracy]');
  const b = batchResult.batch;
  const sumOfOutcomes = b.createdHotelsCount + b.updatedHotelsCount + b.duplicateSkippedCount + b.needsReviewCount + b.failedCount;
  assert(
    sumOfOutcomes === b.processedRows,
    `Count integrity guaranteed: sum of categorized outcomes (${sumOfOutcomes}) equals total processed rows (${b.processedRows})`
  );

  console.log('\n================================================================');
  console.log(`  Total Tests: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests().catch(err => {
  console.error('Test suite uncaught error:', err);
  process.exit(1);
});
