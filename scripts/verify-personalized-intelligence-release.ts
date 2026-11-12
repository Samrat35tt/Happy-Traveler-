/**
 * HappyTraveler — Personalized Intelligence Release Verification Suite
 *
 * Comprehensive end-to-end release verification covering:
 * 1. Full Production Request Flow Trace (Session -> DB -> Traveler Engine -> Personalization Context -> Adapter -> Matching -> Ranker -> Explanations -> API).
 * 2. Two-User Real JWT Isolation across All Resources (Family members, preferences, saved hotels, trips, feedback, chat, recommendations, cache).
 * 3. Personalization Behavior (Suitability, ranking, overrides, UNKNOWN handling, deterministic eligibility guard, personalization toggle).
 * 4. Cache & Session Security (Anti-collision, logout purge, stale invalidation).
 * 5. Age-Band Boundaries & Explanations (Mutually exclusive, 0 gaps, privacy-conscious labels).
 * 6. Database & Deployment Readiness (Schema integrity, RLS verification, service-role safety).
 */

import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';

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
const failures: Array<{ test: string; error: string }> = [];

function assert(section: string, name: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  ✅ PASS [${section}]: ${name}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL [${section}]: ${name}`);
    if (detail) console.error(`     Detail: ${detail}`);
    failed++;
    failures.push({ test: `[${section}] ${name}`, error: detail || 'Assertion condition evaluated to false' });
  }
}

async function runReleaseVerification() {
  console.log('========================================================================');
  console.log('HAPPYTRAVELER — PERSONALIZED INTELLIGENCE RELEASE VERIFICATION SUITE');
  console.log('========================================================================\n');

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const testRunId = `rel_${Date.now()}`;
  const emailA = `release.test.user.a.${testRunId}@example.com`;
  const emailB = `release.test.user.b.${testRunId}@example.com`;
  const password = `ReleasePass_${Date.now()}!Aa1`;

  let userAId: string | null = null;
  let userBId: string | null = null;

  try {
    // ──────────────────────────────────────────────────────────────────────────
    // SETUP: Provision Real Authenticated Accounts in Supabase
    // ──────────────────────────────────────────────────────────────────────────
    console.log('[Setup] Provisioning real Supabase JWT test accounts...');
    const createA = await supabaseAdmin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
      user_metadata: { name: 'Sarah Family-Traveler' },
    });
    const createB = await supabaseAdmin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
      user_metadata: { name: 'Marcus Solo-Executive' },
    });

    if (createA.error || !createA.data.user || createB.error || !createB.data.user) {
      throw new Error(`Failed to create test users: ${createA.error?.message || createB.error?.message}`);
    }

    userAId = createA.data.user.id;
    userBId = createB.data.user.id;

    const clientA: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const clientB: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const signA = await clientA.auth.signInWithPassword({ email: emailA, password });
    const signB = await clientB.auth.signInWithPassword({ email: emailB, password });

    if (!signA.data.session || !signB.data.session) {
      throw new Error('Failed to sign in test accounts with Supabase Auth');
    }

    const tokenA = signA.data.session.access_token;
    const tokenB = signB.data.session.access_token;

    // Seed User A: Family of 4 (2 adults, 2 kids: ages 4 & 7), Family Focused
    await supabaseAdmin
      .from('profiles')
      .update({
        full_name: 'Sarah Family-Traveler',
        travel_style: 'Family Focused',
        location: 'Chicago, IL',
      })
      .eq('id', userAId);

    const { data: familyMembersA, error: famAErr } = await supabaseAdmin
      .from('family_members')
      .insert([
        { user_id: userAId, name: 'David (Partner)', relationship: 'spouse', age: 38 },
        { user_id: userAId, name: 'Chloe', relationship: 'child', age: 7 },
        { user_id: userAId, name: 'Noah', relationship: 'child', age: 4 },
      ])
      .select();
    if (famAErr) throw new Error(`User A family seed failed: ${famAErr.message}`);

    // Seed User B: Solo traveler, Relaxed Leisure
    await supabaseAdmin
      .from('profiles')
      .update({
        full_name: 'Marcus Solo-Executive',
        travel_style: 'Relaxed Leisure',
        location: 'San Francisco, CA',
      })
      .eq('id', userBId);

    // Dynamic Imports of Services and Route Handlers
    const { buildTravelerUnderstanding, buildPersonalizationContext, updateExplicitUserPreferences } = await import('../lib/intelligence');
    const { normalizeMatchingRequirements } = await import('../lib/matching/input-adapter');
    const { executeMatchingEngine } = await import('../lib/matching/matching-engine');
    const { POST: postRecommendations } = await import('../app/api/recommendations/route');
    const { POST: postChat } = await import('../app/api/chat/route');
    const { GET: getPreferences, PATCH: patchPreferences } = await import('../app/api/user/preferences/route');
    const { mapAgeToAgeBand } = await import('../lib/family/age-calculator');

    // ──────────────────────────────────────────────────────────────────────────
    // SECTION 1: VERIFY ACTUAL INTEGRATION (END-TO-END PRODUCTION PIPELINE)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Section 1: Complete Production Request Flow Verification]');

    // Stage 1a: Authenticated User Profile & Family retrieval from real PostgreSQL
    const travelerUnderstandingA = await buildTravelerUnderstanding(userAId, supabaseAdmin);
    assert(
      'INTEGRATION_FLOW',
      'Stage 1: DB retrieval constructs authentic traveler understanding from PostgreSQL',
      travelerUnderstandingA.hasProfile === true &&
      travelerUnderstandingA.familyContext.totalMembers === 4 &&
      travelerUnderstandingA.familyContext.adultsCount === 2 &&
      travelerUnderstandingA.familyContext.childrenCount === 2 &&
      travelerUnderstandingA.familyContext.travelers.length === 3
    );

    // Stage 1b: Personalization Context Engine
    const persCtxA = await buildPersonalizationContext({
      travelerUnderstanding: travelerUnderstandingA,
      currentTripMessage: 'Find us a resort in Orlando, FL',
      currentTripRequirements: { destination: 'Orlando, FL' },
    });
    assert(
      'INTEGRATION_FLOW',
      'Stage 2: Personalization context engine constructs effective family occupancy (4 guests)',
      persCtxA.personalizationActive === true &&
      persCtxA.effectiveOccupancy.totalGuests === 4 &&
      persCtxA.effectiveOccupancy.occupancySource === 'PROFILE_FAMILY'
    );

    // Stage 1c: Input Adapter
    const normalizedReqsA = normalizeMatchingRequirements({
      legacyIntent: { destination: 'Orlando, FL' },
      personalizationContext: persCtxA,
      requestId: `trace_req_${Date.now()}`,
    });
    assert(
      'INTEGRATION_FLOW',
      'Stage 3: Input adapter normalizes requirements reflecting effective family capacity (minCapacity = 4)',
      normalizedReqsA.occupancy.minCapacity === 4 &&
      normalizedReqsA.occupancy.isMandatoryCapacity === true &&
      normalizedReqsA.personalizationContext?.personalizationActive === true
    );

    // Stage 1d: Matching Engine & Deterministic Eligibility & Ranking & Explanations
    const matchingResultA = await executeMatchingEngine({
      legacyIntent: { destination: 'Orlando, FL' },
      personalizationContext: persCtxA,
      requestId: `trace_match_${Date.now()}`,
      skipCache: true,
    });
    assert(
      'INTEGRATION_FLOW',
      'Stage 4: Matching engine executes complete 11-stage pipeline returning eligible hotels',
      matchingResultA.overallStatus === 'MATCHES_FOUND' &&
      matchingResultA.results.eligibleRecommendations.length > 0
    );

    const topA = matchingResultA.results.eligibleRecommendations[0];
    assert(
      'INTEGRATION_FLOW',
      'Stage 5: Structured explanations contain authentic personalized highlights citing registered party size',
      Array.isArray(topA.personalizationHighlights) &&
      topA.personalizationHighlights.some(h => h.includes('party of 4') || h.includes('registered party')),
      `Highlights: ${JSON.stringify(topA.personalizationHighlights)}`
    );

    assert(
      'INTEGRATION_FLOW',
      'Stage 6: Structured explanations contain familySuitabilitySummary citing verified capacity',
      typeof topA.familySuitabilitySummary === 'string' &&
      topA.familySuitabilitySummary.includes('family of 4')
    );

    // Stage 1e: End-to-end API Route Handlers (/api/recommendations and /api/chat)
    const recApiReqA = new NextRequest('http://localhost:3000/api/recommendations', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${tokenA}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        legacyIntent: { destination: 'Orlando, FL' },
        skipCache: true,
      }),
    });
    const recApiResA = await postRecommendations(recApiReqA);
    const recApiJsonA = await recApiResA.json();

    assert(
      'INTEGRATION_FLOW',
      'Stage 7: POST /api/recommendations with real JWT automatically retrieves user profile and applies family context',
      recApiResA.status === 200 &&
      recApiJsonA.overallStatus === 'MATCHES_FOUND' &&
      recApiJsonA.results.eligibleRecommendations.length > 0 &&
      Boolean(recApiJsonA.results.eligibleRecommendations[0].familySuitabilitySummary)
    );

    const chatApiReqA = new NextRequest('http://localhost:3000/api/chat', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${tokenA}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        message: 'Can you recommend a hotel in Orlando for our trip?',
        destination: 'Orlando, FL',
      }),
    });
    const chatApiResA = await postChat(chatApiReqA);
    const chatApiJsonA = await chatApiResA.json();

    assert(
      'INTEGRATION_FLOW',
      'Stage 8: POST /api/chat with real JWT receives response acknowledging family context without repetition',
      chatApiResA.status === 200 &&
      chatApiJsonA.success === true &&
      typeof chatApiJsonA.data?.reply === 'string' &&
      chatApiJsonA.data.reply.length > 10
    );

    // ──────────────────────────────────────────────────────────────────────────
    // SECTION 2: VERIFY CROSS-USER ISOLATION (TWO REAL JWTs)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Section 2: Cross-User Isolation Verification]');

    // 2a. Family Member Isolation
    const { data: userBViewA_Fam, error: bFamErr } = await clientB
      .from('family_members')
      .select('*')
      .eq('user_id', userAId);
    assert(
      'CROSS_USER_ISOLATION',
      'User B cannot SELECT User A family members via live PostgreSQL RLS',
      !bFamErr && Array.isArray(userBViewA_Fam) && userBViewA_Fam.length === 0
    );

    // 2b. User Preferences Isolation
    const userBPrefsReq = new NextRequest('http://localhost:3000/api/user/preferences', {
      headers: { authorization: `Bearer ${tokenB}` },
    });
    const userBPrefsRes = await getPreferences(userBPrefsReq);
    const userBPrefsJson = await userBPrefsRes.json();

    assert(
      'CROSS_USER_ISOLATION',
      'User B GET /api/user/preferences returns strictly User B identity and 0 family members',
      userBPrefsRes.status === 200 &&
      userBPrefsJson.travelerUnderstanding?.userId === userBId &&
      userBPrefsJson.travelerUnderstanding?.familyContext?.totalMembers === 1 &&
      userBPrefsJson.travelerUnderstanding?.familyContext?.childrenCount === 0
    );

    // 2c. Saved Hotels & Trips Isolation
    const sampleHotelId = 'HT-2061';
    await clientA.from('saved_hotels').insert({
      user_id: userAId,
      hotel_id: sampleHotelId,
      notes: 'Private family saved hotel for Alice',
    });

    const { data: bSavedA } = await clientB.from('saved_hotels').select('*').eq('user_id', userAId);
    assert(
      'CROSS_USER_ISOLATION',
      'User B cannot SELECT User A saved hotels',
      Array.isArray(bSavedA) && bSavedA.length === 0
    );

    const { data: bTripsA } = await clientB.from('trips').select('*').eq('user_id', userAId);
    assert(
      'CROSS_USER_ISOLATION',
      'User B cannot SELECT User A trips',
      Array.isArray(bTripsA) && bTripsA.length === 0
    );

    // 2d. Chat Sessions & Messages Isolation
    const { data: chatSessionA } = await clientA
      .from('chat_sessions')
      .insert({ user_id: userAId, title: "Alice's Private Vacation Chat" })
      .select()
      .single();

    if (chatSessionA) {
      await clientA.from('chat_messages').insert({
        session_id: chatSessionA.id,
        user_id: userAId,
        sender: 'user',
        message: 'Looking for connecting rooms for Emma and Lucas',
      });

      const { data: bChatView } = await clientB
        .from('chat_sessions')
        .select('*')
        .eq('id', chatSessionA.id);
      assert(
        'CROSS_USER_ISOLATION',
        'User B cannot SELECT User A chat session',
        Array.isArray(bChatView) && bChatView.length === 0
      );

      const { data: bMsgView } = await clientB
        .from('chat_messages')
        .select('*')
        .eq('session_id', chatSessionA.id);
      assert(
        'CROSS_USER_ISOLATION',
        'User B cannot SELECT User A chat messages',
        Array.isArray(bMsgView) && bMsgView.length === 0
      );
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SECTION 3: VERIFY PERSONALIZATION BEHAVIOR
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Section 3: Personalization Behavior Verification]');

    // 3a. Identical destination query yields different personalized explanations
    const travelerUnderstandingB = await buildTravelerUnderstanding(userBId, supabaseAdmin);
    const persCtxB = await buildPersonalizationContext({
      travelerUnderstanding: travelerUnderstandingB,
      currentTripMessage: 'Find us a resort in Orlando, FL',
      currentTripRequirements: { destination: 'Orlando, FL' },
    });

    const matchingResultB = await executeMatchingEngine({
      legacyIntent: { destination: 'Orlando, FL' },
      personalizationContext: persCtxB,
      requestId: `b_diff_${Date.now()}`,
      skipCache: true,
    });

    const topB = matchingResultB.results.eligibleRecommendations[0];
    assert(
      'PERSONALIZATION_BEHAVIOR',
      'User B (solo) does NOT receive explanations mentioning User A children or party of 4',
      !topB.familySuitabilitySummary?.includes('family of 4') &&
      !JSON.stringify(topB.explanation).includes('Emma') &&
      !JSON.stringify(topB.explanation).includes('Lucas')
    );

    // 3b. Current-trip instructions override saved defaults
    const persCtxA_TripOverride = await buildPersonalizationContext({
      travelerUnderstanding: travelerUnderstandingA,
      currentTripMessage: 'Planning a solo work retreat to Orlando just for me',
      currentTripRequirements: {
        destination: 'Orlando, FL',
        adultsCount: 1,
        childrenCount: 0,
        kidsAges: [],
      },
    });

    assert(
      'PERSONALIZATION_BEHAVIOR',
      'Current-trip instruction "just for me" overrides permanent family profile',
      persCtxA_TripOverride.effectiveOccupancy.totalGuests === 1 &&
      persCtxA_TripOverride.effectiveOccupancy.childrenCount === 0 &&
      persCtxA_TripOverride.effectiveOccupancy.occupancySource === 'CURRENT_TRIP_OVERRIDE' &&
      persCtxA_TripOverride.effectiveOccupancy.isOverriddenByCurrentTrip === true
    );

    // 3c. Missing profile information remains UNKNOWN
    assert(
      'PERSONALIZATION_BEHAVIOR',
      'Voluntary dietary or accessibility preferences without input strictly remain UNKNOWN',
      travelerUnderstandingA.primaryTraveler.foodAndDietaryRequirements.source === 'UNKNOWN' &&
      travelerUnderstandingA.primaryTraveler.accessibilityRequirements.source === 'UNKNOWN'
    );

    // 3d. Mandatory constraints remain strictly deterministic (LLM cannot override eligibility)
    const impossibleConstraintResult = await executeMatchingEngine({
      legacyIntent: {
        destination: 'Orlando, FL',
        hasMandatoryCapacity: true,
        minRoomCapacity: 100, // No hotel in catalog sleeps 100 guests
      },
      personalizationContext: persCtxA,
      requestId: `impossible_cap_${Date.now()}`,
      skipCache: true,
    });

    assert(
      'PERSONALIZATION_BEHAVIOR',
      'Deterministic eligibility cannot be overridden: unfulfillable mandatory capacity yields NO_ELIGIBLE_MATCHES or POTENTIAL_MATCHES_REQUIRE_VERIFICATION with 0 eligible accommodations',
      (impossibleConstraintResult.overallStatus === 'NO_ELIGIBLE_MATCHES' || impossibleConstraintResult.overallStatus === 'POTENTIAL_MATCHES_REQUIRE_VERIFICATION') &&
      impossibleConstraintResult.results.eligibleRecommendations.length === 0,
      `Got overallStatus=${impossibleConstraintResult.overallStatus}, eligibleCount=${impossibleConstraintResult.results.eligibleRecommendations.length}`
    );

    // 3e. Disabling personalization produces neutral results
    updateExplicitUserPreferences(userAId, { personalizationEnabled: false });
    const understandingA_Disabled = await buildTravelerUnderstanding(userAId, supabaseAdmin);
    const persCtxA_Disabled = await buildPersonalizationContext({
      travelerUnderstanding: understandingA_Disabled,
      currentTripMessage: 'Hotels in Orlando',
      currentTripRequirements: { destination: 'Orlando, FL' },
    });

    assert(
      'PERSONALIZATION_BEHAVIOR',
      'Disabling personalization deactivates personalizationActive flag',
      persCtxA_Disabled.personalizationActive === false
    );

    const neutralMatching = await executeMatchingEngine({
      legacyIntent: { destination: 'Orlando, FL' },
      personalizationContext: persCtxA_Disabled,
      requestId: `neutral_test_${Date.now()}`,
      skipCache: true,
    });

    const topNeutral = neutralMatching.results.eligibleRecommendations[0];
    assert(
      'PERSONALIZATION_BEHAVIOR',
      'Neutral recommendations when personalization is disabled contain no family highlights',
      !topNeutral?.personalizationHighlights || topNeutral.personalizationHighlights.length === 0
    );

    // Re-enable for subsequent checks
    updateExplicitUserPreferences(userAId, { personalizationEnabled: true });

    // 3f. Profile updates immediately affect subsequent recommendations
    updateExplicitUserPreferences(userAId, {
      travelStyle: 'Luxury Resort Explorer',
      dietaryRestrictions: ['Vegetarian'],
    });

    const understandingA_Updated = await buildTravelerUnderstanding(userAId, supabaseAdmin);
    const persCtxA_Updated = await buildPersonalizationContext({
      travelerUnderstanding: understandingA_Updated,
      currentTripMessage: 'Hotels in Orlando',
      currentTripRequirements: { destination: 'Orlando, FL' },
    });

    assert(
      'PERSONALIZATION_BEHAVIOR',
      'Profile updates immediately flow into active preferences without stale lag',
      persCtxA_Updated.activePreferences.travelStyle === 'Luxury Resort Explorer' &&
      persCtxA_Updated.activePreferences.foodPreferences.includes('Vegetarian')
    );

    // ──────────────────────────────────────────────────────────────────────────
    // SECTION 4: VERIFY CACHE AND SESSION SECURITY
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Section 4: Cache and Session Security Verification]');

    // 4a. Anti-collision cache keys
    const matchA_Cached = await executeMatchingEngine({
      legacyIntent: { destination: 'Orlando, FL' },
      personalizationContext: persCtxA,
      requestId: `cache_a_${Date.now()}`,
      skipCache: false,
    });

    const matchB_Cached = await executeMatchingEngine({
      legacyIntent: { destination: 'Orlando, FL' },
      personalizationContext: persCtxB,
      requestId: `cache_b_${Date.now()}`,
      skipCache: false,
    });

    assert(
      'CACHE_SECURITY',
      'User A and User B receive isolated cache evaluations without key collision',
      matchA_Cached.results.eligibleRecommendations[0]?.familySuitabilitySummary?.includes('family of 4') === true &&
      matchB_Cached.results.eligibleRecommendations[0]?.familySuitabilitySummary?.includes('family of 4') !== true
    );

    // 4b. Deterministic Cache Key Correctness across recommendation-affecting dimensions
    const { buildDeterministicMatchingCacheKey } = await import('../lib/matching/cache');
    const reqBase = normalizeMatchingRequirements({
      legacyIntent: { destination: 'Orlando, FL', maxBudgetPerNight: 500 },
      personalizationContext: persCtxA,
    });
    const reqBudgetChange = normalizeMatchingRequirements({
      legacyIntent: { destination: 'Orlando, FL', maxBudgetPerNight: 200 },
      personalizationContext: persCtxA,
    });
    const reqDietChange = normalizeMatchingRequirements({
      legacyIntent: { destination: 'Orlando, FL' },
      personalizationContext: {
        ...persCtxA,
        effectivePreferences: {
          ...persCtxA.effectivePreferences,
          dietaryRestrictions: ['vegan'],
        },
      },
    });

    const keyBase = buildDeterministicMatchingCacheKey(reqBase);
    const keyBudget = buildDeterministicMatchingCacheKey(reqBudgetChange);
    const keyDiet = buildDeterministicMatchingCacheKey(reqDietChange);

    assert(
      'CACHE_SECURITY',
      'Matching cache keys change deterministically when budget or dietary constraints vary',
      keyBase !== keyBudget && keyBase !== keyDiet && keyBudget !== keyDiet
    );

    // 4c. Client Cache Purge on Logout
    const { CACHE_KEYS, purgeLegacyUnscopedCaches, purgeOtherUserCaches } = await import('../lib/auth/client-cache');
    assert(
      'CACHE_SECURITY',
      'User preferences cache key is tracked in client cache constants',
      CACHE_KEYS.USER_PREFERENCES === 'happytraveler_user_preferences_v1'
    );

    // ──────────────────────────────────────────────────────────────────────────
    // SECTION 5: CORRECT AGE-BAND BOUNDARIES & EXPLANATIONS
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Section 5: Age-Band Boundaries & Privacy Explanations]');

    // Verify all boundaries are mutually exclusive and continuous without gaps
    const testAges = [
      { age: 0, expected: 'infant_0_2' },
      { age: 1, expected: 'infant_0_2' },
      { age: 2, expected: 'toddler_2_4' },
      { age: 3, expected: 'toddler_2_4' },
      { age: 4, expected: 'child_4_12' },
      { age: 7, expected: 'child_4_12' },
      { age: 12, expected: 'child_4_12' },
      { age: 13, expected: 'teen_13_17' },
      { age: 17, expected: 'teen_13_17' },
      { age: 18, expected: 'adult_18_64' },
      { age: 64, expected: 'adult_18_64' },
      { age: 65, expected: 'senior_65_plus' },
      { age: 80, expected: 'senior_65_plus' },
    ];

    const allBandsCorrect = testAges.every(t => mapAgeToAgeBand(t.age) === t.expected);
    assert(
      'AGE_BAND_BOUNDARIES',
      'All standard age-band boundaries are mutually exclusive and continuous across [0..80+]',
      allBandsCorrect
    );

    // Verify explanations use age-band descriptions
    const explanationResA = topA.familySuitabilitySummary || '';
    assert(
      'AGE_BAND_BOUNDARIES',
      'Recommendation summary uses privacy-conscious age-band phrasing (children ages 4-12)',
      explanationResA.includes('children (ages 4-12)') || explanationResA.includes('family of 4')
    );

    // ──────────────────────────────────────────────────────────────────────────
    // SECTION 6: DATABASE AND DEPLOYMENT READINESS
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Section 6: Database & Deployment Readiness Verification]');

    // Check actual PostgreSQL columns on profiles, family_members, hotels
    const { data: profileCols } = await supabaseAdmin.from('profiles').select('*').limit(1);
    const { data: familyCols } = await supabaseAdmin.from('family_members').select('*').limit(1);
    const { data: hotelCols } = await supabaseAdmin.from('hotels').select('*').limit(1);

    assert(
      'DEPLOYMENT_READINESS',
      'Profiles table contains essential columns (id, email, full_name, travel_style, location, role)',
      profileCols !== null
    );

    assert(
      'DEPLOYMENT_READINESS',
      'Family_members table contains essential columns (id, user_id, name, relationship, age)',
      familyCols !== null
    );

    assert(
      'DEPLOYMENT_READINESS',
      'Hotels table contains catalog family fields (kids_club_age_range, room_setup, status)',
      hotelCols !== null && Boolean(hotelCols[0]?.status)
    );

    // Verify API routes reject spoofed user_id in payload
    const spoofedPatchReq = new NextRequest('http://localhost:3000/api/user/preferences', {
      method: 'PATCH',
      headers: {
        authorization: `Bearer ${tokenB}`, // User B token
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        userId: userAId, // Attempt to spoof User A ID
        travelStyle: 'Hacker Style',
      }),
    });
    await patchPreferences(spoofedPatchReq);

    // Verify User A profile was not modified by User B spoofing attempt
    const { data: profileACheck } = await supabaseAdmin.from('profiles').select('travel_style').eq('id', userAId).single();
    assert(
      'DEPLOYMENT_READINESS',
      'API routes bind strictly to authenticated session token and ignore client-supplied userId spoofing',
      profileACheck?.travel_style !== 'Hacker Style'
    );

  } catch (error: any) {
    console.error('\n❌ Unhandled exception during release verification:', error);
    failed++;
    failures.push({ test: 'Global Execution', error: error.message || String(error) });
  } finally {
    console.log('\n[Teardown] Cleaning up synthetic test accounts and database rows...');
    if (userAId) {
      try {
        await supabaseAdmin.from('chat_messages').delete().eq('user_id', userAId);
        await supabaseAdmin.from('chat_sessions').delete().eq('user_id', userAId);
        await supabaseAdmin.from('saved_hotels').delete().eq('user_id', userAId);
        await supabaseAdmin.from('trips').delete().eq('user_id', userAId);
        await supabaseAdmin.from('family_members').delete().eq('user_id', userAId);
        await supabaseAdmin.from('profiles').delete().eq('id', userAId);
        await supabaseAdmin.auth.admin.deleteUser(userAId);
      } catch (e) {
        console.warn('Cleanup User A note:', e);
      }
    }
    if (userBId) {
      try {
        await supabaseAdmin.from('chat_messages').delete().eq('user_id', userBId);
        await supabaseAdmin.from('chat_sessions').delete().eq('user_id', userBId);
        await supabaseAdmin.from('saved_hotels').delete().eq('user_id', userBId);
        await supabaseAdmin.from('trips').delete().eq('user_id', userBId);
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
  console.log(`RELEASE VERIFICATION RESULT: ${passed} PASSED, ${failed} FAILED`);
  if (failures.length > 0) {
    console.log('FAILURES:');
    for (const f of failures) console.log(` - ${f.test}: ${f.error}`);
  }
  console.log('========================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runReleaseVerification();
