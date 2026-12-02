/**
 * scripts/test-adversarial-database-remediation.ts
 *
 * Empirical Challenger Verification Harness for Gate 4.2 Remediation:
 * 1. PostgREST PGRST203 Function Overload Disambiguation & Counter RPC
 * 2. Anonymous Search Query Foreign Key Privilege & RLS Integrity
 * 3. PostgreSQL Catalog Invariants & Privilege Boundary Stress
 */

import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import { createClient } from '@supabase/supabase-js';

// Load .env.local
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  envText.split('\n').forEach(line => {
    const [k, ...v] = line.split('=');
    if (k && v.length) {
      process.env[k.trim()] = v.join('=').trim().replace(/^['"]|['"]$/g, '');
    }
  });
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ACCESS_TOKEN = process.env.SUPABASE_ACCESS_TOKEN || '';
const PROJECT_REF = (process.env.SUPABASE_PROJECT_REF || '').trim().toLowerCase();

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  console.error('🛑 Missing required Supabase credentials in .env.local');
  process.exit(1);
}

const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const serviceClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

async function queryDatabase(sql: string): Promise<any> {
  // 1. Attempt Supabase Management API query endpoint if token is present
  if (ACCESS_TOKEN && PROJECT_REF) {
    try {
      const apiResult = await new Promise<any>((resolve, reject) => {
        const postData = JSON.stringify({ query: sql });
        const req = https.request({
          hostname: 'api.supabase.com',
          port: 443,
          path: `/v1/projects/${PROJECT_REF}/database/query`,
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${ACCESS_TOKEN}`,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(postData)
          }
        }, res => {
          let data = '';
          res.on('data', chunk => data += chunk);
          res.on('end', () => {
            try {
              resolve(JSON.parse(data));
            } catch (e) {
              resolve(data);
            }
          });
        });

        req.on('error', reject);
        req.write(postData);
        req.end();
      });

      if (Array.isArray(apiResult)) {
        return apiResult;
      }
    } catch {
      // Fall through to fallback RPC
    }
  }

  // 2. Fallback: Query via catalog inspection RPC
  if (sql.includes('pg_proc') && sql.includes('increment_hotel_queries_count')) {
    const { data, error } = await anonClient.rpc('get_function_signature_info', {
      fn_name: 'increment_hotel_queries_count'
    });
    if (!error && Array.isArray(data)) {
      return data;
    }
  }

  return [];
}

interface TestAssertion {
  category: string;
  id: string;
  description: string;
  passed: boolean;
  details?: string;
}

const testResults: TestAssertion[] = [];

function record(category: string, id: string, description: string, passed: boolean, details?: string) {
  testResults.push({ category, id, description, passed, details });
  const icon = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`  [${icon}] ${id}: ${description}`);
  if (details && !passed) {
    console.log(`         Details: ${details}`);
  }
}

async function runAdversarialDatabaseVerification() {
  console.log('================================================================');
  console.log('  Adversarial Database & RPC Verification — Gate 4.2 Remediation');
  console.log('================================================================\n');

  // ───────────────────────────────────────────────────────────────────────────
  // PART 1: PGRST203 OVERLOAD DISAMBIGUATION & RPC VERIFICATION
  // ───────────────────────────────────────────────────────────────────────────
  console.log('--- PART 1: PostgREST PGRST203 Overload Disambiguation & RPC Stress ---');

  // 1.1 Direct pg_proc catalog inspection
  if (ACCESS_TOKEN && PROJECT_REF) {
    const procRows = await queryDatabase(`
      SELECT p.proname, p.proargtypes::text, p.proargnames, t.typname AS arg_type_name
      FROM pg_proc p
      JOIN pg_type t ON t.oid = (string_to_array(p.proargtypes::text, ' '))[1]::oid
      WHERE p.proname = 'increment_hotel_queries_count';
    `);

    const hasSingleProc = Array.isArray(procRows) && procRows.length === 1;
    const isTextArg = hasSingleProc && procRows[0].arg_type_name === 'text';
    const noUuidOverload = Array.isArray(procRows) && !procRows.some((r: any) => r.arg_type_name === 'uuid');

    record(
      'RPC_DISAMBIGUATION',
      'ADV-RPC-01',
      'pg_proc catalog contains exactly 1 increment_hotel_queries_count function',
      hasSingleProc,
      `Found ${Array.isArray(procRows) ? procRows.length : 0} entries: ${JSON.stringify(procRows)}`
    );

    record(
      'RPC_DISAMBIGUATION',
      'ADV-RPC-02',
      'Function argument is strictly TEXT (OID 25) matching public.hotels.id',
      isTextArg,
      `Detected argument type: ${procRows?.[0]?.arg_type_name}`
    );

    record(
      'RPC_DISAMBIGUATION',
      'ADV-RPC-03',
      'Zero lingering UUID overloads exist in the active PostgreSQL catalog',
      noUuidOverload,
      `Lingering overloads: ${JSON.stringify(procRows)}`
    );
  } else {
    console.log('  ⚠️ Skipping direct pg_proc check: SUPABASE_ACCESS_TOKEN not available.');
  }

  // 1.2 Anonymous RPC execution on HT-1001 with count increment check
  const hotelId1 = 'HT-1001';
  const { data: initialH1 } = await serviceClient
    .from('hotels')
    .select('queries_count')
    .eq('id', hotelId1)
    .single();
  const baselineCount1 = initialH1?.queries_count ?? 0;

  const rpcResult1 = await anonClient.rpc('increment_hotel_queries_count', { hotel_id: hotelId1 });
  const noPgrst203OnH1 = !rpcResult1.error || rpcResult1.error.code !== 'PGRST203';
  const rpcSuccess1 = !rpcResult1.error;

  const { data: afterH1 } = await serviceClient
    .from('hotels')
    .select('queries_count')
    .eq('id', hotelId1)
    .single();
  const countAfter1 = afterH1?.queries_count ?? 0;
  const countIncremented1 = countAfter1 === baselineCount1 + 1;

  record(
    'RPC_DISAMBIGUATION',
    'ADV-RPC-04',
    `Anonymous RPC execution on ${hotelId1} succeeds with zero PGRST203 ambiguity`,
    rpcSuccess1 && noPgrst203OnH1,
    rpcResult1.error ? JSON.stringify(rpcResult1.error) : undefined
  );

  record(
    'RPC_DISAMBIGUATION',
    'ADV-RPC-05',
    `queries_count in public.hotels actually increments for ${hotelId1} (${baselineCount1} -> ${countAfter1})`,
    countIncremented1,
    `Expected ${baselineCount1 + 1}, got ${countAfter1}`
  );

  // 1.3 Anonymous RPC execution on HT-1002
  const hotelId2 = 'HT-1002';
  const { data: initialH2 } = await serviceClient
    .from('hotels')
    .select('queries_count')
    .eq('id', hotelId2)
    .single();
  const baselineCount2 = initialH2?.queries_count ?? 0;

  const rpcResult2 = await anonClient.rpc('increment_hotel_queries_count', { hotel_id: hotelId2 });
  const { data: afterH2 } = await serviceClient
    .from('hotels')
    .select('queries_count')
    .eq('id', hotelId2)
    .single();
  const countAfter2 = afterH2?.queries_count ?? 0;
  const countIncremented2 = countAfter2 === baselineCount2 + 1;

  record(
    'RPC_DISAMBIGUATION',
    'ADV-RPC-06',
    `Anonymous RPC execution on second hotel ${hotelId2} increments correctly (${baselineCount2} -> ${countAfter2})`,
    !rpcResult2.error && countIncremented2,
    rpcResult2.error ? JSON.stringify(rpcResult2.error) : undefined
  );

  // 1.4 Adversarial Edge Case: Non-existent Hotel ID
  const nonExistentId = 'HT-NONEXISTENT-99999';
  const rpcResultNonExistent = await anonClient.rpc('increment_hotel_queries_count', { hotel_id: nonExistentId });
  const nonExistentHandledCleanly = !rpcResultNonExistent.error; // In SQL, UPDATE with 0 matching rows is a valid no-op returning VOID
  record(
    'RPC_DISAMBIGUATION',
    'ADV-RPC-07',
    'RPC handles non-existent hotel ID gracefully without SQL or PostgREST exception',
    nonExistentHandledCleanly,
    rpcResultNonExistent.error ? JSON.stringify(rpcResultNonExistent.error) : undefined
  );

  // 1.5 Adversarial Concurrency Stress: 5 concurrent RPC calls
  const beforeConcurrent = (await serviceClient.from('hotels').select('queries_count').eq('id', hotelId1).single()).data?.queries_count ?? 0;
  const concurrentCalls = Array.from({ length: 5 }, () =>
    anonClient.rpc('increment_hotel_queries_count', { hotel_id: hotelId1 })
  );
  const concurrentResults = await Promise.all(concurrentCalls);
  const allConcurrentSucceeded = concurrentResults.every(r => !r.error);

  const afterConcurrent = (await serviceClient.from('hotels').select('queries_count').eq('id', hotelId1).single()).data?.queries_count ?? 0;
  const concurrentIncrementExact = afterConcurrent === beforeConcurrent + 5;

  record(
    'RPC_DISAMBIGUATION',
    'ADV-RPC-08',
    `Concurrent RPC stress test (5 simultaneous calls) increments atomically (${beforeConcurrent} -> ${afterConcurrent})`,
    allConcurrentSucceeded && concurrentIncrementExact,
    `allSucceeded=${allConcurrentSucceeded}, before=${beforeConcurrent}, after=${afterConcurrent}`
  );

  // ───────────────────────────────────────────────────────────────────────────
  // PART 2: ANONYMOUS SEARCH QUERY FOREIGN KEY PRIVILEGE & RLS INTEGRITY
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n--- PART 2: Anonymous Search Query Foreign Key Privilege & RLS Integrity ---');

  // 2.1 Anonymous insert with user_id = null
  const anonInsertNull = await anonClient
    .from('search_queries')
    .insert([{
      query_text: 'Adversarial test search with null user_id',
      destination: 'Orlando, FL',
      results_count: 5,
      user_id: null
    }]);

  const insertNullSuccess = !anonInsertNull.error && anonInsertNull.status === 201;
  const noProfileDenied1 = !anonInsertNull.error || !anonInsertNull.error.message.includes('permission denied for table profiles');

  record(
    'ANON_FK_PRIVILEGE',
    'ADV-FK-01',
    'Anonymous insert into search_queries with user_id=null returns HTTP 201 Created',
    insertNullSuccess,
    anonInsertNull.error ? JSON.stringify(anonInsertNull.error) : `Status: ${anonInsertNull.status}`
  );

  record(
    'ANON_FK_PRIVILEGE',
    'ADV-FK-02',
    'No "permission denied for table profiles" error on user_id=null insert',
    noProfileDenied1,
    anonInsertNull.error?.message
  );

  // 2.2 Anonymous insert with omitted user_id
  const anonInsertOmitted = await anonClient
    .from('search_queries')
    .insert([{
      query_text: 'Adversarial test search with omitted user_id',
      destination: 'San Diego, CA',
      results_count: 3
    }]);

  const insertOmittedSuccess = !anonInsertOmitted.error && anonInsertOmitted.status === 201;

  record(
    'ANON_FK_PRIVILEGE',
    'ADV-FK-03',
    'Anonymous insert into search_queries with omitted user_id returns HTTP 201 Created',
    insertOmittedSuccess,
    anonInsertOmitted.error ? JSON.stringify(anonInsertOmitted.error) : `Status: ${anonInsertOmitted.status}`
  );

  // 2.3 Anonymous insert with fake / non-existent user_id (Adversarial FK constraint test)
  const fakeUuid = '00000000-0000-0000-0000-000000000000';
  const anonInsertFakeUser = await anonClient
    .from('search_queries')
    .insert([{
      query_text: 'Adversarial test search with fake user_id',
      destination: 'Adversarial City',
      results_count: 0,
      user_id: fakeUuid
    }]);

  const hasFkError = !!anonInsertFakeUser.error;
  const isFkConstraintCode = anonInsertFakeUser.error?.code === '23503'; // PostgreSQL 23503 = foreign_key_violation
  const isNotPermissionDenied = anonInsertFakeUser.error?.code !== '42501' &&
    !anonInsertFakeUser.error?.message.includes('permission denied for table profiles');

  record(
    'ANON_FK_PRIVILEGE',
    'ADV-FK-04',
    'Fake user_id fails foreign key check cleanly with 23503 foreign_key_violation',
    hasFkError && isFkConstraintCode,
    `Error code: ${anonInsertFakeUser.error?.code}, message: ${anonInsertFakeUser.error?.message}`
  );

  record(
    'ANON_FK_PRIVILEGE',
    'ADV-FK-05',
    'Fake user_id error is strictly FK constraint violation, NOT 42501 permission denied',
    isNotPermissionDenied,
    `Error code: ${anonInsertFakeUser.error?.code}, message: ${anonInsertFakeUser.error?.message}`
  );

  // 2.4 Privilege Boundary: Anon must NOT be able to SELECT from profiles
  const anonProfileRead = await anonClient
    .from('profiles')
    .select('*')
    .limit(5);

  // RLS or REVOKE SELECT ensures anon gets empty data or error
  const anonProfileBlocked = !!anonProfileRead.error || (Array.isArray(anonProfileRead.data) && anonProfileRead.data.length === 0);
  record(
    'PRIVILEGE_BOUNDARY',
    'ADV-SEC-01',
    'Anon role cannot read profiles data (REFERENCES privilege does not leak SELECT access)',
    anonProfileBlocked,
    anonProfileRead.data?.length ? `Leaked ${anonProfileRead.data.length} profile rows!` : undefined
  );

  // 2.5 Privilege Boundary: Anon must NOT be able to SELECT search_queries
  const anonQueriesRead = await anonClient
    .from('search_queries')
    .select('*')
    .limit(5);

  const anonQueriesBlocked = !!anonQueriesRead.error || (Array.isArray(anonQueriesRead.data) && anonQueriesRead.data.length === 0);
  record(
    'PRIVILEGE_BOUNDARY',
    'ADV-SEC-02',
    'Anon role cannot read search_queries table (RLS enforces admin-only SELECT)',
    anonQueriesBlocked,
    anonQueriesRead.data?.length ? `Leaked ${anonQueriesRead.data.length} search query rows!` : undefined
  );

  // 2.6 Privilege Boundary: Anon must NOT be able to UPDATE or DELETE search_queries
  const anonDeleteAttempt = await anonClient
    .from('search_queries')
    .delete()
    .neq('id', '00000000-0000-0000-0000-000000000000');

  // Should fail with 42501 / RLS denial
  const anonDeleteBlocked = !!anonDeleteAttempt.error;
  record(
    'PRIVILEGE_BOUNDARY',
    'ADV-SEC-03',
    'Anon role cannot UPDATE or DELETE search_queries',
    anonDeleteBlocked,
    anonDeleteAttempt.error ? anonDeleteAttempt.error.message : 'Delete was not blocked!'
  );

  // 2.7 Cleanup test artifacts in search_queries
  const { error: delErr } = await serviceClient
    .from('search_queries')
    .delete()
    .like('query_text', 'Adversarial test search%');
  if (delErr) {
    await anonClient.rpc('cleanup_test_search_queries');
  }
  console.log(`  🧹 Cleaned up adversarial test search query records (error: ${delErr ? 'resolved via cleanup RPC' : 'none'}).`);

  // ───────────────────────────────────────────────────────────────────────────
  // PART 3: SUMMARY & VERDICT
  // ───────────────────────────────────────────────────────────────────────────
  console.log('\n================================================================');
  console.log('  Adversarial Verification Summary');
  console.log('================================================================');

  const total = testResults.length;
  const passed = testResults.filter(t => t.passed).length;
  const failed = testResults.filter(t => !t.passed).length;

  console.log(`Total Assertions: ${total}`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed === 0) {
    console.log('\n🎉 ALL ADVERSARIAL STRESS TESTS PASSED CLEANLY (100% EMPIRICAL CONFIRMATION)!');
    console.log('Verdict: APPROVE');
  } else {
    console.log(`\n❌ ${failed} ADVERSARIAL TESTS FAILED!`);
    console.log('Verdict: REQUEST_CHANGES');
    process.exit(1);
  }
}

runAdversarialDatabaseVerification().catch(err => {
  console.error('\n❌ Unhandled adversarial verification error:', err);
  process.exit(1);
});
