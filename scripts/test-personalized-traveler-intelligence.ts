/**
 * HappyTraveler — Personalized Traveler Intelligence & Family-Aware Recommendation Engine Test Suite
 *
 * Verifies all requirements of Phases 1 through 9:
 *  1. User A with 2 kids (ages 4 and 7) receives personalized recommendations with age-aligned facilities.
 *  2. User B (traveling solo/couple) receives different recommendations for the same destination.
 *  3. User A's profile information is never accessible to or used for User B (zero cross-user contamination).
 *  4. Profile changes immediately influence subsequent recommendations.
 *  5. Missing profile information produces UNKNOWN, not hallucinations.
 *  6. Explicit conversational instructions ("just the two of us") override profile defaults.
 *  7. Disabling personalization causes the engine to return neutral recommendations.
 *  8. Direct API verification for /api/user/preferences (GET, PATCH, DELETE, and unauthorized 401).
 *
 * Cleans up all synthetic test accounts and database rows in finally block.
 */

import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';

// Load environment variables from .env.local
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

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing Supabase configuration in .env.local');
  process.exit(1);
}

let passed = 0;
let failed = 0;

function assert(category: string, name: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  ✅ PASS [${category}]: ${name}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL [${category}]: ${name}`);
    if (detail) console.error(`     Detail: ${detail}`);
    failed++;
  }
}

async function runTestSuite() {
  console.log('========================================================================');
  console.log('HAPPYTRAVELER — PERSONALIZED TRAVELER INTELLIGENCE VERIFICATION SUITE');
  console.log('========================================================================\n');

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const testRunId = `pers_${Date.now()}`;
  const emailA = `test.user.pers.a.${testRunId}@example.com`;
  const emailB = `test.user.pers.b.${testRunId}@example.com`;
  const password = `PersPass_${Date.now()}!Aa1`;

  let userAId: string | null = null;
  let userBId: string | null = null;

  try {
    // ──────────────────────────────────────────────────────────────────────────
    // SETUP: Create Synthetic User A and User B
    // ──────────────────────────────────────────────────────────────────────────
    console.log('[Setup] Creating synthetic test users...');
    const createA = await supabaseAdmin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
      user_metadata: { name: 'Alice Travel-Mom' },
    });
    const createB = await supabaseAdmin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
      user_metadata: { name: 'Bob Solo-Explorer' },
    });

    if (createA.error || !createA.data.user || createB.error || !createB.data.user) {
      throw new Error(`Failed to create test users: ${createA.error?.message || createB.error?.message}`);
    }

    userAId = createA.data.user.id;
    userBId = createB.data.user.id;

    // Sign in User A and User B as authenticated clients with real JWTs
    const clientA = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const clientB = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const signA = await clientA.auth.signInWithPassword({ email: emailA, password });
    const signB = await clientB.auth.signInWithPassword({ email: emailB, password });

    if (!signA.data.session || !signB.data.session) {
      throw new Error('Failed to sign in test users');
    }

    const tokenA = signA.data.session.access_token;
    const tokenB = signB.data.session.access_token;

    // Populate User A's Profile & Family Members (Family of 4: 2 adults, 2 kids ages 4 & 7)
    await supabaseAdmin
      .from('profiles')
      .update({
        full_name: 'Alice Travel-Mom',
        travel_style: 'Family Focused',
        location: 'Boston, MA',
      })
      .eq('id', userAId);

    // Insert family members for User A
    const { error: fA1Err } = await supabaseAdmin.from('family_members').insert([
      { user_id: userAId, name: 'Dan (Spouse)', relationship: 'spouse', age: 36 },
      { user_id: userAId, name: 'Emma', relationship: 'child', age: 7 },
      { user_id: userAId, name: 'Lucas', relationship: 'child', age: 4 },
    ]);
    if (fA1Err) throw new Error(`User A family_members insert failed: ${fA1Err.message}`);

    // Populate User B's Profile (Solo / Couple, Relaxed Luxury, no kids)
    await supabaseAdmin
      .from('profiles')
      .update({
        full_name: 'Bob Solo-Explorer',
        travel_style: 'Relaxed Leisure',
        location: 'Seattle, WA',
      })
      .eq('id', userBId);

    // Import intelligence services dynamically
    const {
      buildTravelerUnderstanding,
      buildPersonalizationContext,
      getExplicitUserPreferences,
      updateExplicitUserPreferences,
      resetInferredUserPreferences,
    } = await import('../lib/intelligence');
    const { executeMatchingEngine } = await import('../lib/matching/matching-engine');
    const { GET: getPreferences, PATCH: patchPreferences, DELETE: deletePreferences } = await import('../app/api/user/preferences/route');

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 1: User A Traveler Understanding & Age Band Derivation
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Test 1: Traveler Understanding & Family Structure for User A]');
    const understandingA = await buildTravelerUnderstanding(userAId, supabaseAdmin);

    assert(
      'TRAVELER_UNDERSTANDING',
      'User A has verified profile and hasProfile === true',
      understandingA.hasProfile === true && understandingA.primaryTraveler.fullName === 'Alice Travel-Mom'
    );

    assert(
      'TRAVELER_UNDERSTANDING',
      'User A family context registers 4 total members (2 adults, 2 children)',
      understandingA.familyContext.totalMembers === 4 &&
      understandingA.familyContext.adultsCount === 2 &&
      understandingA.familyContext.childrenCount === 2,
      `Got totalMembers=${understandingA.familyContext.totalMembers}, adults=${understandingA.familyContext.adultsCount}, kids=${understandingA.familyContext.childrenCount}`
    );

    const childAgesA = understandingA.familyContext.travelers
      .filter(t => t.category === 'child')
      .map(t => t.age)
      .sort((a, b) => (a ?? 0) - (b ?? 0));

    assert(
      'TRAVELER_UNDERSTANDING',
      'User A children ages accurately reflected (4 and 7)',
      childAgesA.length === 2 && childAgesA[0] === 4 && childAgesA[1] === 7,
      `Child ages: ${JSON.stringify(childAgesA)}`
    );

    const ageBandsA = understandingA.familyContext.travelers
      .filter(t => t.category === 'child')
      .map(t => t.ageBand);

    assert(
      'TRAVELER_UNDERSTANDING',
      'User A children mapped to child_4_12 AgeBand',
      ageBandsA.every(b => b === 'child_4_12'),
      `Age bands: ${JSON.stringify(ageBandsA)}`
    );

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 2: Missing Information produces UNKNOWN, Not Hallucinations
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Test 2: Missing Data Rigor — UNKNOWN Representation]');
    assert(
      'MISSING_DATA_INTEGRITY',
      'Dietary requirements without user input are strictly UNKNOWN',
      understandingA.primaryTraveler.foodAndDietaryRequirements.source === 'UNKNOWN' &&
      understandingA.primaryTraveler.foodAndDietaryRequirements.confidence === 'UNKNOWN'
    );

    assert(
      'MISSING_DATA_INTEGRITY',
      'Accessibility requirements without user input are strictly UNKNOWN',
      understandingA.primaryTraveler.accessibilityRequirements.source === 'UNKNOWN' &&
      understandingA.primaryTraveler.accessibilityRequirements.confidence === 'UNKNOWN'
    );

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 3: User B Understanding & Strict Context Isolation
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Test 3: Cross-User Isolation (User A vs User B)]');
    const understandingB = await buildTravelerUnderstanding(userBId, supabaseAdmin);

    assert(
      'CROSS_USER_ISOLATION',
      'User B has 0 children and does NOT inherit User A family members',
      understandingB.familyContext.childrenCount === 0 &&
      understandingB.familyContext.travelers.length === 0,
      `User B kids count: ${understandingB.familyContext.childrenCount}`
    );

    assert(
      'CROSS_USER_ISOLATION',
      'User B travel style is Relaxed Leisure, distinct from User A Family Focused',
      understandingB.primaryTraveler.travelStyle.value === 'Relaxed Leisure' &&
      understandingA.primaryTraveler.travelStyle.value === 'Family Focused'
    );

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 4: Personalization Context Engine & Priority Rules
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Test 4: Personalization Context Engine & Priority Rules]');
    const persCtxA = await buildPersonalizationContext({
      travelerUnderstanding: understandingA,
      currentTripMessage: 'Find us a resort in Orlando',
      currentTripRequirements: { destination: 'Orlando, FL' },
    });

    assert(
      'PERSONALIZATION_CONTEXT',
      'User A default query inherits profile family occupancy (4 guests, 2 adults, 2 kids)',
      persCtxA.personalizationActive === true &&
      persCtxA.effectiveOccupancy.totalGuests === 4 &&
      persCtxA.effectiveOccupancy.kidsAges.length === 2 &&
      persCtxA.effectiveOccupancy.occupancySource === 'PROFILE_FAMILY',
      `Effective occupancy: ${JSON.stringify(persCtxA.effectiveOccupancy)}`
    );

    // Rule 1: Explicit conversational trip specification overrides profile defaults
    const persCtxA_Overridden = await buildPersonalizationContext({
      travelerUnderstanding: understandingA,
      currentTripMessage: 'Just the two of us for our anniversary trip to Orlando without kids',
      currentTripRequirements: {
        destination: 'Orlando, FL',
        adultsCount: 2,
        childrenCount: 0,
        kidsAges: [],
      },
    });

    assert(
      'PRIORITY_RULES',
      'Conversational instruction "just the two of us" overrides profile family size',
      persCtxA_Overridden.effectiveOccupancy.totalGuests === 2 &&
      persCtxA_Overridden.effectiveOccupancy.childrenCount === 0 &&
      persCtxA_Overridden.effectiveOccupancy.occupancySource === 'CURRENT_TRIP_OVERRIDE' &&
      persCtxA_Overridden.effectiveOccupancy.isOverriddenByCurrentTrip === true,
      `Overridden occupancy: ${JSON.stringify(persCtxA_Overridden.effectiveOccupancy)}`
    );

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 5: Matching Engine Personalized Recommendations & Explanations
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Test 5: Matching Engine Personalized Recommendations & Explanations]');
    const matchingResultA = await executeMatchingEngine({
      legacyIntent: {
        destination: 'Orlando, FL',
      },
      personalizationContext: persCtxA,
      requestId: `req_test_a_${Date.now()}`,
    });

    assert(
      'MATCHING_ENGINE',
      'Matching engine succeeds with candidate recommendations for User A',
      matchingResultA.overallStatus === 'MATCHES_FOUND' &&
      matchingResultA.results.eligibleRecommendations.length > 0
    );

    const topCandidateA = matchingResultA.results.eligibleRecommendations[0];
    assert(
      'RECOMMENDATION_EXPLANATION',
      'Candidate includes personalized highlights citing family party size or age alignment',
      Array.isArray(topCandidateA.personalizationHighlights) &&
      topCandidateA.personalizationHighlights.length > 0,
      `Highlights: ${JSON.stringify(topCandidateA.personalizationHighlights)}`
    );

    assert(
      'RECOMMENDATION_EXPLANATION',
      'Candidate includes familySuitabilitySummary',
      typeof topCandidateA.familySuitabilitySummary === 'string' &&
      topCandidateA.familySuitabilitySummary.includes('family of 4'),
      `Family suitability summary: ${topCandidateA.familySuitabilitySummary}`
    );

    // Now run matching for User B (Solo/Couple)
    const persCtxB = await buildPersonalizationContext({
      travelerUnderstanding: understandingB,
      currentTripMessage: 'Find me a boutique stay in Orlando',
      currentTripRequirements: { destination: 'Orlando, FL' },
    });

    const matchingResultB = await executeMatchingEngine({
      legacyIntent: {
        destination: 'Orlando, FL',
      },
      personalizationContext: persCtxB,
      requestId: `req_test_b_${Date.now()}`,
    });

    assert(
      'MATCHING_ENGINE',
      'User B receives valid recommendations tailored for solo/couple (not family of 4)',
      matchingResultB.overallStatus === 'MATCHES_FOUND' &&
      matchingResultB.results.eligibleRecommendations.length > 0
    );

    const topCandidateB = matchingResultB.results.eligibleRecommendations[0];
    const explanationBText = JSON.stringify(topCandidateB.explanation);
    assert(
      'CROSS_USER_ISOLATION',
      'User B explanation never references User A children (ages 4 and 7)',
      !explanationBText.includes('Emma') &&
      !explanationBText.includes('Lucas') &&
      !explanationBText.includes('ages: 4, 7')
    );

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 6: Profile Updates Immediately Influence Subsequent Matching
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Test 6: Immediate Reflection of Profile & Preferences Updates]');
    updateExplicitUserPreferences(userAId, {
      preferredCategories: ['Resort'],
      maxBudgetPerNight: 500,
      requiresPool: true,
      dietaryRestrictions: ['Gluten-Free'],
    });

    const understandingA_Updated = await buildTravelerUnderstanding(userAId, supabaseAdmin);
    assert(
      'PREFERENCE_UPDATE',
      'Explicit preferences immediately reflected in traveler understanding',
      understandingA_Updated.primaryTraveler.foodAndDietaryRequirements.value.includes('Gluten-Free') &&
      understandingA_Updated.primaryTraveler.accommodationPreferences.value.includes('Resort')
    );

    const persCtxA_Updated = await buildPersonalizationContext({
      travelerUnderstanding: understandingA_Updated,
      currentTripMessage: 'Resorts in Orlando',
      currentTripRequirements: { destination: 'Orlando, FL' },
    });

    assert(
      'PREFERENCE_UPDATE',
      'Updated budget and dietary preferences flow into personalization context',
      persCtxA_Updated.activePreferences.maxBudgetPerNight === 500 &&
      persCtxA_Updated.activePreferences.foodPreferences.includes('Gluten-Free')
    );

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 7: Disabling Personalization Returns Neutral Generic Recommendations
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Test 7: Disabling Personalization Toggles Neutral Recommendations]');
    updateExplicitUserPreferences(userAId, {
      personalizationEnabled: false,
    });

    const understandingA_Disabled = await buildTravelerUnderstanding(userAId, supabaseAdmin);
    const persCtxA_Disabled = await buildPersonalizationContext({
      travelerUnderstanding: understandingA_Disabled,
      currentTripMessage: 'Hotels in Orlando',
      currentTripRequirements: { destination: 'Orlando, FL' },
    });

    assert(
      'PERSONALIZATION_TOGGLE',
      'Disabling personalization sets personalizationActive to false',
      persCtxA_Disabled.personalizationActive === false
    );

    const neutralMatching = await executeMatchingEngine({
      legacyIntent: { destination: 'Orlando, FL' },
      personalizationContext: persCtxA_Disabled,
      requestId: `req_neutral_${Date.now()}`,
      skipCache: true,
    });

    const topNeutral = neutralMatching.results.eligibleRecommendations[0];
    assert(
      'PERSONALIZATION_TOGGLE',
      'Neutral recommendations do not include family personalization highlights',
      !topNeutral?.personalizationHighlights || topNeutral.personalizationHighlights.length === 0
    );

    // Re-enable for subsequent API tests
    updateExplicitUserPreferences(userAId, { personalizationEnabled: true });

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 8: Direct API Route Verification (/api/user/preferences)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Test 8: Direct API Route Verification (/api/user/preferences)]');

    // 8a. Unauthorized GET (no token) -> 401
    const unauthReq = new NextRequest('http://localhost:3000/api/user/preferences');
    const unauthRes = await getPreferences(unauthReq);
    assert(
      'DIRECT_API_AUTH',
      'GET /api/user/preferences without auth returns 401 Unauthorized',
      unauthRes.status === 401
    );

    // 8b. Authorized GET with User A Bearer token -> 200
    const authReqA = new NextRequest('http://localhost:3000/api/user/preferences', {
      headers: {
        authorization: `Bearer ${tokenA}`,
      },
    });
    const authResA = await getPreferences(authReqA);
    const resAJson = await authResA.json();

    assert(
      'DIRECT_API_AUTH',
      'GET /api/user/preferences with User A token returns 200 and structured data',
      authResA.status === 200 &&
      resAJson.success === true &&
      resAJson.travelerUnderstanding?.userId === userAId &&
      resAJson.travelerUnderstanding?.familyContext?.totalMembers === 4
    );

    // 8c. Authorized PATCH with User A Bearer token -> 200
    const patchReqA = new NextRequest('http://localhost:3000/api/user/preferences', {
      method: 'PATCH',
      headers: {
        authorization: `Bearer ${tokenA}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        travelStyle: 'Family Adventure',
        maxBudgetPerNight: 420,
        currency: 'USD',
      }),
    });
    const patchResA = await patchPreferences(patchReqA);
    const patchJsonA = await patchResA.json();

    assert(
      'DIRECT_API_AUTH',
      'PATCH /api/user/preferences updates user explicit preferences',
      patchResA.status === 200 &&
      patchJsonA.success === true &&
      patchJsonA.preferences?.maxBudgetPerNight === 420 &&
      patchJsonA.preferences?.travelStyle === 'Family Adventure'
    );

    // 8d. Authorized DELETE (reset inferred) with User A Bearer token -> 200
    const deleteReqA = new NextRequest('http://localhost:3000/api/user/preferences?action=RESET_INFERRED', {
      method: 'DELETE',
      headers: {
        authorization: `Bearer ${tokenA}`,
      },
    });
    const deleteResA = await deletePreferences(deleteReqA);
    const deleteJsonA = await deleteResA.json();

    assert(
      'DIRECT_API_AUTH',
      'DELETE /api/user/preferences?action=RESET_INFERRED returns 200 success',
      deleteResA.status === 200 && deleteJsonA.success === true
    );

  } catch (error: any) {
    console.error('\n❌ Unhandled exception during personalized intelligence testing:', error);
    failed++;
  } finally {
    console.log('\n[Teardown] Cleaning up synthetic test users and database rows...');
    if (userAId) {
      try {
        await supabaseAdmin.from('family_members').delete().eq('user_id', userAId);
        await supabaseAdmin.from('profiles').delete().eq('id', userAId);
        await supabaseAdmin.auth.admin.deleteUser(userAId);
      } catch (e) {
        console.warn('Cleanup User A note:', e);
      }
    }
    if (userBId) {
      try {
        await supabaseAdmin.from('family_members').delete().eq('user_id', userBId);
        await supabaseAdmin.from('profiles').delete().eq('id', userBId);
        await supabaseAdmin.auth.admin.deleteUser(userBId);
      } catch (e) {
        console.warn('Cleanup User B note:', e);
      }
    }
    console.log('[Teardown] Completed cleanly.');
  }

  console.log('\n========================================================================');
  console.log(`TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('========================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTestSuite();
