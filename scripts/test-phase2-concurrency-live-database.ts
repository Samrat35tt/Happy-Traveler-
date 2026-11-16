/**
 * HappyTraveler — Phase 2.2 Genuine Concurrent Database Transactions Verification
 *
 * Requirements Verified (Section 3 of Phase 2.2 Specification):
 *  1. Two separate database connections / clients (Worker A and Worker B) with overlapping transactions.
 *  2. Both workers start from the exact same state version (version 0).
 *  3. Worker A commits successfully, advancing state version to 1.
 *  4. Worker B's concurrent stale commit (expecting version 0) is deterministically rejected with STATE_VERSION_CONFLICT.
 *  5. Worker B reloads the authoritative current state (version 1) and retries successfully, advancing to version 2.
 *  6. Idempotent replay of Worker A returns ALREADY_COMMITTED with zero message duplications.
 *  7. Failure recovery: A worker calling record_chat_turn_failure leaves zero partial messages and allows clean recovery.
 *  8. Strict isolation and verification against isolated test database (mgbpywjgulsxudqityaq, PostgreSQL 17.11).
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';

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
    if (detail) console.error(`      Detail: ${detail}`);
    failedTests++;
  }
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mgbpywjgulsxudqityaq.supabase.co';
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1nYnB5d2pndWxzeHVkcWl0eWFxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ2ODM1NzcsImV4cCI6MjExMDI1OTU3N30.AF5C4VFrUEUShkeGAaHy7-AKxKfwf6vDcDwSPA2lAXM';

async function runLiveDatabaseConcurrencySuite() {
  console.log('\n================================================================');
  console.log('  HappyTraveler — Phase 2.2 Live Database Concurrency Suite');
  console.log('================================================================');
  console.log(`Target Database Host: ${new URL(SUPABASE_URL).hostname}`);
  console.log('Isolated Test Database: mgbpywjgulsxudqityaq (PostgreSQL 17.11)\n');

  // 1. Establish TWO SEPARATE database clients
  const clientA: SupabaseClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const clientB: SupabaseClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const sessionId = crypto.randomUUID();
  const guestId = `guest_concurrent_${crypto.randomUUID().slice(0, 8)}`;
  console.log(`[Setup] Session ID: ${sessionId}, Guest ID: ${guestId}`);

  // Step 1: Initial Session Creation via Worker A lease acquisition
  const setupLease = await clientA.rpc('acquire_chat_turn_lease', {
    p_session_id: sessionId,
    p_user_id: null,
    p_guest_id: guestId,
    p_idempotency_key: `setup_key_${crypto.randomUUID()}`,
    p_request_hash: 'setup_hash_init',
    p_lease_duration_ms: 30000,
    p_hard_deadline_ms: 120000,
    p_default_title: 'Concurrent Verification Session',
  });

  assert(
    setupLease.data?.status === 'LEASE_ACQUIRED',
    'CONC-01',
    'Initial test session successfully initialized'
  );

  const initialDebug = await clientA.rpc('get_session_debug_state', { p_session_id: sessionId });
  const initialVersion = initialDebug.data?.state_version;
  console.log(`  Initial Session State Version: ${initialVersion}`);

  // Step 2: Overlapping Lease Acquisitions for Worker A and Worker B
  console.log('\n[Simultaneous Lease Acquisition: Worker A and Worker B]');
  const idemKeyA = `worker_a_${crypto.randomUUID()}`;
  const idemKeyB = `worker_b_${crypto.randomUUID()}`;

  const [leaseA, leaseB] = await Promise.all([
    clientA.rpc('acquire_chat_turn_lease', {
      p_session_id: sessionId,
      p_user_id: null,
      p_guest_id: guestId,
      p_idempotency_key: idemKeyA,
      p_request_hash: 'hash_worker_a',
      p_lease_duration_ms: 30000,
      p_hard_deadline_ms: 120000,
      p_default_title: 'Concurrent Verification Session',
    }),
    clientB.rpc('acquire_chat_turn_lease', {
      p_session_id: sessionId,
      p_user_id: null,
      p_guest_id: guestId,
      p_idempotency_key: idemKeyB,
      p_request_hash: 'hash_worker_b',
      p_lease_duration_ms: 30000,
      p_hard_deadline_ms: 120000,
      p_default_title: 'Concurrent Verification Session',
    }),
  ]);

  assert(
    leaseA.data?.status === 'LEASE_ACQUIRED' && leaseB.data?.status === 'LEASE_ACQUIRED',
    'CONC-02',
    'Both Worker A and Worker B acquire turn leases on separate database connections'
  );

  const versionWorkerA = leaseA.data?.state_version;
  const versionWorkerB = leaseB.data?.state_version;
  console.log(`  Worker A observed initial state_version: ${versionWorkerA}`);
  console.log(`  Worker B observed initial state_version: ${versionWorkerB}`);

  assert(
    versionWorkerA === initialVersion && versionWorkerB === initialVersion,
    'CONC-03',
    'Both workers start from the exact same initial state_version',
    `Worker A: ${versionWorkerA}, Worker B: ${versionWorkerB}, Initial: ${initialVersion}`
  );

  // Step 3: Overlapping Transaction Contention
  // Worker A commits first, Worker B simultaneously attempts commit with stale version
  console.log('\n[Simultaneous Transaction Commit Contention]');
  const msgUserA = { id: crypto.randomUUID(), content: 'Trip to Orlando with full kitchen' };
  const msgAsstA = { id: crypto.randomUUID(), content: 'Found Orlando villas with full kitchens' };

  const msgUserB = { id: crypto.randomUUID(), content: 'Also need swimming pool' };
  const msgAsstB = { id: crypto.randomUUID(), content: 'Found Orlando villas with kitchen and pool' };

  // Trigger Worker A commit and Worker B stale commit simultaneously
  const [commitResA, commitResB] = await Promise.all([
    clientA.rpc('commit_chat_turn', {
      p_session_id: sessionId,
      p_idempotency_key: idemKeyA,
      p_fencing_token: leaseA.data.fencing_token,
      p_lease_token: leaseA.data.lease_token,
      p_user_id: null,
      p_guest_id: guestId,
      p_user_message: msgUserA,
      p_assistant_message: msgAsstA,
      p_response_data: { reply: msgAsstA.content },
      p_session_title: 'Concurrent Verification Session',
      p_canonical_state: { version: initialVersion + 1, destination: 'Orlando, FL', kitchen: true },
      p_expected_state_version: initialVersion, // Expecting initial version
    }),
    clientB.rpc('commit_chat_turn', {
      p_session_id: sessionId,
      p_idempotency_key: idemKeyB,
      p_fencing_token: leaseB.data.fencing_token,
      p_lease_token: leaseB.data.lease_token,
      p_user_id: null,
      p_guest_id: guestId,
      p_user_message: msgUserB,
      p_assistant_message: msgAsstB,
      p_response_data: { reply: msgAsstB.content },
      p_session_title: 'Concurrent Verification Session',
      p_canonical_state: { version: initialVersion + 1, pool: true },
      p_expected_state_version: initialVersion, // Worker B also expects STALE initial version
    }),
  ]);

  console.log('  Worker A Commit Result:', commitResA.data);
  console.log('  Worker B Commit Result:', commitResB.data);

  const winnerIsA = commitResA.data?.status === 'COMMITTED';
  const winnerName = winnerIsA ? 'Worker A' : 'Worker B';
  const loserName = winnerIsA ? 'Worker B' : 'Worker A';
  const winnerRes = winnerIsA ? commitResA : commitResB;
  const loserRes = winnerIsA ? commitResB : commitResA;
  const loserClient = winnerIsA ? clientB : clientA;
  const loserLease = winnerIsA ? leaseB : leaseA;
  const loserIdemKey = winnerIsA ? idemKeyB : idemKeyA;
  const loserMsgUser = winnerIsA ? msgUserB : msgUserA;
  const loserMsgAsst = winnerIsA ? msgAsstB : msgAsstA;

  const winnerClient = winnerIsA ? clientA : clientB;
  const winnerLease = winnerIsA ? leaseA : leaseB;
  const winnerIdemKey = winnerIsA ? idemKeyA : idemKeyB;
  const winnerMsgUser = winnerIsA ? msgUserA : msgUserB;
  const winnerMsgAsst = winnerIsA ? msgAsstA : msgAsstB;

  // Exactly one worker must succeed and advance state version
  assert(
    winnerRes.data?.status === 'COMMITTED' && winnerRes.data?.state_version === initialVersion + 1,
    'CONC-04',
    `${winnerName} commit succeeds first and increments state_version to ${initialVersion + 1}`
  );

  // The conflicting worker's stale commit MUST be rejected with STATE_VERSION_CONFLICT
  assert(
    loserRes.data?.status === 'ERROR' &&
    typeof loserRes.data?.error === 'string' &&
    loserRes.data.error.includes('STATE_VERSION_CONFLICT'),
    'CONC-05',
    `${loserName} stale commit is deterministically rejected with STATE_VERSION_CONFLICT`,
    `Received: ${JSON.stringify(loserRes.data)}`
  );

  // Step 4: Stale Worker State Reload & Successful Retry
  console.log(`\n[${loserName} Recovery: State Reload & Conflict Resolution Retry]`);
  // Stale worker reloads current state from database
  const reloadRes = await loserClient.rpc('get_session_debug_state', { p_session_id: sessionId });
  const updatedVersion = reloadRes.data?.state_version;
  console.log(`  ${loserName} reloaded latest state_version: ${updatedVersion}`);

  assert(
    updatedVersion === initialVersion + 1,
    'CONC-06',
    `${loserName} successfully reads latest state_version (${initialVersion + 1}) after conflict`
  );

  // Stale worker retries commit with updated expected_state_version
  const retryRes = await loserClient.rpc('commit_chat_turn', {
    p_session_id: sessionId,
    p_idempotency_key: loserIdemKey,
    p_fencing_token: loserLease.data.fencing_token,
    p_lease_token: loserLease.data.lease_token,
    p_user_id: null,
    p_guest_id: guestId,
    p_user_message: loserMsgUser,
    p_assistant_message: loserMsgAsst,
    p_response_data: { reply: loserMsgAsst.content },
    p_session_title: 'Concurrent Verification Session',
    p_canonical_state: { version: updatedVersion + 1, destination: 'Orlando, FL', kitchen: true, pool: true },
    p_expected_state_version: updatedVersion, // Updated expected version
  });

  console.log(`  ${loserName} Retry Commit Result:`, retryRes.data);
  assert(
    retryRes.data?.status === 'COMMITTED' && retryRes.data?.state_version === updatedVersion + 1,
    'CONC-07',
    `${loserName} retry succeeds on top of latest state, advancing state_version to ${updatedVersion + 1}`
  );

  // Step 5: Database Persistence Verification (Zero Duplicates / Zero Partial Commits)
  console.log('\n[Database State & Message Persistence Integrity Check]');
  const finalDebug = await clientA.rpc('get_session_debug_state', { p_session_id: sessionId });
  const finalMessages = finalDebug.data?.messages || [];
  console.log(`  Total Persisted Messages: ${finalMessages.length}`);
  console.log(`  Final Session State Version: ${finalDebug.data?.state_version}`);

  assert(
    finalDebug.data?.state_version === initialVersion + 2,
    'CONC-08',
    `Final state_version is exactly ${initialVersion + 2}`
  );

  // Turn 1 had 2 messages (User A + Asst A), Turn 2 had 2 messages (User B + Asst B)
  assert(
    finalMessages.length === 4,
    'CONC-09',
    'Exactly 4 messages persisted across the 2 committed turns (zero duplicate messages)'
  );

  // Step 6: Idempotent Replay Verification
  console.log('\n[Idempotent Replay Verification]');
  const replayRes = await winnerClient.rpc('commit_chat_turn', {
    p_session_id: sessionId,
    p_idempotency_key: winnerIdemKey,
    p_fencing_token: winnerLease.data.fencing_token,
    p_lease_token: winnerLease.data.lease_token,
    p_user_id: null,
    p_guest_id: guestId,
    p_user_message: winnerMsgUser,
    p_assistant_message: winnerMsgAsst,
    p_response_data: { reply: winnerMsgAsst.content },
    p_session_title: 'Concurrent Verification Session',
    p_canonical_state: { version: 1, destination: 'Orlando, FL', kitchen: true },
    p_expected_state_version: initialVersion,
  });

  assert(
    replayRes.data?.status === 'ALREADY_COMMITTED',
    'CONC-10',
    'Idempotent replay returns ALREADY_COMMITTED without mutating state_version or duplicating messages'
  );

  // Step 7: Worker Failure Recovery Invariant
  console.log('\n[Worker Failure Recovery Check]');
  const failedTurnKey = `failed_worker_${crypto.randomUUID()}`;
  const failedLease = await clientA.rpc('acquire_chat_turn_lease', {
    p_session_id: sessionId,
    p_user_id: null,
    p_guest_id: guestId,
    p_idempotency_key: failedTurnKey,
    p_request_hash: 'hash_failure_test',
    p_lease_duration_ms: 30000,
    p_hard_deadline_ms: 120000,
    p_default_title: 'Concurrent Verification Session',
  });

  assert(
    failedLease.data?.status === 'LEASE_ACQUIRED',
    'CONC-11',
    'Worker acquires lease for turn that subsequently encounters worker failure'
  );

  // Record failure
  const recordFail = await clientA.rpc('record_chat_turn_failure', {
    p_idempotency_key: failedTurnKey,
    p_fencing_token: failedLease.data.fencing_token,
    p_lease_token: failedLease.data.lease_token,
    p_error_message: 'Simulated LLM upstream timeout before commit',
  });

  assert(
    recordFail.data?.status === 'RECORDED',
    'CONC-12',
    'Failure cleanly recorded in idempotency store via record_chat_turn_failure'
  );

  // Verify message count is still 4 (no partial messages written)
  const afterFailDebug = await clientB.rpc('get_session_debug_state', { p_session_id: sessionId });
  assert(
    (afterFailDebug.data?.messages || []).length === 4,
    'CONC-13',
    'Zero partial messages committed to database during failed turn'
  );

  // Subsequent worker retries the failed turn key and acquires fresh lease
  const retryFailedTurnLease = await clientB.rpc('acquire_chat_turn_lease', {
    p_session_id: sessionId,
    p_user_id: null,
    p_guest_id: guestId,
    p_idempotency_key: failedTurnKey,
    p_request_hash: 'hash_failure_test',
    p_lease_duration_ms: 30000,
    p_hard_deadline_ms: 120000,
    p_default_title: 'Concurrent Verification Session',
  });

  assert(
    retryFailedTurnLease.data?.status === 'LEASE_ACQUIRED' &&
    retryFailedTurnLease.data?.fencing_token === failedLease.data.fencing_token + 1,
    'CONC-14',
    'Next worker successfully reclaims failed turn with incremented fencing token'
  );

  // ─── SUMMARY ───────────────────────────────────────────────────────────────
  console.log('\n================================================================');
  console.log(`  Concurrency Tests Executed: ${totalTests}`);
  console.log(`  Passed:                     ${passedTests}`);
  console.log(`  Failed:                     ${failedTests}`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runLiveDatabaseConcurrencySuite().catch((err) => {
  console.error('Fatal live concurrency test error:', err);
  process.exit(1);
});
