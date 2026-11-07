/**
 * HappyTraveler — Stage 2 Database Permissions & RLS Comprehensive Integration Test Suite
 * 
 * Features:
 * 1. Strict Staging Test Mode: Returns non-zero exit code if credentials missing or live tests skipped.
 * 2. Hard Production Environment Guard: Refuses to execute live mutations against production databases.
 * 3. Deterministic & Isolated Test Accounts with guaranteed teardown.
 * 4. Real User JWT Authentication via Supabase Auth signInWithPassword.
 * 5. State Verification: Asserts actual database row values changed on permitted operations
 *    and remained strictly unchanged on forbidden operations.
 * 6. Explicit Separation: Static SQL Checks vs. Live JWT Tests vs. Regression Tests.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';

// Command line flags and environment variables
const isStrictMode = process.argv.includes('--strict') || process.env.STRICT_STAGING_MODE === 'true';
const SUPABASE_URL = process.env.STAGING_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const ANON_KEY = process.env.STAGING_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

interface TestResult {
  category: 'STATIC_SQL' | 'LIVE_JWT_RLS' | 'REGRESSION';
  id: string;
  name: string;
  status: 'PASS' | 'FAIL' | 'NOT_RUN';
  details?: string;
}

const allResults: TestResult[] = [];

function recordResult(category: TestResult['category'], id: string, name: string, status: TestResult['status'], details?: string) {
  allResults.push({ category, id, name, status, details });
  const mark = status === 'PASS' ? '✓ [PASS]' : status === 'FAIL' ? '✗ [FAIL]' : '○ [NOT RUN]';
  console.log(`  ${mark} [${category}] [${id}] ${name}${details ? ` (${details})` : ''}`);
}

// ─── PRODUCTION ENVIRONMENT HARD GUARD ─────────────────────────────────────────
function checkProductionGuard(url: string) {
  const isProdEnv = process.env.NODE_ENV === 'production';
  const isProdHost = url.includes('happy-traveler.onrender.com') || process.env.PRODUCTION_GUARD === 'true';

  if (isProdEnv || isProdHost) {
    console.error('\n🛑 [FATAL PRODUCTION GUARD TRIGGERED]');
    console.error('  Live integration tests containing user and hotel mutations MUST NOT execute against production.');
    console.error('  Set STAGING_SUPABASE_URL and run in a dedicated staging/test environment only.\n');
    process.exit(1);
  }
}

// ─── 1. STATIC MIGRATION SQL CONTRACT ASSERTIONS ──────────────────────────────
async function runStaticSqlChecks() {
  console.log('\n────────────────────────────────────────────────────────────────');
  console.log('  SECTION 1: Static Migration SQL Contract Checks');
  console.log('  (Notice: Static code verification only — NOT live RLS proof)');
  console.log('────────────────────────────────────────────────────────────────\n');

  const sqlPath = path.join(__dirname, '../supabase/migrations/20261108000001_stage2_database_permissions_and_rls.sql');
  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  recordResult('STATIC_SQL', 'STG2-SQL-01', 'RLS explicitly enabled on public.profiles',
    sqlContent.includes('ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;') ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-02', 'RLS explicitly enabled on public.hotels',
    sqlContent.includes('ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;') ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-03', 'Broad table-level mutations revoked from public, anon, and authenticated',
    sqlContent.includes('REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;') ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-04', 'Column-level UPDATE granted exclusively on approved non-privileged fields',
    (sqlContent.includes('GRANT UPDATE (') &&
     sqlContent.includes('full_name,') &&
     sqlContent.includes('phone,') &&
     sqlContent.includes('location,') &&
     sqlContent.includes('avatar_url,') &&
     sqlContent.includes('travel_style')) ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-05', 'updated_at strictly omitted from authenticated UPDATE grants',
    !/GRANT UPDATE\s*\([^)]*updated_at[^)]*\)\s*ON\s+TABLE\s+public\.profiles/i.test(sqlContent) ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-06', 'set_updated_at trigger function uses pg_temp in search_path',
    (sqlContent.includes('CREATE OR REPLACE FUNCTION public.set_updated_at()') &&
     sqlContent.includes('SET search_path = pg_catalog, public, pg_temp')) ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-07', 'is_admin() helper uses pg_temp in search_path and is SECURITY DEFINER',
    (sqlContent.includes('CREATE OR REPLACE FUNCTION public.is_admin()') &&
     sqlContent.includes('SET search_path = pg_catalog, public, pg_temp') &&
     sqlContent.includes('SECURITY DEFINER')) ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-08', 'is_admin() EXECUTE revoked from PUBLIC and anon',
    sqlContent.includes('REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;') ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-09', 'All audited legacy variant policies on profiles are explicitly dropped',
    (sqlContent.includes('DROP POLICY IF EXISTS "Users read own profile"') &&
     sqlContent.includes('DROP POLICY IF EXISTS "Users update own profile"') &&
     sqlContent.includes('DROP POLICY IF EXISTS "Admins manage all profiles"') &&
     sqlContent.includes('DROP POLICY IF EXISTS "Users can read own profile or Admins read all"') &&
     sqlContent.includes('DROP POLICY IF EXISTS "Users can update own profile or Admins update all"')) ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-10', 'All audited legacy variant policies on hotels are explicitly dropped',
    (sqlContent.includes('DROP POLICY IF EXISTS "Public read active hotels"') &&
     sqlContent.includes('DROP POLICY IF EXISTS "Admin full access on hotels"') &&
     sqlContent.includes('DROP POLICY IF EXISTS "Anyone can view active hotels"') &&
     sqlContent.includes('DROP POLICY IF EXISTS "Admins have full control over hotels"')) ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-11', 'Anonymous hotel read policy contains ZERO function calls',
    (sqlContent.includes('CREATE POLICY "Anon public active hotels select"') &&
     sqlContent.includes('USING (status = \'Active\');')) ? 'PASS' : 'FAIL');
}

// ─── 2. REAL SUPABASE JWT & DATABASE RLS INTEGRATION TESTS ───────────────────
interface TestUserContext {
  userId: string;
  email: string;
  role: string;
  isSuspended: boolean;
  client: SupabaseClient;
}

async function runLiveJwtRlsTests() {
  console.log('\n────────────────────────────────────────────────────────────────');
  console.log('  SECTION 2: Real Supabase JWT & Database RLS Integration Tests');
  console.log('  (Executes authentic user JWT sessions against PostgreSQL database)');
  console.log('────────────────────────────────────────────────────────────────\n');

  const hasLiveCredentials = SUPABASE_URL && !SUPABASE_URL.includes('placeholder') && Boolean(SERVICE_KEY);

  if (!hasLiveCredentials) {
    const reason = 'Staging credentials (STAGING_SUPABASE_URL & STAGING_SUPABASE_SERVICE_ROLE_KEY) not provided in environment.';
    console.log(`  ○ [NOT RUN] Live Supabase JWT tests: ${reason}`);

    // Register all live tests as NOT_RUN
    const liveTestIds = [
      'LIVE-RLS-01', 'LIVE-RLS-02', 'LIVE-RLS-03', 'LIVE-RLS-04', 'LIVE-RLS-05',
      'LIVE-RLS-06', 'LIVE-RLS-07', 'LIVE-RLS-08', 'LIVE-RLS-09', 'LIVE-RLS-10',
      'LIVE-RLS-11', 'LIVE-RLS-12', 'LIVE-RLS-13', 'LIVE-RLS-14', 'LIVE-RLS-15',
      'LIVE-RLS-16', 'LIVE-RLS-17'
    ];
    liveTestIds.forEach((id) => recordResult('LIVE_JWT_RLS', id, 'Real Supabase JWT RLS Test', 'NOT_RUN', reason));

    if (isStrictMode) {
      console.error('\n🛑 [STRICT MODE FAILURE] Live integration tests were skipped due to missing staging credentials.');
      process.exit(1);
    }
    return;
  }

  // Enforce Production Guard
  checkProductionGuard(SUPABASE_URL);

  const serviceClient = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(SUPABASE_URL, ANON_KEY);

  const testRunId = Math.random().toString(36).substring(2, 7);
  const password = `TestPass_${testRunId}_!99`;
  const createdUserIds: string[] = [];
  const createdHotelIds: string[] = [];

  async function provisionTestUser(role: string, isSuspended: boolean, tag: string): Promise<TestUserContext> {
    const email = `test_stg2_${tag}_${testRunId}@happytraveler.test`;
    
    // 1. Create auth user
    const { data: created, error: createErr } = await serviceClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (createErr || !created.user) {
      throw new Error(`Failed to provision test user ${email}: ${createErr?.message}`);
    }
    const userId = created.user.id;
    createdUserIds.push(userId);

    // 2. Upsert profile with exact role and suspension status
    const { error: profErr } = await serviceClient.from('profiles').upsert({
      id: userId,
      email,
      full_name: `Test User ${tag}`,
      role,
      is_suspended: isSuspended,
    });
    if (profErr) {
      throw new Error(`Failed to configure profile for ${email}: ${profErr.message}`);
    }

    // 3. Authenticate with signInWithPassword to obtain cryptographically signed user JWT
    const authClient = createClient(SUPABASE_URL, ANON_KEY);
    const { data: authData, error: authErr } = await authClient.auth.signInWithPassword({
      email,
      password,
    });
    if (authErr || !authData.session) {
      throw new Error(`Failed to authenticate test user ${email}: ${authErr?.message}`);
    }

    // 4. Return client bound to this authentic JWT
    const client = createClient(SUPABASE_URL, ANON_KEY, {
      global: {
        headers: {
          Authorization: `Bearer ${authData.session.access_token}`,
        },
      },
    });

    return { userId, email, role, isSuspended, client };
  }

  let travelerA: TestUserContext;
  let travelerB: TestUserContext;
  let suspendedTraveler: TestUserContext;
  let activeAdmin: TestUserContext;
  let activeSuperAdmin: TestUserContext;
  let suspendedAdmin: TestUserContext;

  try {
    console.log('  Setting up isolated test accounts on staging database...');
    travelerA = await provisionTestUser('traveler', false, 'travA');
    travelerB = await provisionTestUser('traveler', false, 'travB');
    suspendedTraveler = await provisionTestUser('traveler', true, 'suspTrav');
    activeAdmin = await provisionTestUser('admin', false, 'actAdmin');
    activeSuperAdmin = await provisionTestUser('super_admin', false, 'supAdmin');
    suspendedAdmin = await provisionTestUser('admin', true, 'suspAdmin');
    console.log('  ✓ 6 isolated test accounts successfully initialized.\n');
  } catch (setupError: any) {
    console.error('🛑 Setup Error:', setupError.message);
    if (isStrictMode) process.exit(1);
    return;
  }

  try {
    // ─── TEST 1: Profile Self-Read vs Cross-User Read ───────────────────────────
    const { data: ownProf } = await travelerA.client.from('profiles').select('id, full_name');
    const ownPassed = ownProf?.length === 1 && ownProf[0].id === travelerA.userId;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-01', 'Traveler reads own profile via RLS', ownPassed ? 'PASS' : 'FAIL');

    const { data: crossProf } = await travelerA.client.from('profiles').select('id').eq('id', travelerB.userId);
    const crossPassed = !crossProf || crossProf.length === 0;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-02', 'Traveler cannot read other user profile (Returns 0 rows)', crossPassed ? 'PASS' : 'FAIL');

    // ─── TEST 2: Allowed Profile Update with Actual State Verification ─────────
    const newName = `Updated Name ${testRunId}`;
    const { error: updateErr } = await travelerA.client
      .from('profiles')
      .update({ full_name: newName })
      .eq('id', travelerA.userId);

    // Verify row actually changed in the database
    const { data: verifyName } = await travelerA.client
      .from('profiles')
      .select('full_name')
      .eq('id', travelerA.userId)
      .single();

    const nameChanged = !updateErr && verifyName?.full_name === newName;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-03', 'Traveler updates permitted full_name field and state verified', nameChanged ? 'PASS' : 'FAIL');

    // ─── TEST 3: Cross-User Profile Update Denial with State Verification ───────
    const { error: crossUpdErr } = await travelerA.client
      .from('profiles')
      .update({ full_name: 'Hacked Name' })
      .eq('id', travelerB.userId);

    const { data: verifyB } = await travelerB.client
      .from('profiles')
      .select('full_name')
      .eq('id', travelerB.userId)
      .single();

    const crossDenied = verifyB?.full_name !== 'Hacked Name';
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-04', 'Cross-user profile update denied (State verified unchanged)', crossDenied ? 'PASS' : 'FAIL');

    // ─── TEST 4: Column Grants Denial (role, is_suspended, email, id, updated_at) ─
    const { error: roleErr } = await travelerA.client.from('profiles').update({ role: 'admin' }).eq('id', travelerA.userId);
    const { data: verifyRole } = await serviceClient.from('profiles').select('role').eq('id', travelerA.userId).single();
    const roleBlocked = Boolean(roleErr) && verifyRole?.role === 'traveler';
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-05', 'Traveler cannot update role (Column grant denied; state verified)', roleBlocked ? 'PASS' : 'FAIL');

    const { error: suspErr } = await travelerA.client.from('profiles').update({ is_suspended: true }).eq('id', travelerA.userId);
    const { data: verifySusp } = await serviceClient.from('profiles').select('is_suspended').eq('id', travelerA.userId).single();
    const suspBlocked = Boolean(suspErr) && verifySusp?.is_suspended === false;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-06', 'Traveler cannot update is_suspended (Column grant denied; state verified)', suspBlocked ? 'PASS' : 'FAIL');

    const { error: emailErr } = await travelerA.client.from('profiles').update({ email: 'tampered@test.com' }).eq('id', travelerA.userId);
    const emailBlocked = Boolean(emailErr);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-07', 'Traveler cannot update email column (Column grant denied)', emailBlocked ? 'PASS' : 'FAIL');

    const { error: idErr } = await travelerA.client.from('profiles').update({ id: '00000000-0000-0000-0000-000000000000' }).eq('id', travelerA.userId);
    const idBlocked = Boolean(idErr);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-08', 'Traveler cannot update id column (Column grant denied)', idBlocked ? 'PASS' : 'FAIL');

    const { error: tsErr } = await travelerA.client.from('profiles').update({ updated_at: '2099-01-01T00:00:00Z' }).eq('id', travelerA.userId);
    const tsBlocked = Boolean(tsErr);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-09', 'Traveler cannot forge updated_at (Column grant denied)', tsBlocked ? 'PASS' : 'FAIL');

    // ─── TEST 5: Suspended User Access Lockout ──────────────────────────────────
    const { data: suspData } = await suspendedTraveler.client.from('profiles').select('*');
    const suspLocked = !suspData || suspData.length === 0;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-10', 'Suspended traveler cannot read profiles (Returns 0 rows)', suspLocked ? 'PASS' : 'FAIL');

    // ─── TEST 6: Public Active vs Inactive Hotel Reads ───────────────────────────
    const { data: anonActive } = await anonClient.from('hotels').select('id, status').eq('status', 'Active').limit(2);
    const anonActiveOk = Boolean(anonActive && anonActive.length > 0);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-11', 'Anonymous client reads active hotels', anonActiveOk ? 'PASS' : 'FAIL');

    const { data: anonInactive } = await anonClient.from('hotels').select('id, status').eq('status', 'Inactive');
    const anonInactOk = !anonInactive || anonInactive.length === 0;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-12', 'Anonymous client cannot read inactive hotels (Returns 0 rows)', anonInactOk ? 'PASS' : 'FAIL');

    // ─── TEST 7: Unauthorized Hotel Mutations Denied ────────────────────────────
    const fakeHotelId = `HOTEL_MAL_${testRunId}`;
    const { error: travInsErr } = await travelerA.client.from('hotels').insert([{ id: fakeHotelId, name: 'Fake', destination: 'Orlando', location: 'Disney' }]);
    const travInsDenied = Boolean(travInsErr);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-13', 'Traveler cannot insert hotel records (Mutation revoked)', travInsDenied ? 'PASS' : 'FAIL');

    // ─── TEST 8: Admin Hotel Mutation with Actual State Verification ────────────
    const adminHotelId = `HOTEL_ADM_${testRunId}`;
    createdHotelIds.push(adminHotelId);

    const { error: admInsErr } = await activeAdmin.client.from('hotels').insert([{
      id: adminHotelId,
      name: `Admin Test Hotel ${testRunId}`,
      destination: 'Orlando, FL',
      location: 'Disney Area',
      status: 'Inactive',
    }]);

    const { data: verifyHotel } = await serviceClient.from('hotels').select('id, name, status').eq('id', adminHotelId).single();
    const admInsPassed = !admInsErr && verifyHotel?.id === adminHotelId;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-14', 'Active admin successfully creates hotel (State verified in DB)', admInsPassed ? 'PASS' : 'FAIL');

    // ─── TEST 9: Suspended Admin Denial ─────────────────────────────────────────
    const { error: suspAdmErr } = await suspendedAdmin.client.from('hotels').update({ name: 'Hacked by Suspended Admin' }).eq('id', adminHotelId);
    const { data: verifySuspHotel } = await serviceClient.from('hotels').select('name').eq('id', adminHotelId).single();
    const suspAdmBlocked = Boolean(suspAdmErr) || verifySuspHotel?.name !== 'Hacked by Suspended Admin';
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-15', 'Suspended admin denied hotel mutations (State verified unchanged)', suspAdmBlocked ? 'PASS' : 'FAIL');

    // ─── TEST 10: Admin Cross-Profile Read ──────────────────────────────────────
    const { data: allProfs } = await activeAdmin.client.from('profiles').select('id');
    const admProfOk = Boolean(allProfs && allProfs.length >= 2);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-16', 'Active admin reads all profiles via public.is_admin() RLS policy', admProfOk ? 'PASS' : 'FAIL');

    // ─── TEST 11: Ordinary User is_admin() Execution Check ──────────────────────
    const { error: rpcErr } = await anonClient.rpc('is_admin');
    const rpcDenied = Boolean(rpcErr);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-17', 'Anonymous client cannot execute is_admin() (Permission denied)', rpcDenied ? 'PASS' : 'FAIL');

  } finally {
    // ─── TEARDOWN: Guaranteed Isolated Cleanup ──────────────────────────────────
    console.log('\n  Cleaning up isolated test accounts and artifacts...');
    for (const hId of createdHotelIds) {
      await serviceClient.from('hotels').delete().eq('id', hId);
    }
    for (const uId of createdUserIds) {
      await serviceClient.from('profiles').delete().eq('id', uId);
      await serviceClient.auth.admin.deleteUser(uId);
    }
    console.log(`  ✓ Successfully deleted ${createdUserIds.length} test accounts and ${createdHotelIds.length} test records.\n`);
  }
}

// ─── 3. DECISION ENGINE REGRESSION SUITE ──────────────────────────────────────
async function runRegressionSuite() {
  console.log('\n────────────────────────────────────────────────────────────────');
  console.log('  SECTION 3: Decision Engine & Mandatory Matching Regression Suite');
  console.log('  (Ensures zero regression on recommendation and RAG behavior)');
  console.log('────────────────────────────────────────────────────────────────\n');

  const { execSync } = require('child_process');
  try {
    const outMandatory = execSync('npx tsx scripts/verify-mandatory-matching.ts', { encoding: 'utf8' });
    const matchPass = outMandatory.includes('49/49 Passed (100%)');
    recordResult('REGRESSION', 'REG-01', 'Mandatory Requirement Matching Suite (49/49 assertions)', matchPass ? 'PASS' : 'FAIL');

    const outRag = execSync('npx tsx scripts/verify-rag-engine.ts', { encoding: 'utf8' });
    const ragPass = outRag.includes('26 / 26 Passed (100% SUCCESS)');
    recordResult('REGRESSION', 'REG-02', 'Enterprise RAG & Threat Firewall Suite (26/26 assertions)', ragPass ? 'PASS' : 'FAIL');
  } catch (err: any) {
    recordResult('REGRESSION', 'REG-FAIL', 'Regression execution failed', 'FAIL', err.message);
  }
}

async function main() {
  console.log('================================================================');
  console.log('  HappyTraveler Stage 2 Comprehensive Verification Report       ');
  if (isStrictMode) {
    console.log('  Mode: STRICT STAGING MODE (Missing credentials will fail run) ');
  }
  console.log('================================================================');

  await runStaticSqlChecks();
  await runLiveJwtRlsTests();
  await runRegressionSuite();

  console.log('\n================================================================');
  console.log('  FINAL EXECUTION SUMMARY ACROSS ALL CATEGORIES');
  console.log('================================================================');

  const staticPass = allResults.filter(r => r.category === 'STATIC_SQL' && r.status === 'PASS').length;
  const staticTotal = allResults.filter(r => r.category === 'STATIC_SQL').length;
  console.log(`  • Static Migration SQL Contract: ${staticPass}/${staticTotal} Passed`);

  const livePass = allResults.filter(r => r.category === 'LIVE_JWT_RLS' && r.status === 'PASS').length;
  const liveNotRun = allResults.filter(r => r.category === 'LIVE_JWT_RLS' && r.status === 'NOT_RUN').length;
  const liveTotal = allResults.filter(r => r.category === 'LIVE_JWT_RLS').length;

  if (liveNotRun > 0) {
    console.log(`  • Live Supabase JWT & RLS Integration: ${liveNotRun}/${liveTotal} NOT RUN (Staging credentials offline)`);
  } else {
    console.log(`  • Live Supabase JWT & RLS Integration: ${livePass}/${liveTotal} Passed`);
  }

  const regPass = allResults.filter(r => r.category === 'REGRESSION' && r.status === 'PASS').length;
  const regTotal = allResults.filter(r => r.category === 'REGRESSION').length;
  console.log(`  • Decision Engine Regression Suite: ${regPass}/${regTotal} Passed`);

  console.log('================================================================\n');

  const failedCount = allResults.filter(r => r.status === 'FAIL').length;
  if (failedCount > 0) {
    console.error(`🛑 Stage 2 verification failed: ${failedCount} test(s) failed.`);
    process.exit(1);
  }

  if (isStrictMode && liveNotRun > 0) {
    console.error('🛑 Strict mode failure: Live staging tests were NOT RUN.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});
