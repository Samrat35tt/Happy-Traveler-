/**
 * HappyTraveler — Cross-User Security & Data Isolation Test Suite (Phase 5 & 6)
 *
 * Tests BOTH:
 * 1. Live PostgreSQL + Supabase Auth two-user JWT isolation (User A, User B, Synthetic Admin, Anon).
 * 2. Direct Next.js API Route Handler authorization with real JWTs and spoofed headers/bodies.
 * 3. Simulated browser cache/account-switch lifecycle via lib/auth/client-cache.ts.
 *
 * Strictly uses isolated synthetic test accounts and synthetic records, and deletes all
 * synthetic test users & rows in `finally` without touching real customer data.
 */

import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';

// Load .env.local if not already populated in process.env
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
  console.error('Missing Supabase env vars in .env.local');
  process.exit(1);
}

let passed = 0;
let failed = 0;

function assert(category: 'LIVE_POSTGRES_RLS' | 'DIRECT_API_AUTH' | 'SIMULATED_CLIENT_CACHE', name: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  ✅ PASS [${category}]: ${name}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL [${category}]: ${name}`);
    if (detail) console.error(`     Detail: ${detail}`);
    failed++;
  }
}

async function runSuite() {
  console.log('\n================================================================');
  console.log('  HappyTraveler — Cross-User Security & Data Isolation Suite');
  console.log('================================================================\n');

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const supabaseAnon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const runSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const emailA = `sec_test_user_a_${runSuffix}@example.com`;
  const emailB = `sec_test_user_b_${runSuffix}@example.com`;
  const emailAdmin = `sec_test_admin_${runSuffix}@example.com`;
  const password = `SecTestPass!${runSuffix}#99`;

  let userAId: string | null = null;
  let userBId: string | null = null;
  let adminTestUserId: string | null = null;

  try {
    // Provision isolated synthetic users via Admin API
    const createA = await supabaseAdmin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Synthetic User A' },
    });
    const createB = await supabaseAdmin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Synthetic User B' },
    });
    const createAdm = await supabaseAdmin.auth.admin.createUser({
      email: emailAdmin,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Synthetic Admin' },
    });

    if (createA.error || !createA.data.user || createB.error || !createB.data.user || createAdm.error || !createAdm.data.user) {
      throw new Error('Failed to create synthetic test users');
    }

    userAId = createA.data.user.id;
    userBId = createB.data.user.id;
    adminTestUserId = createAdm.data.user.id;

    // Promote only synthetic admin test user's role in profiles to test admin non-bypass
    await supabaseAdmin
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', adminTestUserId);

    // Sign in User A, User B, and Synthetic Admin as independent Supabase clients with real JWTs
    const clientA: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const clientB: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const clientAdminUser: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const signA = await clientA.auth.signInWithPassword({ email: emailA, password });
    const signB = await clientB.auth.signInWithPassword({ email: emailB, password });
    const signAdm = await clientAdminUser.auth.signInWithPassword({ email: emailAdmin, password });

    if (!signA.data.session || !signB.data.session || !signAdm.data.session) {
      throw new Error('Failed to sign in synthetic test users for JWT sessions');
    }

    const tokenA = signA.data.session.access_token;
    const tokenB = signB.data.session.access_token;

    // Look up one legitimate public Active hotel_id for foreign-key-valid saved_hotels testing
    const { data: activeHotels, error: pubHotelErr } = await supabaseAnon
      .from('hotels')
      .select('id, name, status')
      .eq('status', 'Active')
      .limit(1);

    assert(
      'LIVE_POSTGRES_RLS',
      'Public active hotels catalog remains readable by anon client',
      !pubHotelErr && Array.isArray(activeHotels) && activeHotels.length > 0,
      pubHotelErr?.message
    );
    const sampleHotelId = activeHotels?.[0]?.id || 'hotel-test-id';

    const { data: userBHotels, error: userBHotelErr } = await clientB
      .from('hotels')
      .select('id, name, status')
      .eq('status', 'Active')
      .limit(1);

    assert(
      'LIVE_POSTGRES_RLS',
      'Public active hotels catalog remains readable by authenticated User B',
      !userBHotelErr && Array.isArray(userBHotels) && userBHotels.length > 0,
      userBHotelErr?.message
    );

    // ──────────────────────────────────────────────────────────────────────────
    // PART 1: LIVE POSTGRESQL & RLS ISOLATION (USER A vs USER B vs ADMIN vs ANON)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Part 1: Live PostgreSQL & Two-User JWT RLS Isolation]');

    // A creates synthetic records across all personal tables
    const { data: tripA, error: tripAErr } = await clientA
      .from('trips')
      .insert({
        user_id: userAId,
        title: `Synthetic Trip A ${runSuffix}`,
        destination: 'Orlando, FL',
        start_date: '2026-12-01',
        end_date: '2026-12-05',
        nights: 4,
        status: 'Planned',
      })
      .select()
      .single();

    assert('LIVE_POSTGRES_RLS', 'User A creates own trip', !tripAErr && !!tripA?.id, tripAErr?.message);

    const { data: savedA, error: savedAErr } = await clientA
      .from('saved_hotels')
      .insert({
        user_id: userAId,
        hotel_id: sampleHotelId,
        trip_id: tripA?.id || null,
        notes: `A-secret-note-${runSuffix}`,
      })
      .select()
      .single();

    assert('LIVE_POSTGRES_RLS', 'User A saves a hotel', !savedAErr && !!savedA?.id, savedAErr?.message);

    const { data: famA, error: famAErr } = await clientA
      .from('family_members')
      .insert({
        user_id: userAId,
        name: `Child A ${runSuffix}`,
        relationship: 'child',
        age: 7,
      })
      .select()
      .single();

    assert('LIVE_POSTGRES_RLS', 'User A adds own family member', !famAErr && !!famA?.id, famAErr?.message);

    const { data: sessA, error: sessAErr } = await clientA
      .from('chat_sessions')
      .insert({
        user_id: userAId,
        title: `Secret Chat A ${runSuffix}`,
      })
      .select()
      .single();

    assert('LIVE_POSTGRES_RLS', 'User A creates own chat session', !sessAErr && !!sessA?.id, sessAErr?.message);

    const { data: msgA, error: msgAErr } = await clientA
      .from('chat_messages')
      .insert({
        session_id: sessA!.id,
        user_id: userAId,
        sender: 'user',
        content: `Private prompt A ${runSuffix}`,
      })
      .select()
      .single();

    assert('LIVE_POSTGRES_RLS', 'User A creates own chat message', !msgAErr && !!msgA?.id, msgAErr?.message);

    // User B cross-user READ attempts
    const bReadSaved = await clientB.from('saved_hotels').select('*').eq('user_id', userAId);
    assert('LIVE_POSTGRES_RLS', 'User B cannot SELECT User A saved_hotels', !bReadSaved.error && (bReadSaved.data?.length ?? 0) === 0);

    const bReadTrips = await clientB.from('trips').select('*').eq('user_id', userAId);
    assert('LIVE_POSTGRES_RLS', 'User B cannot SELECT User A trips', !bReadTrips.error && (bReadTrips.data?.length ?? 0) === 0);

    const bReadFam = await clientB.from('family_members').select('*').eq('user_id', userAId);
    assert('LIVE_POSTGRES_RLS', 'User B cannot SELECT User A family_members', !bReadFam.error && (bReadFam.data?.length ?? 0) === 0);

    const bReadSess = await clientB.from('chat_sessions').select('*').eq('user_id', userAId);
    assert('LIVE_POSTGRES_RLS', 'User B cannot SELECT User A chat_sessions', !bReadSess.error && (bReadSess.data?.length ?? 0) === 0);

    const bReadMsg = await clientB.from('chat_messages').select('*').eq('session_id', sessA!.id);
    assert('LIVE_POSTGRES_RLS', 'User B cannot SELECT User A chat_messages', !bReadMsg.error && (bReadMsg.data?.length ?? 0) === 0);

    const bReadProf = await clientB.from('profiles').select('*').eq('id', userAId);
    assert('LIVE_POSTGRES_RLS', 'User B cannot SELECT User A profile', !bReadProf.error && (bReadProf.data?.length ?? 0) === 0);

    // User B cross-user UPDATE & DELETE attempts
    const bUpdateSaved = await clientB
      .from('saved_hotels')
      .update({ notes: 'HACKED_BY_B' })
      .eq('id', savedA!.id)
      .select();
    assert('LIVE_POSTGRES_RLS', 'User B UPDATE on User A saved_hotel affects 0 rows', (bUpdateSaved.data?.length ?? 0) === 0);

    const bDeleteSaved = await clientB
      .from('saved_hotels')
      .delete()
      .eq('id', savedA!.id)
      .select();
    assert('LIVE_POSTGRES_RLS', 'User B DELETE on User A saved_hotel affects 0 rows', (bDeleteSaved.data?.length ?? 0) === 0);

    const bDeleteTrip = await clientB.from('trips').delete().eq('id', tripA!.id).select();
    assert('LIVE_POSTGRES_RLS', 'User B DELETE on User A trip affects 0 rows', (bDeleteTrip.data?.length ?? 0) === 0);

    const bDeleteFam = await clientB.from('family_members').delete().eq('id', famA!.id).select();
    assert('LIVE_POSTGRES_RLS', 'User B DELETE on User A family_member affects 0 rows', (bDeleteFam.data?.length ?? 0) === 0);

    const bDeleteMsg = await clientB.from('chat_messages').delete().eq('id', msgA!.id).select();
    assert('LIVE_POSTGRES_RLS', 'User B DELETE on User A chat_message affects 0 rows', (bDeleteMsg.data?.length ?? 0) === 0);

    // Confirm User A's saved hotel row is untouched
    const verifyA = await clientA.from('saved_hotels').select('*').eq('id', savedA!.id).single();
    assert('LIVE_POSTGRES_RLS', 'User A saved_hotel intact after User B attack attempts', verifyA.data?.notes === `A-secret-note-${runSuffix}`);

    // Cross-user INSERT spoofing checks
    const bSpoofSavedUser = await clientB
      .from('saved_hotels')
      .insert({ user_id: userAId, hotel_id: sampleHotelId, notes: 'spoof' });
    assert('LIVE_POSTGRES_RLS', 'User B INSERT into saved_hotels with User A user_id denied by RLS', !!bSpoofSavedUser.error);

    const bSpoofSavedTrip = await clientB
      .from('saved_hotels')
      .insert({ user_id: userBId, hotel_id: sampleHotelId, trip_id: tripA!.id, notes: 'cross-trip-spoof' });
    assert('LIVE_POSTGRES_RLS', 'User B INSERT into saved_hotels linking User A trip_id denied by RLS', !!bSpoofSavedTrip.error);

    const bSpoofChatMsg = await clientB
      .from('chat_messages')
      .insert({ session_id: sessA!.id, user_id: userBId, sender: 'user', content: 'hijack' });
    assert('LIVE_POSTGRES_RLS', 'User B INSERT into chat_messages on User A session_id denied by RLS', !!bSpoofChatMsg.error);

    const bSpoofSearch = await clientB
      .from('search_queries')
      .insert({ query_text: 'test', user_id: userAId });
    assert('LIVE_POSTGRES_RLS', 'User B INSERT into search_queries with User A user_id denied by RLS', !!bSpoofSearch.error);

    // Synthetic Admin JWT must NOT see User A's personal rows under new RLS
    const admSaved = await clientAdminUser.from('saved_hotels').select('*').eq('user_id', userAId);
    const admTrips = await clientAdminUser.from('trips').select('*').eq('user_id', userAId);
    const admMsgs = await clientAdminUser.from('chat_messages').select('*').eq('session_id', sessA!.id);
    assert(
      'LIVE_POSTGRES_RLS',
      'Admin JWT cannot cross-read User A saved_hotels, trips, or chat_messages',
      (admSaved.data?.length ?? 0) === 0 && (admTrips.data?.length ?? 0) === 0 && (admMsgs.data?.length ?? 0) === 0
    );

    // Anon privilege revocation verification
    const anonSaved = await supabaseAnon.from('saved_hotels').select('*').limit(1);
    const anonTrips = await supabaseAnon.from('trips').select('*').limit(1);
    const anonFam = await supabaseAnon.from('family_members').select('*').limit(1);
    const anonProfiles = await supabaseAnon.from('profiles').select('*').limit(1);
    assert(
      'LIVE_POSTGRES_RLS',
      'Anon role denied table access on private tables (saved_hotels, trips, family_members, profiles)',
      !!anonSaved.error && !!anonTrips.error && !!anonFam.error && !!anonProfiles.error
    );

    // ──────────────────────────────────────────────────────────────────────────
    // PART 2: DIRECT API AUTHORIZATION TESTS (REAL JWTs + SPOOF HEADERS/BODIES)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Part 2: Direct API Route Handler Authorization & Anti-Spoofing Tests]');

    const { GET: familyGet, POST: familyPost } = await import('@/app/api/family/route');
    const { GET: familyIdGet, PATCH: familyIdPatch, DELETE: familyIdDelete } = await import('@/app/api/family/[familyId]/route');
    const { GET: familyCtxGet } = await import('@/app/api/family/[familyId]/context/route');
    const { GET: familyTripsGet, POST: familyTripsPost } = await import('@/app/api/family/[familyId]/trips/route');
    const { GET: familyTravGet } = await import('@/app/api/family/[familyId]/travelers/route');
    const { GET: userAcctGet } = await import('@/app/api/user/account/route');
    const { POST: userConsentPost } = await import('@/app/api/user/consent/route');
    const { POST: feedbackPost } = await import('@/app/api/feedback/route');
    const { POST: analyticsPost } = await import('@/app/api/analytics/events/route');

    // Unauthenticated & header-spoofed x-user-id requests must be rejected with 401
    const unauthFamRes = await familyGet(new NextRequest('http://localhost/api/family'));
    const spoofFamRes = await familyGet(
      new NextRequest('http://localhost/api/family', { headers: { 'x-user-id': userAId } })
    );
    const spoofAcctRes = await userAcctGet(
      new NextRequest('http://localhost/api/user/account', { headers: { 'x-user-id': userAId } })
    );
    const spoofConsentRes = await userConsentPost(
      new NextRequest('http://localhost/api/user/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userAId },
        body: JSON.stringify({ consentType: 'PRIVACY_POLICY', granted: true }),
      })
    );

    assert(
      'DIRECT_API_AUTH',
      'Unauthenticated & x-user-id spoofed calls to /api/family, /api/user/account, /api/user/consent return 401',
      unauthFamRes.status === 401 && spoofFamRes.status === 401 && spoofAcctRes.status === 401 && spoofConsentRes.status === 401
    );

    // User A creates a family with User A's real JWT
    const createFamRes = await familyPost(
      new NextRequest('http://localhost/api/family', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ displayName: `UserA Family ${runSuffix}` }),
      })
    );
    const createFamJson = await createFamRes.json();
    const aliceFamilyId = createFamJson?.family?.id;
    assert('DIRECT_API_AUTH', 'User A creates family with verified JWT (201)', createFamRes.status === 201 && !!aliceFamilyId);

    // User B lists families with User B's JWT -> must NOT see User A's family
    const listBRes = await familyGet(
      new NextRequest('http://localhost/api/family', {
        headers: { Authorization: `Bearer ${tokenB}` },
      })
    );
    const listBJson = await listBRes.json();
    assert(
      'DIRECT_API_AUTH',
      'User B GET /api/family does NOT expose User A family',
      listBRes.status === 200 && Array.isArray(listBJson.families) && !listBJson.families.some((f: any) => f.id === aliceFamilyId)
    );

    // User B cross-tenant access attempts against User A's familyId -> all denied with 403
    const bGetFam = await familyIdGet(
      new NextRequest(`http://localhost/api/family/${aliceFamilyId}`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
      { params: { familyId: aliceFamilyId } }
    );
    const bPatchFam = await familyIdPatch(
      new NextRequest(`http://localhost/api/family/${aliceFamilyId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ displayName: 'Hijacked' }),
      }),
      { params: { familyId: aliceFamilyId } }
    );
    const bDelFam = await familyIdDelete(
      new NextRequest(`http://localhost/api/family/${aliceFamilyId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
      { params: { familyId: aliceFamilyId } }
    );
    const bCtxFam = await familyCtxGet(
      new NextRequest(`http://localhost/api/family/${aliceFamilyId}/context`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
      { params: { familyId: aliceFamilyId } }
    );
    const bTripsGet = await familyTripsGet(
      new NextRequest(`http://localhost/api/family/${aliceFamilyId}/trips`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
      { params: { familyId: aliceFamilyId } }
    );
    const bTripsPost = await familyTripsPost(
      new NextRequest(`http://localhost/api/family/${aliceFamilyId}/trips`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ title: 'Hijack trip', destination: 'Miami' }),
      }),
      { params: { familyId: aliceFamilyId } }
    );
    const bTravGet = await familyTravGet(
      new NextRequest(`http://localhost/api/family/${aliceFamilyId}/travelers`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
      { params: { familyId: aliceFamilyId } }
    );

    assert(
      'DIRECT_API_AUTH',
      'User B denied (403) across GET/PATCH/DELETE /api/family/[id], /context, /trips, /travelers',
      bGetFam.status === 403 &&
        bPatchFam.status === 403 &&
        bDelFam.status === 403 &&
        bCtxFam.status === 403 &&
        bTripsGet.status === 403 &&
        bTripsPost.status === 403 &&
        bTravGet.status === 403
    );

    // User B's /api/user/account returns ONLY User B's ID
    const bAcctRes = await userAcctGet(
      new NextRequest('http://localhost/api/user/account', {
        headers: { Authorization: `Bearer ${tokenB}` },
      })
    );
    const bAcctJson = await bAcctRes.json();
    assert(
      'DIRECT_API_AUTH',
      'User B GET /api/user/account strictly returns User B profile ID',
      bAcctRes.status === 200 && bAcctJson?.profile?.id === userBId
    );

    // Spoofing body.userId = User A on /api/feedback while authenticated as User B
    const fbMarker = `sec_test_feedback_${runSuffix}`;
    const fbRes = await feedbackPost(
      new NextRequest('http://localhost/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenB}`,
          'x-forwarded-for': '203.0.113.45',
        },
        body: JSON.stringify({
          userId: userAId,
          hotelId: sampleHotelId,
          category: 'OTHER',
          comment: `Synthetic isolation verification ${fbMarker}`,
        }),
      })
    );
    const fbJson = await fbRes.json();
    assert(
      'DIRECT_API_AUTH',
      '/api/feedback ignores spoofed body.userId and binds strictly to authenticated JWT user B',
      fbRes.status === 201 && fbJson?.feedback?.userId === userBId
    );

    // Spoofing body.userId = User A on /api/analytics/events anonymously -> binds userId: null
    const analyticsRes = await analyticsPost(
      new NextRequest('http://localhost/api/analytics/events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.46',
        },
        body: JSON.stringify({
          eventName: 'HOTEL_SAVED',
          userId: userAId,
          anonymousSessionId: `anon_${runSuffix}`,
          properties: { hotelId: sampleHotelId },
        }),
      })
    );
    const analyticsJson = await analyticsRes.json();
    assert(
      'DIRECT_API_AUTH',
      '/api/analytics/events rejects unauthenticated userId spoofing (accepted with server userId, not User A)',
      analyticsRes.status === 200 &&
        analyticsJson.success === true &&
        analyticsJson.sanitizedEvent?.userId !== userAId
    );

    // ──────────────────────────────────────────────────────────────────────────
    // PART 3: FRONTEND CLIENT CACHE & ACCOUNT SWITCHING SIMULATION
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n[Part 3: Simulated Browser Cache & Account-Switching Isolation]');

    const createMemoryStorage = (): Storage => {
      const store = new Map<string, string>();
      return {
        get length() {
          return store.size;
        },
        clear() {
          store.clear();
        },
        getItem(key: string) {
          return store.has(key) ? store.get(key)! : null;
        },
        key(index: number) {
          return Array.from(store.keys())[index] ?? null;
        },
        removeItem(key: string) {
          store.delete(key);
        },
        setItem(key: string, value: string) {
          store.set(key, String(value));
        },
      };
    };

    const mockLocal = createMemoryStorage();
    const mockSession = createMemoryStorage();
    (globalThis as any).window = {};
    (globalThis as any).localStorage = mockLocal;
    (globalThis as any).sessionStorage = mockSession;

    const {
      CACHE_KEYS,
      writeUserScopedCache,
      readUserScopedCache,
      purgeOtherUserCaches,
      purgeAllUserClientCaches,
    } = await import('@/lib/auth/client-cache');

    // Simulate User A saving a hotel and chat session + stale legacy unscoped key present
    mockLocal.setItem('happytraveler_session_user', JSON.stringify({ id: userAId, email: emailA }));
    mockLocal.setItem('happytraveler_saved_hotels_v1', JSON.stringify([{ id: sampleHotelId, name: 'Legacy Leak Hotel' }]));
    mockSession.setItem('happytraveler_temp', 'secret-a');
    writeUserScopedCache(CACHE_KEYS.SAVED_HOTELS, userAId, [{ id: sampleHotelId, name: 'User A Saved Hotel' }]);
    writeUserScopedCache(CACHE_KEYS.TRIPS, userAId, [{ id: tripA!.id, title: 'User A Trip' }]);
    writeUserScopedCache(CACHE_KEYS.CHAT_SESSIONS, userAId, [{ id: sessA!.id, title: 'User A Chat' }]);

    // Case 1: User A logs out -> purgeAllUserClientCaches() -> User B logs in
    purgeAllUserClientCaches();
    assert(
      'SIMULATED_CLIENT_CACHE',
      'Logout purge wipes all happytraveler_* keys and sessionStorage',
      mockLocal.length === 0 && mockSession.length === 0
    );

    mockLocal.setItem('happytraveler_session_user', JSON.stringify({ id: userBId, email: emailB }));
    const bSavedAfterLogout = readUserScopedCache<any[]>(CACHE_KEYS.SAVED_HOTELS, userBId);
    const bTripsAfterLogout = readUserScopedCache<any[]>(CACHE_KEYS.TRIPS, userBId);
    const bChatsAfterLogout = readUserScopedCache<any[]>(CACHE_KEYS.CHAT_SESSIONS, userBId);
    assert(
      'SIMULATED_CLIENT_CACHE',
      'User B sees 0 saved hotels, trips, or chats after User A logout -> User B login',
      bSavedAfterLogout === null && bTripsAfterLogout === null && bChatsAfterLogout === null
    );

    // Case 2: Direct account switch without prior logout (A's scoped + legacy keys still in browser)
    writeUserScopedCache(CACHE_KEYS.SAVED_HOTELS, userAId, [{ id: sampleHotelId, name: 'User A Saved Hotel' }]);
    mockLocal.setItem('happytraveler_saved_hotels_v1', JSON.stringify([{ id: sampleHotelId, name: 'Legacy Leak Hotel' }]));
    mockLocal.setItem('happytraveler_session_user', JSON.stringify({ id: userBId, email: emailB }));

    purgeOtherUserCaches(userBId);
    const bSavedDirectSwitch = readUserScopedCache<any[]>(CACHE_KEYS.SAVED_HOTELS, userBId);
    const aKeyRemaining = mockLocal.getItem(`${CACHE_KEYS.SAVED_HOTELS}_${userAId}`);
    const legacyKeyRemaining = mockLocal.getItem('happytraveler_saved_hotels_v1');

    assert(
      'SIMULATED_CLIENT_CACHE',
      'Direct account switch purges legacy unscoped keys + User A scoped keys and exposes 0 items to User B',
      bSavedDirectSwitch === null && aKeyRemaining === null && legacyKeyRemaining === null
    );

    // Clean up synthetic feedback row written to DB if any
    await supabaseAdmin.from('user_feedback').delete().ilike('comment', `%${fbMarker}%`);
    // Clean up synthetic search_queries or analytics_events if persisted
    await supabaseAdmin.from('analytics_events').delete().eq('anonymous_session_id', `anon_${runSuffix}`);
  } finally {
    // Strictly clean up synthetic test users (cascades to profiles, saved_hotels, trips, family_members, chat_sessions, chat_messages)
    if (userAId) await supabaseAdmin.auth.admin.deleteUser(userAId);
    if (userBId) await supabaseAdmin.auth.admin.deleteUser(userBId);
    if (adminTestUserId) await supabaseAdmin.auth.admin.deleteUser(adminTestUserId);
  }

  console.log('\n================================================================');
  console.log(`  RESULT: ${passed} passed, ${failed} failed`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
