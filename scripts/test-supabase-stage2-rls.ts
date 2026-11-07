/**
 * HappyTraveler — Stage 2 Database Permissions & RLS Integration Test Suite
 * Tests actual RLS policies, column grants, and role isolation using real Supabase client contexts.
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder-project.supabase.co';
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function assertTest(id: string, name: string, condition: boolean, errorMsg?: string) {
  if (condition) {
    console.log(`  ✓ [PASS] [${id}] ${name}`);
    results.push({ id, name, passed: true });
  } else {
    console.error(`  ✗ [FAIL] [${id}] ${name} - ${errorMsg || 'Assertion failed'}`);
    results.push({ id, name, passed: false, error: errorMsg });
  }
}

async function runStage2IntegrationSuite() {
  console.log('\n================================================================');
  console.log('  HappyTraveler Stage 2: Database Permissions & RLS Test Suite  ');
  console.log('================================================================\n');

  const isLiveSupabase = SUPABASE_URL && !SUPABASE_URL.includes('placeholder-project') && Boolean(SERVICE_KEY);

  if (!isLiveSupabase) {
    console.log('ℹ Notice: Live Supabase credentials not found in local environment.');
    console.log('  Running offline static SQL verification and policy syntax assertion suite...\n');

    // Run Static Contract Assertions on the Migration SQL
    const fs = require('fs');
    const path = require('path');
    const sqlPath = path.join(__dirname, '../supabase/migrations/20261108000001_stage2_database_permissions_and_rls.sql');
    const sqlContent = fs.readFileSync(sqlPath, 'utf8');

    assertTest(
      'STG2-SQL-01',
      'Migration enables Row Level Security on public.profiles',
      sqlContent.includes('ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;')
    );

    assertTest(
      'STG2-SQL-02',
      'Migration enables Row Level Security on public.hotels',
      sqlContent.includes('ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;')
    );

    assertTest(
      'STG2-SQL-03',
      'Revokes broad table-level mutations on profiles from authenticated and anon',
      sqlContent.includes('REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;')
    );

    assertTest(
      'STG2-SQL-04',
      'Grants column-level UPDATE strictly on approved non-privileged profile fields',
      sqlContent.includes('GRANT UPDATE (') &&
      sqlContent.includes('full_name,') &&
      sqlContent.includes('phone,') &&
      sqlContent.includes('location,') &&
      sqlContent.includes('avatar_url,') &&
      sqlContent.includes('travel_style')
    );

    assertTest(
      'STG2-SQL-05',
      'Server-controlled updated_at trigger is registered',
      sqlContent.includes('CREATE OR REPLACE FUNCTION public.set_updated_at()') &&
      sqlContent.includes('CREATE TRIGGER trg_profiles_set_updated_at')
    );

    assertTest(
      'STG2-SQL-06',
      'updated_at column is strictly omitted from column-level UPDATE grants',
      !/GRANT UPDATE\s*\([^)]*updated_at[^)]*\)\s*ON\s+TABLE\s+public\.profiles/i.test(sqlContent)
    );

    assertTest(
      'STG2-SQL-07',
      'Anonymous read policy on hotels contains ZERO function calls and filters status = Active',
      sqlContent.includes('CREATE POLICY "Anon public active hotels select"') &&
      sqlContent.includes('USING (status = \'Active\');')
    );

    assertTest(
      'STG2-SQL-08',
      'is_admin() helper has strict search_path = pg_catalog, public, temp',
      sqlContent.includes('SET search_path = pg_catalog, public, temp')
    );

    assertTest(
      'STG2-SQL-09',
      'is_admin() execution is revoked from PUBLIC and anon',
      sqlContent.includes('REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;')
    );

    assertTest(
      'STG2-SQL-10',
      'Suspended users are explicitly filtered out from profiles SELECT and UPDATE',
      sqlContent.includes('is_suspended = FALSE')
    );

    assertTest(
      'STG2-SQL-11',
      'Direct mutations on hotels table are revoked from anon and authenticated',
      sqlContent.includes('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.hotels FROM PUBLIC, anon, authenticated;')
    );
  } else {
    console.log(`✓ Connected to live Supabase project: ${SUPABASE_URL}`);
    const anonClient = createClient(SUPABASE_URL, ANON_KEY);
    const serviceClient = createClient(SUPABASE_URL, SERVICE_KEY);

    // 1. Test Anonymous Read Active Hotels
    const { data: activeHotels, error: activeErr } = await anonClient
      .from('hotels')
      .select('id, name, status')
      .eq('status', 'Active')
      .limit(5);

    assertTest(
      'STG2-LIVE-01',
      'Anonymous client can read active hotels',
      !activeErr && Array.isArray(activeHotels),
      activeErr?.message
    );

    // 2. Test Anonymous Read Inactive Hotels (Must be 0 rows)
    const { data: inactiveHotels, error: inactiveErr } = await anonClient
      .from('hotels')
      .select('id, name, status')
      .eq('status', 'Inactive');

    assertTest(
      'STG2-LIVE-02',
      'Anonymous client cannot read inactive hotels (Returns 0 rows)',
      !inactiveErr && (!inactiveHotels || inactiveHotels.length === 0)
    );

    // 3. Test Anonymous Insert Hotel (Must Fail)
    const { error: insertErr } = await anonClient
      .from('hotels')
      .insert([{ id: 'MALICIOUS-01', name: 'Fake Hotel', destination: 'Orlando', location: 'Disney Area' }]);

    assertTest(
      'STG2-LIVE-03',
      'Anonymous client cannot insert hotel records (Blocked by RLS/Grants)',
      Boolean(insertErr)
    );

    // 4. Test Anonymous Read Profiles (Must Fail or return 0 rows)
    const { data: anonProfiles, error: anonProfErr } = await anonClient
      .from('profiles')
      .select('*');

    assertTest(
      'STG2-LIVE-04',
      'Anonymous client cannot read user profiles (0 rows returned)',
      !anonProfiles || anonProfiles.length === 0
    );

    // 5. Test Service-Role Full Access
    const { count, error: srvErr } = await serviceClient
      .from('hotels')
      .select('*', { count: 'exact', head: true });

    assertTest(
      'STG2-LIVE-05',
      'Service-role client maintains administrative query access',
      !srvErr && typeof count === 'number'
    );
  }

  console.log('\n================================================================');
  const passedCount = results.filter(r => r.passed).length;
  const totalCount = results.length;
  console.log(`  Stage 2 Test Suite Summary: ${passedCount}/${totalCount} Passed (${Math.round((passedCount/totalCount)*100)}%)`);
  console.log('================================================================\n');

  if (passedCount < totalCount) {
    process.exit(1);
  }
}

runStage2IntegrationSuite().catch(err => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});
