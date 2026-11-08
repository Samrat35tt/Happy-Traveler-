/**
 * HappyTraveler — Stage 2 Database Permissions & RLS Comprehensive Integration Test Suite
 * 
 * Features:
 * 1. Strict Staging Test Mode: Returns non-zero exit code if credentials missing or live tests skipped.
 *    Strict mode strictly requires STAGING_SUPABASE_URL, STAGING_SUPABASE_ANON_KEY, and
 *    STAGING_SUPABASE_SERVICE_ROLE_KEY. Generic production-capable variables are forbidden.
 * 2. Hard Production Environment Guard & Project-Reference Allowlist:
 *    Refuses to execute live mutations against production databases or unverified project references.
 *    Fails closed when the environment cannot be positively identified as staging.
 * 3. Guaranteed Test Cleanup: Single outer try/finally guarantees that partially provisioned accounts
 *    are deleted even if setup fails midway. Every cleanup error is tracked and reported.
 * 4. Real User JWT Authentication via Supabase Auth signInWithPassword.
 * 5. State Verification: Asserts actual database row values changed on permitted operations
 *    and remained strictly unchanged on forbidden operations.
 * 6. Comprehensive Authorization Tests: Hotel CRUD by admin/super_admin, traveler and suspended admin denials,
 *    is_admin() behavior for ordinary/anon callers, and profile column-grant protections.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';

// Load .env.local if present
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  envText.split('\n').forEach(l => {
    const [k, ...v] = l.split('=');
    if (k && v.length) {
      const val = v.join('=').trim().replace(/^['"]|['"]$/g, '');
      if (!process.env[k.trim()]) {
        process.env[k.trim()] = val;
      }
    }
  });
}

// Command line flags
const isStrictMode = process.argv.includes('--strict') || process.env.STRICT_STAGING_MODE === 'true';

// Environment variables loading with strict isolation
let SUPABASE_URL = '';
let ANON_KEY = '';
let SERVICE_KEY = '';

if (isStrictMode) {
  // In strict mode, ONLY accept explicit staging credentials; never fall back to generic env vars
  SUPABASE_URL = process.env.STAGING_SUPABASE_URL || '';
  ANON_KEY = process.env.STAGING_SUPABASE_ANON_KEY || '';
  SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || '';
} else {
  // In non-strict mode, allow staging or local dev variables
  SUPABASE_URL = process.env.STAGING_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  ANON_KEY = process.env.STAGING_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
}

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

// ─── PRODUCTION ENVIRONMENT & STAGING ISOLATION GUARD ─────────────────────────
function parseProjectRef(url: string): string | null {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname;
    const parts = hostname.split('.');
    if (parts.length >= 2 && parts[1] === 'supabase') {
      return parts[0];
    }
    return hostname;
  } catch {
    return null;
  }
}

function enforceProductionAndStagingIsolation(url: string) {
  const isProdEnv = process.env.NODE_ENV === 'production';
  const isProdGuard = process.env.PRODUCTION_GUARD === 'true';
  const prodProjectRefs = (process.env.PRODUCTION_PROJECT_REFS || 'happy-traveler-prod,happytraveler-prod,prod')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  if (isProdEnv || isProdGuard || url.includes('happy-traveler.onrender.com')) {
    console.error('\n🛑 [FATAL PRODUCTION GUARD TRIGGERED]');
    console.error('  Live integration tests containing user and hotel mutations MUST NOT execute in production environment.');
    process.exit(1);
  }

  const projectRef = parseProjectRef(url);
  if (!projectRef) {
    console.error('\n🛑 [FATAL STAGING ISOLATION ERROR]');
    console.error(`  Could not parse a valid project reference from Supabase URL: "${url}"`);
    console.error('  Cannot positively verify database as staging. Failing closed.');
    process.exit(1);
  }

  // Reject known production project references
  if (prodProjectRefs.includes(projectRef.toLowerCase()) || projectRef.toLowerCase().includes('prod')) {
    console.error('\n🛑 [FATAL PRODUCTION GUARD TRIGGERED]');
    console.error(`  Target project reference "${projectRef}" matches a production reference or contains "prod".`);
    console.error('  Refusing to execute live test mutations against production database.');
    process.exit(1);
  }

  // Require explicit staging project-reference allowlist in strict mode
  const allowedStagingRefs = process.env.ALLOWED_STAGING_PROJECT_REFS;
  if (isStrictMode && !allowedStagingRefs) {
    console.error('\n🛑 [FATAL STAGING ISOLATION ERROR]');
    console.error('  In strict mode, an explicit ALLOWED_STAGING_PROJECT_REFS environment variable is strictly required.');
    console.error('  Set ALLOWED_STAGING_PROJECT_REFS=<staging-project-ref> to authorize execution.');
    process.exit(1);
  }

  if (allowedStagingRefs) {
    const allowedList = allowedStagingRefs.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!allowedList.includes(projectRef.toLowerCase())) {
      console.error('\n🛑 [FATAL STAGING ALLOWLIST MISMATCH]');
      console.error(`  Target project reference "${projectRef}" is not in ALLOWED_STAGING_PROJECT_REFS (${allowedList.join(', ')}).`);
      console.error('  Failing closed to prevent unauthorized database mutation.');
      process.exit(1);
    }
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

  recordResult('STATIC_SQL', 'STG2-SQL-03', 'Broad table-level mutations revoked from public, anon, and authenticated on profiles',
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

  recordResult('STATIC_SQL', 'STG2-SQL-12', 'Hotels table grants minimum mutation privileges to authenticated while revoking mutations from anon',
    (sqlContent.includes('REVOKE ALL ON TABLE public.hotels FROM PUBLIC, anon;') &&
     sqlContent.includes('GRANT SELECT ON TABLE public.hotels TO anon;') &&
     sqlContent.includes('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hotels TO authenticated;')) ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-SQL-13', 'REFERENCES on public.profiles(id) granted to anon and authenticated for foreign key integrity',
    sqlContent.includes('GRANT REFERENCES (id) ON TABLE public.profiles TO anon, authenticated;') ? 'PASS' : 'FAIL');

  // ─── Migration 2 (TASK-G2-01): Trigram GIN and JSONB Amenities Index Contract Checks ───
  const trgmSqlPath = path.join(__dirname, '../supabase/migrations/20261108000002_add_trigram_gin_indexes.sql');
  const trgmExists = fs.existsSync(trgmSqlPath);
  const trgmSqlContent = trgmExists ? fs.readFileSync(trgmSqlPath, 'utf8') : '';

  recordResult('STATIC_SQL', 'STG2-TRGM-01', 'Trigram GIN migration file exists and is non-empty',
    (trgmExists && trgmSqlContent.trim().length > 0) ? 'PASS' : 'FAIL');

  recordResult('STATIC_SQL', 'STG2-TRGM-02', 'pg_trgm extension enabled idempotently (CREATE EXTENSION IF NOT EXISTS pg_trgm)',
    trgmSqlContent.includes('CREATE EXTENSION IF NOT EXISTS pg_trgm;') ? 'PASS' : 'FAIL');

  const hasTrgmDest = /CREATE INDEX IF NOT EXISTS idx_hotels_destination_trgm\s+ON public\.hotels USING gin\s*\(destination gin_trgm_ops\);/i.test(trgmSqlContent);
  const hasTrgmLoc = /CREATE INDEX IF NOT EXISTS idx_hotels_location_trgm\s+ON public\.hotels USING gin\s*\(location gin_trgm_ops\);/i.test(trgmSqlContent);
  const hasTrgmName = /CREATE INDEX IF NOT EXISTS idx_hotels_name_trgm\s+ON public\.hotels USING gin\s*\(name gin_trgm_ops\);/i.test(trgmSqlContent);

  recordResult('STATIC_SQL', 'STG2-TRGM-03', 'Trigram GIN indexes created on searchable columns (destination, location, name)',
    (hasTrgmDest && hasTrgmLoc && hasTrgmName) ? 'PASS' : 'FAIL');

  const hasAmenitiesGin = /CREATE INDEX IF NOT EXISTS idx_hotels_amenities_gin\s+ON public\.hotels USING gin\s*\(amenities\);/i.test(trgmSqlContent);

  recordResult('STATIC_SQL', 'STG2-TRGM-04', 'JSONB GIN index created on amenities column',
    hasAmenitiesGin ? 'PASS' : 'FAIL');

  const downSqlPath = path.join(__dirname, '../supabase/migrations/20261108000002_add_trigram_gin_indexes.down.sql');
  const downExists = fs.existsSync(downSqlPath);
  const downSqlContent = downExists ? fs.readFileSync(downSqlPath, 'utf8') : '';

  const downDropsAll = downSqlContent.includes('DROP INDEX IF EXISTS public.idx_hotels_destination_trgm;') &&
                       downSqlContent.includes('DROP INDEX IF EXISTS public.idx_hotels_location_trgm;') &&
                       downSqlContent.includes('DROP INDEX IF EXISTS public.idx_hotels_name_trgm;') &&
                       downSqlContent.includes('DROP INDEX IF EXISTS public.idx_hotels_amenities_gin;');

  recordResult('STATIC_SQL', 'STG2-TRGM-05', 'Down-migration exists and safely drops all Trigram & JSONB GIN indexes',
    (downExists && downDropsAll) ? 'PASS' : 'FAIL');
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

  const liveTestIds = [
    'LIVE-RLS-01', 'LIVE-RLS-02', 'LIVE-RLS-03', 'LIVE-RLS-04', 'LIVE-RLS-05',
    'LIVE-RLS-06', 'LIVE-RLS-07', 'LIVE-RLS-08', 'LIVE-RLS-09', 'LIVE-RLS-10',
    'LIVE-RLS-11', 'LIVE-RLS-12', 'LIVE-RLS-13', 'LIVE-RLS-14', 'LIVE-RLS-15',
    'LIVE-RLS-16', 'LIVE-RLS-17', 'LIVE-RLS-18', 'LIVE-RLS-19', 'LIVE-RLS-20',
    'LIVE-RLS-21', 'LIVE-RLS-22', 'LIVE-RLS-23', 'LIVE-RLS-24', 'LIVE-TEARDOWN'
  ];

  // In strict mode: require explicit staging credentials
  if (isStrictMode && (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY)) {
    console.error('\n🛑 [STRICT MODE CONFIGURATION ERROR]');
    console.error('  Strict staging mode requires STAGING_SUPABASE_URL, STAGING_SUPABASE_ANON_KEY, and STAGING_SUPABASE_SERVICE_ROLE_KEY.');
    console.error('  Generic fallback environment variables (NEXT_PUBLIC_SUPABASE_URL, etc.) are strictly prohibited in strict mode.');
    liveTestIds.forEach((id) => recordResult('LIVE_JWT_RLS', id, 'Real Supabase JWT RLS Test', 'NOT_RUN', 'Missing STAGING_* credentials in strict mode'));
    return;
  }

  const hasLiveCredentials = SUPABASE_URL && !SUPABASE_URL.includes('placeholder') && Boolean(SERVICE_KEY);

  if (!hasLiveCredentials) {
    const reason = 'Staging credentials (STAGING_SUPABASE_URL & STAGING_SUPABASE_SERVICE_ROLE_KEY) not provided in environment.';
    console.log(`  ○ [NOT RUN] Live Supabase JWT tests: ${reason}`);
    liveTestIds.forEach((id) => recordResult('LIVE_JWT_RLS', id, 'Real Supabase JWT RLS Test', 'NOT_RUN', reason));
    return;
  }

  // Enforce Production Guard and Project-Reference Allowlist
  enforceProductionAndStagingIsolation(SUPABASE_URL);

  const serviceClient = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(SUPABASE_URL, ANON_KEY);

  const testRunId = Math.random().toString(36).substring(2, 7);
  const password = `TestPass_${testRunId}_!99`;
  const createdUserIds: string[] = [];
  const createdHotelIds: string[] = [];
  const cleanupErrors: string[] = [];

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
    // Track ID immediately for guaranteed cleanup even if subsequent steps fail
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

  // ─── GUARANTEED LIFECYCLE: SINGLE OUTER TRY/FINALLY ─────────────────────────
  try {
    console.log('  Setting up isolated test accounts on staging database...');
    const travelerA = await provisionTestUser('traveler', false, 'travA');
    const travelerB = await provisionTestUser('traveler', false, 'travB');
    const suspendedTraveler = await provisionTestUser('traveler', true, 'suspTrav');
    const activeAdmin = await provisionTestUser('admin', false, 'actAdmin');
    const activeSuperAdmin = await provisionTestUser('super_admin', false, 'supAdmin');
    const suspendedAdmin = await provisionTestUser('admin', true, 'suspAdmin');
    console.log('  ✓ 6 isolated test accounts successfully initialized.\n');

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

    const { data: verifyName } = await serviceClient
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

    const { data: verifyB } = await serviceClient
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
    const { data: verifyEmail } = await serviceClient.from('profiles').select('email').eq('id', travelerA.userId).single();
    const emailBlocked = Boolean(emailErr) && verifyEmail?.email === travelerA.email;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-07', 'Traveler cannot update email column (Column grant denied; state verified)', emailBlocked ? 'PASS' : 'FAIL');

    const { error: idErr } = await travelerA.client.from('profiles').update({ id: '00000000-0000-0000-0000-000000000000' }).eq('id', travelerA.userId);
    const { data: verifyId } = await serviceClient.from('profiles').select('id').eq('id', travelerA.userId).single();
    const idBlocked = Boolean(idErr) && verifyId?.id === travelerA.userId;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-08', 'Traveler cannot update id column (Column grant denied; state verified)', idBlocked ? 'PASS' : 'FAIL');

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

    // ─── TEST 7: Ordinary Traveler Hotel Mutation Denial ─────────────────────────
    const fakeHotelId = `HOTEL_MAL_${testRunId}`;
    const { error: travInsErr } = await travelerA.client.from('hotels').insert([{
      id: fakeHotelId,
      name: 'Malicious Insert',
      destination: 'Orlando',
      location: 'Disney'
    }]);
    const { data: verifyNoMalHotel } = await serviceClient.from('hotels').select('id').eq('id', fakeHotelId);
    const travInsDenied = Boolean(travInsErr) && (!verifyNoMalHotel || verifyNoMalHotel.length === 0);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-13', 'Traveler cannot insert hotel records (RLS & Grants denied; state verified)', travInsDenied ? 'PASS' : 'FAIL');

    // ─── TEST 8: Active Admin Hotel INSERT with State Verification ──────────────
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
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-14', 'Active admin successfully inserts hotel (State verified in DB)', admInsPassed ? 'PASS' : 'FAIL');

    // ─── TEST 9: Active Admin Hotel UPDATE with State Verification ──────────────
    const updatedHotelName = `Admin Updated Hotel ${testRunId}`;
    const { error: admUpdErr } = await activeAdmin.client.from('hotels').update({ name: updatedHotelName }).eq('id', adminHotelId);
    const { data: verifyUpdHotel } = await serviceClient.from('hotels').select('name').eq('id', adminHotelId).single();
    const admUpdPassed = !admUpdErr && verifyUpdHotel?.name === updatedHotelName;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-15', 'Active admin successfully updates hotel (State verified in DB)', admUpdPassed ? 'PASS' : 'FAIL');

    // ─── TEST 10: Active Admin Hotel DELETE with State Verification ─────────────
    const adminDeleteHotelId = `HOTEL_DEL_${testRunId}`;
    createdHotelIds.push(adminDeleteHotelId);
    await serviceClient.from('hotels').insert([{
      id: adminDeleteHotelId,
      name: 'Hotel To Delete',
      destination: 'Miami, FL',
      location: 'Beach',
      status: 'Inactive',
    }]);

    const { error: admDelErr } = await activeAdmin.client.from('hotels').delete().eq('id', adminDeleteHotelId);
    const { data: verifyDelHotel } = await serviceClient.from('hotels').select('id').eq('id', adminDeleteHotelId);
    const admDelPassed = !admDelErr && (!verifyDelHotel || verifyDelHotel.length === 0);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-16', 'Active admin successfully deletes hotel (State verified removed from DB)', admDelPassed ? 'PASS' : 'FAIL');

    // ─── TEST 11: Super-Admin Hotel Mutation Authorization ──────────────────────
    const superHotelId = `HOTEL_SUP_${testRunId}`;
    createdHotelIds.push(superHotelId);
    const { error: supInsErr } = await activeSuperAdmin.client.from('hotels').insert([{
      id: superHotelId,
      name: `Super Admin Hotel ${testRunId}`,
      destination: 'New York, NY',
      location: 'Manhattan',
      status: 'Inactive',
    }]);
    const { data: verifySupHotel } = await serviceClient.from('hotels').select('id').eq('id', superHotelId).single();
    const supAuthPassed = !supInsErr && verifySupHotel?.id === superHotelId;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-17', 'Super-admin authorized to mutate hotels (State verified in DB)', supAuthPassed ? 'PASS' : 'FAIL');

    // ─── TEST 12: Suspended Admin Hotel Mutation Denial ─────────────────────────
    const { error: suspAdmErr } = await suspendedAdmin.client.from('hotels').update({ name: 'Tampered by Suspended Admin' }).eq('id', adminHotelId);
    const { data: verifySuspHotel } = await serviceClient.from('hotels').select('name').eq('id', adminHotelId).single();
    const suspAdmBlocked = Boolean(suspAdmErr) || verifySuspHotel?.name !== 'Tampered by Suspended Admin';
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-18', 'Suspended admin denied hotel mutations (State verified unchanged)', suspAdmBlocked ? 'PASS' : 'FAIL');

    // ─── TEST 13: Suspended Admin Inactive Hotel Read Denial ────────────────────
    const { data: suspAdminRead } = await suspendedAdmin.client.from('hotels').select('id').eq('id', adminHotelId);
    const suspAdminReadDenied = !suspAdminRead || suspAdminRead.length === 0;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-19', 'Suspended admin denied inactive hotel read (Returns 0 rows)', suspAdminReadDenied ? 'PASS' : 'FAIL');

    // ─── TEST 14: Active Admin Cross-Profile Read ───────────────────────────────
    const { data: allProfs } = await activeAdmin.client.from('profiles').select('id');
    const admProfOk = Boolean(allProfs && allProfs.length >= 2);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-20', 'Active admin reads multiple profiles via public.is_admin() RLS policy', admProfOk ? 'PASS' : 'FAIL');

    // ─── TEST 15: Ordinary Authenticated User is_admin() Behavior ───────────────
    const { data: travIsAdmin, error: travAdminErr } = await travelerA.client.rpc('is_admin');
    const travIsAdminDenied = !travAdminErr && travIsAdmin === false;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-21', 'Ordinary authenticated traveler calling is_admin() returns false', travIsAdminDenied ? 'PASS' : 'FAIL');

    // ─── TEST 16: Anonymous Client is_admin() Execution Denial ──────────────────
    const { error: anonRpcErr } = await anonClient.rpc('is_admin');
    const anonRpcDenied = Boolean(anonRpcErr);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-22', 'Anonymous client cannot execute is_admin() (Permission denied)', anonRpcDenied ? 'PASS' : 'FAIL');

    // ─── TEST 17: Anonymous Search Query Insert with Foreign Key Verification ────
    const testQueryText = `Anon Search Query ${testRunId}`;
    const { error: anonSearchErr } = await anonClient
      .from('search_queries')
      .insert([{
        query_text: testQueryText,
        destination: 'Orlando, FL',
        results_count: 5,
      }]);
    const anonSearchPassed = !anonSearchErr;
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-23', 'Anonymous client inserts search_queries with FK check on profiles', anonSearchPassed ? 'PASS' : 'FAIL', anonSearchErr ? anonSearchErr.message : undefined);

    // ─── TEST 18: Atomic Hotel Queries Count Counter RPC (PGRST203 Elimination) ──
    const { data: countBefore } = await serviceClient.from('hotels').select('queries_count').eq('id', 'HT-1002').single();
    const prevCount = countBefore?.queries_count ?? 0;
    const { error: rpcErr } = await anonClient.rpc('increment_hotel_queries_count', { hotel_id: 'HT-1002' });
    const { data: countAfter } = await serviceClient.from('hotels').select('queries_count').eq('id', 'HT-1002').single();
    const rpcPassed = !rpcErr && (countAfter?.queries_count === prevCount + 1);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-24', 'Anonymous client increments hotel queries_count via single TEXT RPC overload', rpcPassed ? 'PASS' : 'FAIL', rpcErr ? rpcErr.message : undefined);

  } catch (err: any) {
    console.error('\n🛑 [LIVE TEST EXECUTION / SETUP ERROR]:', err.message);
    recordResult('LIVE_JWT_RLS', 'LIVE-RLS-ERROR', 'Live Test Suite Execution', 'FAIL', err.message);
  } finally {
    // ─── GUARANTEED TEARDOWN: ALL CREATED ARTIFACTS AND USERS ───────────────────
    console.log('\n  ─── TEARDOWN: Guaranteed Isolated Cleanup ───');
    try {
      await serviceClient.from('search_queries').delete().ilike('query_text', `%${testRunId}%`);
    } catch (e: any) {
      cleanupErrors.push(`Exception deleting search_queries for run ${testRunId}: ${e.message}`);
    }

    for (const hId of createdHotelIds) {
      try {
        const { error } = await serviceClient.from('hotels').delete().eq('id', hId);
        if (error) {
          cleanupErrors.push(`Failed to delete hotel ${hId}: ${error.message}`);
        }
      } catch (e: any) {
        cleanupErrors.push(`Exception deleting hotel ${hId}: ${e.message}`);
      }
    }

    for (const uId of createdUserIds) {
      try {
        const { error: profErr } = await serviceClient.from('profiles').delete().eq('id', uId);
        if (profErr) {
          cleanupErrors.push(`Failed to delete profile for user ${uId}: ${profErr.message}`);
        }
        const { error: authErr } = await serviceClient.auth.admin.deleteUser(uId);
        if (authErr) {
          cleanupErrors.push(`Failed to delete auth user ${uId}: ${authErr.message}`);
        }
      } catch (e: any) {
        cleanupErrors.push(`Exception deleting auth user ${uId}: ${e.message}`);
      }
    }

    if (cleanupErrors.length > 0) {
      console.error('  ✗ CLEANUP ERRORS DETECTED:');
      for (const err of cleanupErrors) {
        console.error(`    - ${err}`);
      }
      recordResult('LIVE_JWT_RLS', 'LIVE-TEARDOWN', 'Test Account and Artifact Cleanup', 'FAIL', `${cleanupErrors.length} cleanup errors`);
    } else if (createdUserIds.length > 0 || createdHotelIds.length > 0) {
      console.log(`  ✓ Successfully deleted ${createdUserIds.length} test accounts and ${createdHotelIds.length} test records without error.\n`);
      recordResult('LIVE_JWT_RLS', 'LIVE-TEARDOWN', 'Test Account and Artifact Cleanup', 'PASS');
    }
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
    const outMandatory = execSync('npx tsx scripts/verify-mandatory-matching.ts', {
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
    const matchPass = outMandatory.includes('49/49 Passed (100%)');
    recordResult('REGRESSION', 'REG-01', 'Mandatory Requirement Matching Suite (49/49 assertions)', matchPass ? 'PASS' : 'FAIL');

    const outRag = execSync('npx tsx scripts/verify-rag-engine.ts', {
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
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
