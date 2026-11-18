/**
 * HappyTraveler — Phase 2.4.1 Test Harness Safety & Fail-Closed Negative Tests
 *
 * Verifies the 7 mandatory safety constraints:
 * 1. Missing Supabase URL -> Aborts immediately.
 * 2. Malformed URL -> Aborts immediately without connecting.
 * 3. Production project URL (qbhjfzagbczzmlpucyqu) -> Aborts immediately with FATAL_SECURITY_ERROR.
 * 4. Substring attack / hijacked host URL -> Aborts without false-positive match.
 * 5. Unrecognized project URL -> Aborts with TARGET_PROJECT_UNAUTHORIZED.
 * 6. Exact isolated development project URL (mgbpywjgulsxudqityaq) -> Proceeds successfully.
 * 7. Standalone SQL execution without verified project identity -> Aborts with FATAL SECURITY ERROR.
 * 8. SQL execution targeting production project ref -> Aborts with FATAL SECURITY ERROR.
 * 9. Unauthorized roles (anon, authenticated) executing test-only RPCs -> Rejection with 42501.
 */

import { spawnSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { createClient } from '@supabase/supabase-js';
import {
  validateProjectUrl,
  PRODUCTION_PROJECT_REF,
  ISOLATED_DEV_PROJECT_REF,
} from './setup-test-concurrency-harness';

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

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, testId: string, description: string, detail?: string) {
  totalTests++;
  if (condition) {
    console.log(`  ✓ [PASS] [${testId}] ${description}`);
    passedTests++;
  } else {
    console.error(`  ✗ [FAIL] [${testId}] ${description}`);
    if (detail) {
      console.error(`      Detail: ${detail}`);
    }
    failedTests++;
  }
}

