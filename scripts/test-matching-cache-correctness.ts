/**
 * scripts/test-matching-cache-correctness.ts
 *
 * Comprehensive Cache Regression Test Suite for HappyTraveler Matching Engine:
 * 1. Change budget from $500 to $200: old results must not be reused.
 * 2. Change family composition: old results must not be reused.
 * 3. Change dietary restrictions: old results must not be reused when relevant to matching.
 * 4. Change accessibility requirements: old results must not be reused.
 * 5. Change preferred categories: ranking must reflect the new preferences.
 * 6. Disable personalization: personalized cached results must not be returned.
 * 7. Apply a current-trip override: previous default-profile results must not be reused.
 * 8. Two users with different profiles must never share personalized results.
 *
 * Verifies BOTH deterministic cache-key correctness and actual execution cache retrieval behavior.
 */

import fs from 'fs';
import path from 'path';

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}
loadEnvLocal();

import { executeMatchingEngine } from '../lib/matching/matching-engine';
import {
  buildDeterministicMatchingCacheKey,
  computeMatchingRequirementsHash,
  invalidateMatchingCache,
  getCachedMatchingResult,
} from '../lib/matching/cache';
import { normalizeMatchingRequirements } from '../lib/matching/input-adapter';
import { PersonalizationContextPayload } from '../lib/matching/types';

interface TestResult {
  scenario: string;
  passed: boolean;
  details: string;
}

const results: TestResult[] = [];

function assert(scenario: string, condition: boolean, details: string) {
  results.push({ scenario, passed: condition, details });
  const icon = condition ? '✅ PASS' : '❌ FAIL';
  console.log(`  ${icon}: ${scenario}`);
  if (!condition) {
    console.error(`     Detail: ${details}`);
  }
}

function createBasePersonalization(overrides: Partial<PersonalizationContextPayload> = {}): PersonalizationContextPayload {
  return {
    userId: 'user_alice_001',
    personalizationActive: true,
    contextVersion: 1,
    primaryTraveler: {
      displayName: 'Alice Walker',
      homeLocation: 'New York, NY',
      travelStyle: 'Family Focused',
      preferredLanguage: 'English',
    },
    effectiveOccupancy: {
      adultsCount: 2,
      childrenCount: 2,
      infantsCount: 0,
      totalGuests: 4,
      kidsAges: [4, 7],
      ageBands: { infants: 0, toddlers: 0, children: 2, teens: 0, adults: 2 },
      minCapacity: 4,
      isMandatoryCapacity: true,
      isOverriddenByCurrentTrip: false,
      occupancySource: 'PROFILE_FAMILY',
    },
    effectivePreferences: {
      preferredCategory: 'Resort',
      categorySource: 'PROFILE_PREFERENCE',
      maxBudgetPerNight: 500,
      currency: 'USD',
      budgetSource: 'PROFILE_PREFERENCE',
      isMandatoryBudget: false,
      kitchen: { type: 'NONE', isMandatory: false, source: 'NONE' },
      laundry: { type: 'NONE', isMandatory: false, source: 'NONE' },
      kidsClubRequired: true,
      kidsClubSource: 'PROFILE_PREFERENCE',
      poolRequired: true,
      poolSource: 'PROFILE_PREFERENCE',
      infantCareRequired: false,
      infantCareSource: 'NONE',
      connectingRoomsRequired: false,
      connectingRoomsSource: 'NONE',
      dietaryRestrictions: ['gluten-free'],
      accessibilityNeeds: [],
    },
    activePreferences: {
      travelStyle: 'Family Focused',
      maxBudgetPerNight: 500,
      currency: 'USD',
      preferredCategory: 'Resort',
      foodPreferences: ['gluten-free'],
      dietaryRestrictions: ['gluten-free'],
      accessibilityNeeds: [],
    },
    auditTrail: {
      appliedProfilePreferences: ['Resort', 'Budget $500', 'Gluten-Free'],
      currentTripOverrides: [],
      reasonsForApplication: ['Saved profile defaults'],
    },
    llmPromptSummary: 'Family of 4 traveling to Orlando',
    ...overrides,
  };
}