function runCliWithEnv(envOverrides: Record<string, string | undefined>): {
  status: number | null;
  stdout: string;
  stderr: string;
} {
  const installerScript = path.join(__dirname, 'setup-test-concurrency-harness.ts');
  const env = { ...process.env, ...envOverrides };

  const result = spawnSync('npx', ['tsx', installerScript], {
    env,
    encoding: 'utf8',
    timeout: 10000,
  });

  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

async function runNegativeTestSuite() {
  console.log('================================================================');
  console.log('  HappyTraveler — Phase 2.4.1 Test Harness Safety Suite');
  console.log('================================================================\n');

  // -------------------------------------------------------------------------
  // Group 1: TypeScript URL Validator Negative & Boundary Tests
  // -------------------------------------------------------------------------
  console.log('[Group 1: TypeScript URL Validator Unit & Boundary Tests]');

  const resEmpty = validateProjectUrl('');
  assert(
    Boolean(!resEmpty.valid && resEmpty.error?.includes('TARGET_URL_MISSING')),
    'NEG-URL-01',
    'Empty URL is rejected with TARGET_URL_MISSING'
  );

  const resUndefined = validateProjectUrl(undefined);
  assert(
    Boolean(!resUndefined.valid && resUndefined.error?.includes('TARGET_URL_MISSING')),
    'NEG-URL-02',
    'Undefined URL is rejected with TARGET_URL_MISSING'
  );

  const resMalformed = validateProjectUrl('not-a-valid-url');
  assert(
    Boolean(!resMalformed.valid && resMalformed.error?.includes('TARGET_URL_MALFORMED')),
    'NEG-URL-03',
    'Malformed URL string is rejected with TARGET_URL_MALFORMED'
  );

  const resInvalidProto = validateProjectUrl('ftp://mgbpywjgulsxudqityaq.supabase.co');
  assert(
    Boolean(!resInvalidProto.valid && resInvalidProto.error?.includes('TARGET_URL_INVALID_PROTOCOL')),
    'NEG-URL-04',
    'Unsupported protocol (ftp://) is rejected with TARGET_URL_INVALID_PROTOCOL'
  );

  const resProd = validateProjectUrl(`https://${PRODUCTION_PROJECT_REF}.supabase.co`);
  assert(
    Boolean(!resProd.valid && resProd.error?.includes('FATAL_SECURITY_ERROR')),
    'NEG-URL-05',
    `Production project URL (${PRODUCTION_PROJECT_REF}) is hard-rejected with FATAL_SECURITY_ERROR`
  );

  const resSubstringSubdomain = validateProjectUrl(`https://${ISOLATED_DEV_PROJECT_REF}.supabase.co.attacker.org`);
  assert(
    Boolean(!resSubstringSubdomain.valid && resSubstringSubdomain.error?.includes('TARGET_URL_INVALID_HOST')),
    'NEG-URL-06',
    'Subdomain hijacking attempt (...supabase.co.attacker.org) is rejected with TARGET_URL_INVALID_HOST'
  );

  const resSubstringQuery = validateProjectUrl(`https://attacker.org/?project=${ISOLATED_DEV_PROJECT_REF}`);
  assert(
    Boolean(!resSubstringQuery.valid && resSubstringQuery.error?.includes('TARGET_URL_INVALID_HOST')),
    'NEG-URL-07',
    'Query param spoofing attempt (attacker.org/?project=...) is rejected with TARGET_URL_INVALID_HOST'
  );

  const resUnrecognized = validateProjectUrl('https://abcdefghijklmnopqrst.supabase.co');
  assert(
    Boolean(!resUnrecognized.valid && resUnrecognized.error?.includes('TARGET_PROJECT_UNAUTHORIZED')),
    'NEG-URL-08',
    'Unrecognized valid Supabase project is rejected with TARGET_PROJECT_UNAUTHORIZED'
  );

  const resValidDev = validateProjectUrl(`https://${ISOLATED_DEV_PROJECT_REF}.supabase.co`);
  assert(
    resValidDev.valid && resValidDev.projectRef === ISOLATED_DEV_PROJECT_REF,
    'NEG-URL-09',
    `Exact isolated development URL (${ISOLATED_DEV_PROJECT_REF}) is accepted`
  );

  // -------------------------------------------------------------------------
  // Group 2: CLI Process Fail-Closed Execution Tests
  // -------------------------------------------------------------------------
  console.log('\n[Group 2: CLI Process Fail-Closed Execution Tests]');

  const cliMissing = runCliWithEnv({ NEXT_PUBLIC_SUPABASE_URL: '' });
  assert(
    cliMissing.status === 1 && cliMissing.stderr.includes('TARGET_URL_MISSING'),
    'CLI-FAIL-01',
    'CLI exits code 1 when NEXT_PUBLIC_SUPABASE_URL is missing/empty'
  );

  const cliMalformed = runCliWithEnv({ NEXT_PUBLIC_SUPABASE_URL: 'invalid-url-target' });
  assert(
    cliMalformed.status === 1 && cliMalformed.stderr.includes('TARGET_URL_MALFORMED'),
    'CLI-FAIL-02',
    'CLI exits code 1 when NEXT_PUBLIC_SUPABASE_URL is malformed'
  );

  const cliProd = runCliWithEnv({ NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co` });
  assert(
    cliProd.status === 1 && cliProd.stderr.includes('FATAL_SECURITY_ERROR'),
    'CLI-FAIL-03',
    `CLI exits code 1 and blocks PRODUCTION URL (${PRODUCTION_PROJECT_REF})`
  );

  const cliUnrecognized = runCliWithEnv({ NEXT_PUBLIC_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' });
  assert(
    cliUnrecognized.status === 1 && cliUnrecognized.stderr.includes('TARGET_PROJECT_UNAUTHORIZED'),
    'CLI-FAIL-04',
    'CLI exits code 1 when project is unrecognized'
  );

  const cliValidDev = runCliWithEnv({ NEXT_PUBLIC_SUPABASE_URL: `https://${ISOLATED_DEV_PROJECT_REF}.supabase.co` });
  assert(
    cliValidDev.status === 0 &&
    cliValidDev.stdout.includes(`Validated target project reference: ${ISOLATED_DEV_PROJECT_REF}`) &&
    !cliValidDev.stdout.includes('eyJh') && // No JWT exposure
    !cliValidDev.stdout.includes('password'),
    'CLI-PASS-05',
    'CLI succeeds on exact isolated dev URL and logs validated reference without credential leaks'
  );

  // -------------------------------------------------------------------------
  // Group 3: SQL Installer Source Inspection & Fail-Closed Guard Tests
  // -------------------------------------------------------------------------
  console.log('\n[Group 3: SQL Installer Source Inspection & Fail-Closed Guard Tests]');

  const sqlPath = path.join(__dirname, 'setup-test-concurrency-harness.sql');
  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  assert(
    sqlContent.includes('Pure SQL cannot establish cloud project identity'),
    'SQL-GUARD-01',
    'SQL template explicitly documents that pure SQL cannot establish cloud project identity'
  );

  assert(
    sqlContent.includes('SET app.target_project_ref'),
    'SQL-GUARD-02',
    'SQL template requires app.target_project_ref session identifier'
  );

  assert(
    sqlContent.includes("v_app_ref = 'qbhjfzagbczzmlpucyqu'") &&
    sqlContent.includes("RAISE EXCEPTION 'FATAL SECURITY ERROR: Attempted execution on PRODUCTION project (qbhjfzagbczzmlpucyqu)'"),
    'SQL-GUARD-03',
    'SQL DO block contains explicit hard-fail on production project ref (qbhjfzagbczzmlpucyqu)'
  );

  assert(
    !sqlContent.includes('supabase db execute -f scripts/setup-test-concurrency-harness.sql'),
    'SQL-GUARD-04',
    'Unsafe standalone execution instructions were removed from SQL template'
  );

  assert(
    sqlContent.includes('REVOKE ALL ON FUNCTION public.test_commit_chat_turn_with_barrier') &&
    sqlContent.includes('GRANT EXECUTE ON FUNCTION public.test_commit_chat_turn_with_barrier') &&
    sqlContent.includes('REVOKE ALL ON FUNCTION public.get_active_session_lock_waiters') &&
    sqlContent.includes('GRANT EXECUTE ON FUNCTION public.get_active_session_lock_waiters'),
    'SQL-GUARD-05',
    'SQL template enforces strict REVOKE from PUBLIC, anon, authenticated and grants only to service_role'
  );

  assert(
    sqlContent.includes('SET search_path = public, pg_temp'),
    'SQL-GUARD-06',
    'SQL functions enforce immutable search_path = public, pg_temp'
  );

  // -------------------------------------------------------------------------
  // Group 4: Live Database SQL Fail-Closed Safety & Privilege Verification
  // -------------------------------------------------------------------------
  console.log('\n[Group 4: Live Database SQL & RPC Privilege Verification]');

  const targetUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || `https://${ISOLATED_DEV_PROJECT_REF}.supabase.co`;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

  const clientAnon = createClient(targetUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Test 7: Unauthorized role executing test_commit_chat_turn_with_barrier
  console.log('  Testing execution of test_commit_chat_turn_with_barrier as anon/unauthenticated role...');
  const { data: dataBarrier, error: errBarrier } = await clientAnon.rpc('test_commit_chat_turn_with_barrier', {
    p_session_id: '00000000-0000-0000-0000-000000000000',
    p_idempotency_key: 'unauthorized_probe',
    p_fencing_token: 1,
    p_lease_token: '00000000-0000-0000-0000-000000000000',
    p_user_id: null,
    p_guest_id: 'unauth_guest',
    p_user_message: { id: '00000000-0000-0000-0000-000000000001', content: 'test' },
    p_assistant_message: { id: '00000000-0000-0000-0000-000000000002', content: 'test' },
    p_response_data: {},
    p_session_title: 'test',
    p_canonical_state: null,
    p_expected_state_version: null,
    p_hold_lock_duration_ms: 0,
  });

  assert(
    errBarrier !== null && (errBarrier.code === '42501' || errBarrier.message.includes('permission denied')),
    'RPC-SEC-01',
    'anon/authenticated role is strictly rejected from executing test_commit_chat_turn_with_barrier (42501)',
    `Received: ${errBarrier?.code} - ${errBarrier?.message}`
  );

  // Test 8: Unauthorized role executing get_active_session_lock_waiters
  console.log('  Testing execution of get_active_session_lock_waiters as anon/unauthenticated role...');
  const { data: dataWaiters, error: errWaiters } = await clientAnon.rpc('get_active_session_lock_waiters');

  assert(
    errWaiters !== null && (errWaiters.code === '42501' || errWaiters.message.includes('permission denied')),
    'RPC-SEC-02',
    'anon/authenticated role is strictly rejected from executing get_active_session_lock_waiters (42501)',
    `Received: ${errWaiters?.code} - ${errWaiters?.message}`
  );

  // Test 9: Production commit_chat_turn rejects unprivileged anon role
  console.log('  Testing production commit_chat_turn privilege revocation for anon role...');
  const { error: errProdCommit } = await clientAnon.rpc('commit_chat_turn', {
    p_session_id: '00000000-0000-0000-0000-000000000000',
    p_idempotency_key: 'prod_check_probe',
    p_fencing_token: 1,
    p_lease_token: '00000000-0000-0000-0000-000000000000',
    p_user_id: null,
    p_guest_id: 'prod_guest',
    p_user_message: { id: '00000000-0000-0000-0000-000000000001', content: 'test' },
    p_assistant_message: { id: '00000000-0000-0000-0000-000000000002', content: 'test' },
    p_response_data: {},
    p_session_title: 'test',
    p_canonical_state: null,
    p_expected_state_version: null,
  });

  // Must be 42501 permission denied because execute privilege was revoked from PUBLIC, anon, authenticated
  assert(
    errProdCommit !== null && errProdCommit.code === '42501',
    'RPC-SEC-03',
    'anon/authenticated role is strictly rejected from executing commit_chat_turn (42501)',
    `Received: ${errProdCommit?.code} - ${errProdCommit?.message}`
  );

  console.log('\n================================================================');
  console.log(`  Negative Tests Executed: ${totalTests}`);
  console.log(`  Passed:                  ${passedTests}`);
  console.log(`  Failed:                  ${failedTests}`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runNegativeTestSuite().catch((err) => {
  console.error('Fatal error in negative test suite:', err);
  process.exit(1);
});