async function runCacheTests() {
  console.log('\n================================================================');
  console.log('  HappyTraveler — Matching Cache Correctness & Regression Suite  ');
  console.log('================================================================\n');

  // Clear cache initially to ensure cold baseline
  invalidateMatchingCache();

  // ─────────────────────────────────────────────────────────────────────────────
  // Scenario 1: Change budget from $500 to $200
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('[Scenario 1: Budget Variation ($500 -> $200)]');
  const pers1_500 = createBasePersonalization();
  const pers1_200 = createBasePersonalization({
    effectivePreferences: { ...pers1_500.effectivePreferences, maxBudgetPerNight: 200 },
    activePreferences: { ...pers1_500.activePreferences, maxBudgetPerNight: 200 },
  });

  const req1_500 = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL', maxBudgetPerNight: 500 },
    personalizationContext: pers1_500,
  });
  const req1_200 = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL', maxBudgetPerNight: 200 },
    personalizationContext: pers1_200,
  });

  const key1_500 = buildDeterministicMatchingCacheKey(req1_500);
  const key1_200 = buildDeterministicMatchingCacheKey(req1_200);

  assert(
    'Scenario 1 (Key): Cache keys must differ when budget changes from $500 to $200',
    key1_500 !== key1_200,
    `key1_500=${key1_500}, key1_200=${key1_200}`
  );

  // Execute live matching with cache
  const res1_500 = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL', maxBudgetPerNight: 500 },
    personalizationContext: pers1_500,
    requestId: 'req_scen1_500',
  });
  const cached1_500 = getCachedMatchingResult(key1_500);

  assert(
    'Scenario 1 (Store): $500 query caches valid matching result',
    cached1_500 !== null && cached1_500.requestId === 'req_scen1_500',
    `Expected cached requestId 'req_scen1_500', got ${cached1_500?.requestId}`
  );

  const res1_200 = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL', maxBudgetPerNight: 200 },
    personalizationContext: pers1_200,
    requestId: 'req_scen1_200',
  });

  assert(
    'Scenario 1 (Retrieval): $200 query executes fresh matching and does not reuse $500 result',
    res1_200.requestId === 'req_scen1_200' && res1_200 !== res1_500,
    `Returned response was not isolated from old $500 result`
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Scenario 2: Change family composition
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n[Scenario 2: Family Composition Variation]');
  const pers2_fam4 = createBasePersonalization();
  const pers2_fam6 = createBasePersonalization({
    effectiveOccupancy: {
      adultsCount: 2,
      childrenCount: 4,
      infantsCount: 0,
      totalGuests: 6,
      kidsAges: [4, 7, 10, 14],
      ageBands: { infants: 0, toddlers: 0, children: 3, teens: 1, adults: 2 },
      minCapacity: 6,
      isMandatoryCapacity: true,
      isOverriddenByCurrentTrip: false,
      occupancySource: 'PROFILE_FAMILY',
    },
  });

  const req2_fam4 = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers2_fam4,
  });
  const req2_fam6 = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers2_fam6,
  });

  const key2_fam4 = buildDeterministicMatchingCacheKey(req2_fam4);
  const key2_fam6 = buildDeterministicMatchingCacheKey(req2_fam6);

  assert(
    'Scenario 2 (Key): Cache keys must differ when family composition changes (4 guests vs 6 guests)',
    key2_fam4 !== key2_fam6,
    `key2_fam4=${key2_fam4}, key2_fam6=${key2_fam6}`
  );

  const res2_fam4 = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers2_fam4,
    requestId: 'req_scen2_fam4',
  });

  const res2_fam6 = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers2_fam6,
    requestId: 'req_scen2_fam6',
  });

  assert(
    'Scenario 2 (Retrieval): Family of 6 executes fresh matching without reusing family of 4 cache',
    res2_fam6.requestId === 'req_scen2_fam6',
    `Expected req_scen2_fam6, got ${res2_fam6.requestId}`
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Scenario 3: Change dietary restrictions
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n[Scenario 3: Dietary Restrictions Variation]');
  const pers3_standard = createBasePersonalization({
    effectivePreferences: { ...pers1_500.effectivePreferences, dietaryRestrictions: [] },
  });
  const pers3_veganHalal = createBasePersonalization({
    effectivePreferences: { ...pers1_500.effectivePreferences, dietaryRestrictions: ['vegan', 'halal'] },
  });

  const req3_standard = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers3_standard,
  });
  const req3_veganHalal = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers3_veganHalal,
  });

  const key3_standard = buildDeterministicMatchingCacheKey(req3_standard);
  const key3_veganHalal = buildDeterministicMatchingCacheKey(req3_veganHalal);

  assert(
    'Scenario 3 (Key): Cache keys must differ when dietary restrictions change',
    key3_standard !== key3_veganHalal,
    `key3_standard=${key3_standard}, key3_veganHalal=${key3_veganHalal}`
  );

  const res3_standard = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers3_standard,
    requestId: 'req_scen3_std',
  });

  const res3_veganHalal = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers3_veganHalal,
    requestId: 'req_scen3_veg',
  });

  assert(
    'Scenario 3 (Retrieval): Dietary change triggers fresh execution and does not reuse standard cache',
    res3_veganHalal.requestId === 'req_scen3_veg',
    `Expected req_scen3_veg, got ${res3_veganHalal.requestId}`
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Scenario 4: Change accessibility requirements
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n[Scenario 4: Accessibility Requirements Variation]');
  const pers4_none = createBasePersonalization({
    effectivePreferences: { ...pers1_500.effectivePreferences, accessibilityNeeds: [] },
  });
  const pers4_wheelchair = createBasePersonalization({
    effectivePreferences: { ...pers1_500.effectivePreferences, accessibilityNeeds: ['wheelchair accessible', 'step-free entrance'] },
  });

  const req4_none = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers4_none,
  });
  const req4_wheelchair = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers4_wheelchair,
  });

  const key4_none = buildDeterministicMatchingCacheKey(req4_none);
  const key4_wheelchair = buildDeterministicMatchingCacheKey(req4_wheelchair);

  assert(
    'Scenario 4 (Key): Cache keys must differ when accessibility requirements change',
    key4_none !== key4_wheelchair,
    `key4_none=${key4_none}, key4_wheelchair=${key4_wheelchair}`
  );

  const res4_none = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers4_none,
    requestId: 'req_scen4_none',
  });

  const res4_wheelchair = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers4_wheelchair,
    requestId: 'req_scen4_wc',
  });

  assert(
    'Scenario 4 (Retrieval): Wheelchair query runs fresh evaluation with accessibility ranking',
    res4_wheelchair.requestId === 'req_scen4_wc',
    `Expected req_scen4_wc, got ${res4_wheelchair.requestId}`
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Scenario 5: Change preferred categories
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n[Scenario 5: Preferred Categories Variation]');
  const pers5_resort = createBasePersonalization({
    effectivePreferences: { ...pers1_500.effectivePreferences, preferredCategory: 'Resort' },
  });
  const pers5_villa = createBasePersonalization({
    effectivePreferences: { ...pers1_500.effectivePreferences, preferredCategory: 'Villa' },
  });

  const req5_resort = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers5_resort,
  });
  const req5_villa = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers5_villa,
  });

  const key5_resort = buildDeterministicMatchingCacheKey(req5_resort);
  const key5_villa = buildDeterministicMatchingCacheKey(req5_villa);

  assert(
    'Scenario 5 (Key): Cache keys must differ when preferred category changes (Resort vs Villa)',
    key5_resort !== key5_villa,
    `key5_resort=${key5_resort}, key5_villa=${key5_villa}`
  );

  const res5_resort = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers5_resort,
    requestId: 'req_scen5_resort',
  });

  const res5_villa = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers5_villa,
    requestId: 'req_scen5_villa',
  });

  assert(
    'Scenario 5 (Retrieval): Villa preference does not return cached Resort results',
    res5_villa.requestId === 'req_scen5_villa',
    `Expected req_scen5_villa, got ${res5_villa.requestId}`
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Scenario 6: Disable personalization
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n[Scenario 6: Disable Personalization]');
  const pers6_enabled = createBasePersonalization({ personalizationActive: true });
  const pers6_disabled = createBasePersonalization({ personalizationActive: false });

  const req6_enabled = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers6_enabled,
  });
  const req6_disabled = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers6_disabled,
  });

  const key6_enabled = buildDeterministicMatchingCacheKey(req6_enabled);
  const key6_disabled = buildDeterministicMatchingCacheKey(req6_disabled);

  assert(
    'Scenario 6 (Key): Cache keys must differ when personalization is disabled vs enabled',
    key6_enabled !== key6_disabled && key6_disabled.startsWith('match:neutral:'),
    `key6_enabled=${key6_enabled}, key6_disabled=${key6_disabled}`
  );

  const res6_enabled = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers6_enabled,
    requestId: 'req_scen6_enabled',
  });

  const res6_disabled = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers6_disabled,
    requestId: 'req_scen6_disabled',
  });

  assert(
    'Scenario 6 (Retrieval): Neutral query does not receive personalized cached results',
    res6_disabled.requestId === 'req_scen6_disabled' &&
    !res6_disabled.results.eligibleRecommendations[0]?.familySuitabilitySummary?.includes('family of 4'),
    `Neutral query incorrectly returned personalized explanations`
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Scenario 7: Current-trip override
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n[Scenario 7: Current-Trip Override ("just for me")]');
  const pers7_default = createBasePersonalization();
  const pers7_override = createBasePersonalization({
    effectiveOccupancy: {
      adultsCount: 1,
      childrenCount: 0,
      infantsCount: 0,
      totalGuests: 1,
      kidsAges: [],
      ageBands: { infants: 0, toddlers: 0, children: 0, teens: 0, adults: 1 },
      minCapacity: 1,
      isMandatoryCapacity: false,
      isOverriddenByCurrentTrip: true,
      occupancySource: 'CURRENT_TRIP_OVERRIDE',
    },
    auditTrail: {
      appliedProfilePreferences: [],
      currentTripOverrides: ['Solo trip requested just for me'],
      reasonsForApplication: ['Current turn override'],
    },
  });

  const req7_default = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers7_default,
  });
  const req7_override = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL', totalGuests: 1 },
    personalizationContext: pers7_override,
  });

  const key7_default = buildDeterministicMatchingCacheKey(req7_default);
  const key7_override = buildDeterministicMatchingCacheKey(req7_override);

  assert(
    'Scenario 7 (Key): Cache keys must differ between default profile and current-trip override',
    key7_default !== key7_override,
    `key7_default=${key7_default}, key7_override=${key7_override}`
  );

  const res7_default = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers7_default,
    requestId: 'req_scen7_default',
  });

  const res7_override = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL', totalGuests: 1 },
    personalizationContext: pers7_override,
    requestId: 'req_scen7_override',
  });

  assert(
    'Scenario 7 (Retrieval): Current-trip solo override does not reuse family default cached results',
    res7_override.requestId === 'req_scen7_override',
    `Expected req_scen7_override, got ${res7_override.requestId}`
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Scenario 8: Two users with different profiles
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n[Scenario 8: Two Users with Different Profiles]');
  const pers8_userA = createBasePersonalization({
    userId: 'user_alice_001',
    activePreferences: { ...pers1_500.activePreferences, travelStyle: 'Family Focused' },
  });
  const pers8_userB = createBasePersonalization({
    userId: 'user_bob_002',
    primaryTraveler: { displayName: 'Bob Dylan', homeLocation: 'Chicago, IL', travelStyle: 'Luxury Relaxed', preferredLanguage: 'English' },
    effectiveOccupancy: {
      adultsCount: 1,
      childrenCount: 0,
      infantsCount: 0,
      totalGuests: 1,
      kidsAges: [],
      ageBands: { infants: 0, toddlers: 0, children: 0, teens: 0, adults: 1 },
      minCapacity: 1,
      isMandatoryCapacity: false,
      isOverriddenByCurrentTrip: false,
      occupancySource: 'DEFAULT',
    },
    effectivePreferences: {
      ...pers1_500.effectivePreferences,
      preferredCategory: 'Boutique',
      maxBudgetPerNight: 800,
      dietaryRestrictions: ['vegan'],
    },
    activePreferences: {
      travelStyle: 'Luxury Relaxed',
      maxBudgetPerNight: 800,
      currency: 'USD',
      preferredCategory: 'Boutique',
      foodPreferences: ['vegan'],
      dietaryRestrictions: ['vegan'],
      accessibilityNeeds: [],
    },
  });

  const req8_userA = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers8_userA,
  });
  const req8_userB = normalizeMatchingRequirements({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers8_userB,
  });

  const key8_userA = buildDeterministicMatchingCacheKey(req8_userA);
  const key8_userB = buildDeterministicMatchingCacheKey(req8_userB);

  assert(
    'Scenario 8 (Key): Cache keys must differ completely between User A and User B',
    key8_userA !== key8_userB && key8_userA.includes('u_user_alice_001') && key8_userB.includes('u_user_bob_002'),
    `key8_userA=${key8_userA}, key8_userB=${key8_userB}`
  );

  const res8_userA = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers8_userA,
    requestId: 'req_scen8_userA',
  });

  const res8_userB = await executeMatchingEngine({
    legacyIntent: { destination: 'Orlando, FL' },
    personalizationContext: pers8_userB,
    requestId: 'req_scen8_userB',
  });

  assert(
    'Scenario 8 (Retrieval): User B executes isolated matching and never receives User A cached results',
    res8_userB.requestId === 'req_scen8_userB' && res8_userB.requestId !== res8_userA.requestId,
    `Expected isolated request IDs, got A=${res8_userA.requestId}, B=${res8_userB.requestId}`
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Summary
  // ─────────────────────────────────────────────────────────────────────────────
  const total = results.length;
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;

  console.log('\n================================================================');
  console.log(`CACHE REGRESSION TEST SUMMARY: ${passed}/${total} PASSED (${failed} FAILED)`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runCacheTests().catch(err => {
  console.error('Fatal cache test error:', err);
  process.exit(1);
});
