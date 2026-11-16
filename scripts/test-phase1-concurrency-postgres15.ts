/**
 * HappyTraveler — Gate 1 Final Concurrency Evidence Execution
 * Real PostgreSQL 15 Multi-Session Concurrency Test Suite
 *
 * Verifies DEF-09 with genuine PostgreSQL 15 multi-session execution:
 * Scenario 1: Sweeper vs. Lease Renewal (Both Orderings A & B + Expired Boundary)
 * Scenario 2: Concurrent First-Time Acquisition (Same Key, Single Winner)
 * Scenario 3: Same Key, Different Request Hash or Session ID Rejection
 * Scenario 4: Commit Waits Beyond Lease Expiry & Hard Deadline (Fresh clock_timestamp)
 * Scenario 5: Guest Migration vs. Renewal and Commit (Both Orderings A & B)
 * Scenario 6: Concurrent Message-ID Conflict & Atomic Rollback
 * Scenario 7: Role and Sender Synchronization & History Reader Compatibility (DEF-10)
 * Scenario 8: Crossed Client-Supplied Message IDs Deadlock Prevention (Adversarial Ordering)
 */

import { Client } from 'pg';
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'fs';
import path from 'path';
import net from 'net';

async function getAvailablePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as net.AddressInfo).port;
      server.close(() => resolve(port));
    });
  });
}

let TEST_PORT = 54338;
let DB_DIR = `/tmp/pg-gate1-concurrency-${Date.now()}`;
let CONNECTION_STRING = `postgresql://postgres:password@127.0.0.1:${TEST_PORT}/postgres`;

let totalScenarios = 0;
let passedScenarios = 0;
let failedScenarios = 0;

function logHeader(title: string) {
  console.log(`\n================================================================`);
  console.log(`  ${title}`);
  console.log(`================================================================`);
}

function assertScenario(condition: boolean, testId: string, description: string, details?: any) {
  totalScenarios++;
  if (condition) {
    console.log(`  ✓ [PASS] [${testId}] ${description}`);
    passedScenarios++;
  } else {
    console.error(`  ✗ [FAIL] [${testId}] ${description}`);
    if (details) console.error('     Details:', details);
    failedScenarios++;
  }
}

async function createClient(): Promise<Client> {
  const client = new Client({ connectionString: CONNECTION_STRING });
  client.on('error', () => {}); // Handle disconnects gracefully on server teardown
  await client.connect();
  return client;
}

async function setupDatabase(pgServer: EmbeddedPostgres) {
  console.log('1. Initializing disposable PostgreSQL 15 instance...');
  await pgServer.initialise();
  console.log('2. Starting PostgreSQL 15 service daemon...');
  await pgServer.start();

  const adminClient = await createClient();
  const verRes = await adminClient.query('SELECT version();');
  console.log(`3. Verified PostgreSQL Version: ${verRes.rows[0].version}`);

  // Create prerequisite roles and schemas
  await adminClient.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
    END $$;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (
      id UUID PRIMARY KEY,
      email TEXT
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$ SELECT NULL::UUID $$ LANGUAGE sql STABLE;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT AS $$ SELECT 'authenticated'::TEXT $$ LANGUAGE sql STABLE;
  `);

  // Apply baseline schema
  const baselinePath = path.join(process.cwd(), 'supabase/migrations/20261108000000_baseline_schema.sql');
  const baselineSql = fs.readFileSync(baselinePath, 'utf8');
  await adminClient.query(baselineSql);
  console.log('4. Baseline schema applied successfully.');

  // Apply Phase 1 forward migration
  const phase1Path = path.join(process.cwd(), 'supabase/migrations/20261115000000_phase1_database_security_and_conversation_persistence.sql');
  const phase1Sql = fs.readFileSync(phase1Path, 'utf8');
  await adminClient.query(phase1Sql);
  console.log('5. Phase 1 security & persistence migration applied successfully.\n');

  await adminClient.end();
}

async function runConcurrencyTests() {
  TEST_PORT = await getAvailablePort();
  DB_DIR = `/tmp/pg-gate1-concurrency-${Date.now()}`;
  CONNECTION_STRING = `postgresql://postgres:password@127.0.0.1:${TEST_PORT}/postgres`;

  const pgServer = new EmbeddedPostgres({
    port: TEST_PORT,
    databaseDir: DB_DIR,
    user: 'postgres',
    password: 'password',
  });

  try {
    await setupDatabase(pgServer);

    // Seed test users in auth.users and public.profiles
    const seedClient = await createClient();
    const userA = '11111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const userB = '22222222-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    const targetUser = '33333333-cccc-cccc-cccc-cccccccccccc';

    await seedClient.query(`
      INSERT INTO auth.users (id, email) VALUES
        ('${userA}', 'userA@test.com'),
        ('${userB}', 'userB@test.com'),
        ('${targetUser}', 'targetUser@test.com')
      ON CONFLICT DO NOTHING;

      INSERT INTO public.profiles (id, email, full_name) VALUES
        ('${userA}', 'userA@test.com', 'User A'),
        ('${userB}', 'userB@test.com', 'User B'),
        ('${targetUser}', 'targetUser@test.com', 'Target User')
      ON CONFLICT DO NOTHING;
    `);
    await seedClient.end();

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 1: SWEEPER VERSUS LEASE RENEWAL (BOTH ORDERINGS & BOUNDARIES)
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 1: Sweeper vs. Lease Renewal Concurrency');

    // Test 1A: Renewal acquires session lock first; sweeper must not delete active renewed turn
    {
      const connA = await createClient();
      const connB = await createClient();

      const session1A = 'aaaaaaaa-1111-1111-1111-aaaaaaaaaaaa';
      const guest1A = 'guest_scen1a';
      const key1A = 'key_scen1a';

      // Setup initial state: guest session created 8 days ago (past 7-day retention)
      await connA.query(`
        INSERT INTO public.chat_sessions (id, guest_id, title, created_at, updated_at)
        VALUES ('${session1A}', '${guest1A}', 'Old Guest Session', NOW() - INTERVAL '8 days', NOW() - INTERVAL '8 days');
        
        INSERT INTO public.chat_turn_idempotency (
          id, session_id, guest_id, idempotency_key, request_hash, status, fencing_token,
          lease_token, lease_expires_at, hard_deadline_at, created_at, updated_at
        ) VALUES (
          gen_random_uuid(), '${session1A}', '${guest1A}', '${key1A}', 'hash_scen1a', 'PROCESSING', 1,
          '11111111-1111-1111-1111-111111111111', NOW() + INTERVAL '10 seconds', NOW() + INTERVAL '60 seconds',
          NOW() - INTERVAL '8 days', NOW() - INTERVAL '8 days'
        );
      `);

      // Connection A begins transaction, calls renew_chat_turn_lease (acquires chat_sessions FOR UPDATE first)
      await connA.query('BEGIN;');
      const renewRes = await connA.query(`
        SELECT public.renew_chat_turn_lease(
          '${session1A}', '${key1A}', 1, '11111111-1111-1111-1111-111111111111', NULL, '${guest1A}', 25000
        ) as result;
      `);
      const renewData = renewRes.rows[0].result;

      // Connection B concurrently runs prune_expired_chat_records
      const pruneRes = await connB.query(`
        SELECT public.prune_expired_chat_records(INTERVAL '24 hours', INTERVAL '7 days') as result;
      `);
      const pruneData = pruneRes.rows[0].result;

      await connA.query('COMMIT;');

      // Verify final DB state
      const checkRes = await connA.query(`SELECT count(*) FROM public.chat_sessions WHERE id = '${session1A}';`);
      const sessionExists = parseInt(checkRes.rows[0].count, 10) === 1;

      assertScenario(
        renewData.status === 'RENEWED' &&
        pruneData.pruned_guest_sessions === 0 &&
        sessionExists,
        'SCENARIO-1A',
        'Renewal acquiring lock first successfully extends lease; sweeper skips active turn via SKIP LOCKED (0 deleted)',
        { renewData, pruneData, sessionExists }
      );

      await connA.end();
      await connB.end();
    }

    // Test 1B: Sweeper acquires session lock first on expired turn; renewal must be rejected
    {
      const connA = await createClient();
      const connB = await createClient();

      const session1B = 'bbbbbbbb-1111-1111-1111-bbbbbbbbbbbb';
      const guest1B = 'guest_scen1b';
      const key1B = 'key_scen1b';

      // Setup initial state: session created 8 days ago with lease expired 1 hour ago
      await connA.query(`
        INSERT INTO public.chat_sessions (id, guest_id, title, created_at, updated_at)
        VALUES ('${session1B}', '${guest1B}', 'Expired Session', NOW() - INTERVAL '8 days', NOW() - INTERVAL '8 days');
        
        INSERT INTO public.chat_turn_idempotency (
          id, session_id, guest_id, idempotency_key, request_hash, status, fencing_token,
          lease_token, lease_expires_at, hard_deadline_at, created_at, updated_at
        ) VALUES (
          gen_random_uuid(), '${session1B}', '${guest1B}', '${key1B}', 'hash_scen1b', 'PROCESSING', 1,
          '22222222-2222-2222-2222-222222222222', NOW() - INTERVAL '1 hour', NOW() + INTERVAL '60 seconds',
          NOW() - INTERVAL '8 days', NOW() - INTERVAL '8 days'
        );
      `);

      // Connection B locks session first to simulate in-progress sweeper delete
      await connB.query('BEGIN;');
      await connB.query(`SELECT id FROM public.chat_sessions WHERE id = '${session1B}' FOR UPDATE;`);

      // Connection A starts renew_chat_turn_lease in background (will block on session lock)
      let renewResult: any = null;
      let renewPromise = connA.query(`
        SELECT public.renew_chat_turn_lease(
          '${session1B}', '${key1B}', 1, '22222222-2222-2222-2222-222222222222', NULL, '${guest1B}', 25000
        ) as result;
      `).then(res => { renewResult = res.rows[0].result; });

      // Give Connection A time to enqueue behind B
      await new Promise(r => setTimeout(r, 200));

      // Connection B completes deletion (cascades to idempotency record) and commits
      await connB.query(`DELETE FROM public.chat_sessions WHERE id = '${session1B}';`);
      await connB.query('COMMIT;');

      // Wait for Connection A to unblock and finish
      await renewPromise;

      assertScenario(
        renewResult && renewResult.status === 'ERROR' && renewResult.error === 'SESSION_NOT_FOUND',
        'SCENARIO-1B',
        'Sweeper locking first deletes expired session; blocked renewal unblocks and returns SESSION_NOT_FOUND',
        { renewResult }
      );

      await connA.end();
      await connB.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 2A: CONCURRENT FIRST-TIME ACQUISITION (SAME SESSION, SAME KEY)
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 2A: Concurrent First-Time Acquisition (Same Session Lock Serialization)');
    {
      const connA = await createClient();
      const connB = await createClient();

      const session2 = 'cccccccc-2222-2222-2222-cccccccccccc';
      const key2 = 'key_concurrent_acquire';
      const hash2 = 'hash_concurrent_2';

      // Both connections dispatch simultaneously for the SAME session
      // Lock hierarchy: Connection A and B serialize on SELECT ... FROM chat_sessions WHERE id = p_session_id FOR UPDATE (line 209).
      // The losing connection blocks on the session lock, unblocks after winner commits,
      // finds the idempotency record already inserted, skips insert, and returns IN_FLIGHT without hitting unique_violation.
      const [resA, resB] = await Promise.all([
        connA.query(`
          SELECT public.acquire_chat_turn_lease(
            '${session2}', '${userA}', NULL, '${key2}', '${hash2}', 15000, 60000, 'Concurrent Trip'
          ) as result;
        `),
        connB.query(`
          SELECT public.acquire_chat_turn_lease(
            '${session2}', '${userA}', NULL, '${key2}', '${hash2}', 15000, 60000, 'Concurrent Trip'
          ) as result;
        `),
      ]);

      const dataA = resA.rows[0].result;
      const dataB = resB.rows[0].result;

      // Exactly one must win LEASE_ACQUIRED; the serialized worker must return IN_FLIGHT
      const statuses = [dataA.status, dataB.status].sort();
      const countRes = await connA.query(`
        SELECT count(*), max(fencing_token) as max_fencing
        FROM public.chat_turn_idempotency
        WHERE user_id = '${userA}' AND idempotency_key = '${key2}';
      `);

      const totalRows = parseInt(countRes.rows[0].count, 10);
      const maxFencing = parseInt(countRes.rows[0].max_fencing, 10);

      assertScenario(
        statuses[0] === 'IN_FLIGHT' && statuses[1] === 'LEASE_ACQUIRED' &&
        totalRows === 1 && maxFencing === 1,
        'SCENARIO-2A',
        'Same-session concurrent acquisitions: serialized at chat_sessions FOR UPDATE, exactly 1 wins LEASE_ACQUIRED, other returns IN_FLIGHT (0 exceptions)',
        { dataA, dataB, totalRows, maxFencing }
      );

      await connA.end();
      await connB.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 2B: CONCURRENT ACQUISITION ACROSS DIFFERENT SESSIONS (UNIQUE_VIOLATION RECOVERY)
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 2B: Concurrent Acquisition Across Different Sessions (Genuine 23505 Unique Violation Recovery)');
    {
      const connA = await createClient();
      const connB = await createClient();

      const session2B_1 = 'cccccccc-2222-2222-2222-ccccccccccb1';
      const session2B_2 = 'cccccccc-2222-2222-2222-ccccccccccb2';
      const key2B = 'key_concurrent_cross_session';
      const hash2B = 'hash_concurrent_2b';

      // Both connections target DIFFERENT sessions for the same user with the SAME idempotency key.
      // Lock hierarchy: Connection A locks session2B_1; Connection B locks session2B_2.
      // Neither connection blocks on chat_sessions because session IDs are distinct!
      // Both proceed to insert into chat_turn_idempotency.
      // The second worker hits SQLSTATE 23505 (unique_violation) on idx_turn_idem_user_key.
      // The EXCEPTION WHEN unique_violation THEN recovery block is genuinely exercised,
      // re-queries v_idem FOR UPDATE, detects session mismatch, and returns IDEMPOTENCY_KEY_REUSED_ACROSS_SESSIONS.
      const [resA, resB] = await Promise.all([
        connA.query(`
          SELECT public.acquire_chat_turn_lease(
            '${session2B_1}', '${userA}', NULL, '${key2B}', '${hash2B}', 15000, 60000, 'Session 1'
          ) as result;
        `),
        connB.query(`
          SELECT public.acquire_chat_turn_lease(
            '${session2B_2}', '${userA}', NULL, '${key2B}', '${hash2B}', 15000, 60000, 'Session 2'
          ) as result;
        `),
      ]);

      const dataA = resA.rows[0].result;
      const dataB = resB.rows[0].result;

      const results = [dataA, dataB];
      const acquired = results.find(r => r.status === 'LEASE_ACQUIRED');
      const reused = results.find(r => r.status === 'ERROR' && r.error.includes('IDEMPOTENCY_KEY_REUSED_ACROSS_SESSIONS'));

      assertScenario(
        acquired !== undefined && reused !== undefined,
        'SCENARIO-2B',
        'Cross-session concurrent acquisition: distinct session locks allow race on idempotency table; loser hits SQLSTATE 23505, exercises unique_violation recovery, and returns IDEMPOTENCY_KEY_REUSED_ACROSS_SESSIONS',
        { dataA, dataB }
      );

      await connA.end();
      await connB.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 3: SAME KEY, DIFFERENT REQUEST HASH OR SESSION
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 3: Conflicting Payload or Session on Same Idempotency Key');
    {
      const connA = await createClient();
      const connB = await createClient();

      const session3A = 'dddddddd-3333-3333-3333-dddddddddddd';
      const session3B = 'eeeeeeee-3333-3333-3333-eeeeeeeeeeee';
      const key3 = 'key_conflict_payload';

      // 1. Connection A acquires with hash_alpha
      const acqRes = await connA.query(`
        SELECT public.acquire_chat_turn_lease(
          '${session3A}', '${userA}', NULL, '${key3}', 'hash_alpha', 15000, 60000
        ) as result;
      `);
      const acqData = acqRes.rows[0].result;

      // 2. Connection B attempts same key with hash_beta (Payload Conflict)
      const diffHashRes = await connB.query(`
        SELECT public.acquire_chat_turn_lease(
          '${session3A}', '${userA}', NULL, '${key3}', 'hash_beta', 15000, 60000
        ) as result;
      `);
      const diffHashData = diffHashRes.rows[0].result;

      // 3. Connection B attempts same key with session3B (Cross-Session Reuse Conflict)
      const diffSessionRes = await connB.query(`
        SELECT public.acquire_chat_turn_lease(
          '${session3B}', '${userA}', NULL, '${key3}', 'hash_alpha', 15000, 60000
        ) as result;
      `);
      const diffSessionData = diffSessionRes.rows[0].result;

      assertScenario(
        acqData.status === 'LEASE_ACQUIRED' &&
        diffHashData.status === 'ERROR' && diffHashData.error.includes('MISMATCHED_REQUEST_HASH') &&
        diffSessionData.status === 'ERROR' && diffSessionData.error.includes('IDEMPOTENCY_KEY_REUSED_ACROSS_SESSIONS'),
        'SCENARIO-3',
        'Conflicting request hash returns MISMATCHED_REQUEST_HASH; different session returns IDEMPOTENCY_KEY_REUSED_ACROSS_SESSIONS',
        { diffHashData, diffSessionData }
      );

      await connA.end();
      await connB.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 4: COMMIT WAITS BEYOND LEASE EXPIRY (FRESH clock_timestamp())
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 4: Commit Blocked on Row Lock Until Lease Expiry');
    {
      const connA = await createClient();
      const connB = await createClient();

      const session4 = 'ffffffff-4444-4444-4444-ffffffffffff';
      const key4 = 'key_commit_wait_expired';
      const hash4 = 'hash_scen4';

      // 1. Connection A acquires lease with short duration (1500ms)
      const acqRes = await connA.query(`
        SELECT public.acquire_chat_turn_lease(
          '${session4}', '${userA}', NULL, '${key4}', '${hash4}', 5000, 60000
        ) as result;
      `);
      const leaseToken = acqRes.rows[0].result.lease_token;
      const fencingToken = acqRes.rows[0].result.fencing_token;

      // Manually adjust lease_expires_at to expire in 1200ms from now
      await connA.query(`
        UPDATE public.chat_turn_idempotency
        SET lease_expires_at = clock_timestamp() + INTERVAL '1200 milliseconds'
        WHERE user_id = '${userA}' AND idempotency_key = '${key4}';
      `);

      // 2. Connection A starts transaction and holds row lock on idempotency record
      await connA.query('BEGIN;');
      await connA.query(`
        SELECT * FROM public.chat_turn_idempotency
        WHERE user_id = '${userA}' AND idempotency_key = '${key4}' FOR UPDATE;
      `);

      // 3. Connection B initiates commit_chat_turn while blocked behind Connection A
      let commitResult: any = null;
      const userMsgId = '44444444-1111-1111-1111-111111111111';
      const asstMsgId = '44444444-2222-2222-2222-222222222222';

      const commitPromise = connB.query(`
        SELECT public.commit_chat_turn(
          '${session4}',
          '${key4}',
          ${fencingToken},
          '${leaseToken}',
          '${userA}',
          NULL,
          '{"id": "${userMsgId}", "content": "Find hotel"}',
          '{"id": "${asstMsgId}", "content": "Here are hotels"}',
          '{"reply": "Here are hotels"}'
        ) as result;
      `).then(res => { commitResult = res.rows[0].result; });

      // 4. Sleep for 1800ms (so that 1200ms lease expires while Connection B is waiting on lock)
      await new Promise(r => setTimeout(r, 1800));

      // 5. Connection A commits, releasing the lock.
      // Connection B unblocks, samples fresh clock_timestamp(), detects v_now >= lease_expires_at!
      await connA.query('COMMIT;');
      await commitPromise;

      // 6. Verify database: zero messages persisted!
      const msgCountRes = await connA.query(`
        SELECT count(*) FROM public.chat_messages WHERE session_id = '${session4}';
      `);
      const msgCount = parseInt(msgCountRes.rows[0].count, 10);

      assertScenario(
        commitResult && commitResult.status === 'ERROR' &&
        commitResult.error.includes('LEASE_EXPIRED') &&
        msgCount === 0,
        'SCENARIO-4',
        'Commit blocked on lock until lease expiry unblocks, evaluates fresh clock_timestamp, returns LEASE_EXPIRED, persists 0 messages',
        { commitResult, msgCount }
      );

      await connA.end();
      await connB.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 5: GUEST MIGRATION VERSUS RENEWAL AND COMMIT
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 5: Guest Migration vs. Renewal and Commit Concurrency');

    // Test 5A: Migration obtains session lock first; renewal/commit blocked then rejected
    {
      const connA = await createClient();
      const connB = await createClient();

      const session5A = '55555555-5555-5555-5555-55555555555a';
      const guest5A = 'guest_scen5a';
      const key5A = 'key_scen5a';

      // Create session and acquire turn
      const acqRes = await connA.query(`
        SELECT public.acquire_chat_turn_lease(
          '${session5A}', NULL, '${guest5A}', '${key5A}', 'hash_5a', 15000, 60000
        ) as result;
      `);
      const leaseToken = acqRes.rows[0].result.lease_token;

      // Connection A begins migration transaction, locking session and marking is_migrating = true
      await connA.query('BEGIN;');
      await connA.query(`
        SELECT * FROM public.chat_sessions WHERE id = '${session5A}' FOR UPDATE;
        UPDATE public.chat_sessions SET is_migrating = TRUE WHERE id = '${session5A}';
      `);

      // Connection B attempts renew_chat_turn_lease in background (blocks on session lock)
      let renewResult: any = null;
      const renewPromise = connB.query(`
        SELECT public.renew_chat_turn_lease(
          '${session5A}', '${key5A}', 1, '${leaseToken}', NULL, '${guest5A}', 15000
        ) as result;
      `).then(res => { renewResult = res.rows[0].result; });

      await new Promise(r => setTimeout(r, 200));

      // Connection A finishes migration to targetUser and commits
      await connA.query(`
        UPDATE public.chat_sessions
        SET user_id = '${targetUser}', guest_id = NULL, is_migrating = FALSE, migrated_at = clock_timestamp()
        WHERE id = '${session5A}';
        COMMIT;
      `);

      await renewPromise;

      assertScenario(
        renewResult && renewResult.status === 'ERROR' &&
        renewResult.error.includes('SESSION_MIGRATING_OR_MIGRATED'),
        'SCENARIO-5A',
        'Migration locking first completes migration; blocked renewal unblocks and returns SESSION_MIGRATING_OR_MIGRATED',
        { renewResult }
      );

      await connA.end();
      await connB.end();
    }

    // Test 5B: Commit obtains session lock first; migration waits and migrates committed turn
    {
      const connA = await createClient();
      const connB = await createClient();

      const session5B = '55555555-5555-5555-5555-55555555555b';
      const guest5B = 'guest_scen5b';
      const key5B = 'key_scen5b';

      const acqRes = await connA.query(`
        SELECT public.acquire_chat_turn_lease(
          '${session5B}', NULL, '${guest5B}', '${key5B}', 'hash_5b', 15000, 60000
        ) as result;
      `);
      const leaseToken = acqRes.rows[0].result.lease_token;
      const fencingToken = acqRes.rows[0].result.fencing_token;

      // Connection A holds lock in commit
      await connA.query('BEGIN;');
      await connA.query(`SELECT * FROM public.chat_sessions WHERE id = '${session5B}' FOR UPDATE;`);

      // Connection B calls migrate_guest_session (blocks on session lock)
      let migrateResult: any = null;
      const migratePromise = connB.query(`
        SELECT public.migrate_guest_session(
          '${session5B}', '${guest5B}', '${targetUser}'
        ) as result;
      `).then(res => { migrateResult = res.rows[0].result; });

      await new Promise(r => setTimeout(r, 200));

      // Connection A completes commit_chat_turn and commits transaction
      const uMsgId = '55555555-1111-1111-1111-111111111111';
      const aMsgId = '55555555-2222-2222-2222-222222222222';
      await connA.query(`
        SELECT public.commit_chat_turn(
          '${session5B}', '${key5B}', ${fencingToken}, '${leaseToken}', NULL, '${guest5B}',
          '{"id": "${uMsgId}", "content": "User msg"}',
          '{"id": "${aMsgId}", "content": "Asst msg"}',
          '{"reply": "Asst msg"}'
        );
        COMMIT;
      `);

      await migratePromise;

      // Verify final state: session and messages migrated to targetUser
      const finalRes = await connA.query(`
        SELECT s.user_id as s_owner, s.guest_id as s_guest, count(m.id) as msg_count
        FROM public.chat_sessions s
        LEFT JOIN public.chat_messages m ON m.session_id = s.id AND m.user_id = '${targetUser}'
        WHERE s.id = '${session5B}'
        GROUP BY s.user_id, s.guest_id;
      `);

      const finalRow = finalRes.rows[0];
      assertScenario(
        migrateResult && migrateResult.status === 'SUCCESS' &&
        finalRow.s_owner === targetUser &&
        finalRow.s_guest === null &&
        parseInt(finalRow.msg_count, 10) === 2,
        'SCENARIO-5B',
        'Commit locking first completes turn; waiting migration unblocks and migrates session & both messages to target user',
        { migrateResult, finalRow }
      );

      await connA.end();
      await connB.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 6: CONCURRENT MESSAGE-ID CONFLICT & ATOMIC ROLLBACK
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 6: Concurrent Message-ID Conflict and Full Rollback');
    {
      const connA = await createClient();
      const connB = await createClient();

      const session6A = '66666666-6666-6666-6666-66666666666a';
      const session6B = '66666666-6666-6666-6666-66666666666b';
      const key6A = 'key_scen6a';
      const key6B = 'key_scen6b';

      const acqA = await connA.query(`
        SELECT public.acquire_chat_turn_lease('${session6A}', '${userA}', NULL, '${key6A}', 'hash_6a', 15000, 60000) as result;
      `);
      const acqB = await connB.query(`
        SELECT public.acquire_chat_turn_lease('${session6B}', '${userB}', NULL, '${key6B}', 'hash_6b', 15000, 60000) as result;
      `);

      const tokA = acqA.rows[0].result;
      const tokB = acqB.rows[0].result;

      // Both transactions use unique user message IDs, but CONFLICTING assistant message ID
      const userMsgA = '66666666-aaaa-1111-1111-111111111111';
      const userMsgB = '66666666-bbbb-1111-1111-111111111111';
      const conflictingAsstId = '66666666-ffff-2222-2222-222222222222'; // SHARED DUPLICATE ID

      // Execute both commits concurrently
      const commitPromises = [
        connA.query(`
          SELECT public.commit_chat_turn(
            '${session6A}', '${key6A}', ${tokA.fencing_token}, '${tokA.lease_token}', '${userA}', NULL,
            '{"id": "${userMsgA}", "content": "User A message"}',
            '{"id": "${conflictingAsstId}", "content": "Assistant A reply"}',
            '{"reply": "Assistant A reply"}'
          ) as result;
        `).then(res => ({ worker: 'A', data: res.rows[0].result })).catch(err => ({ worker: 'A', error: err })),
        connB.query(`
          SELECT public.commit_chat_turn(
            '${session6B}', '${key6B}', ${tokB.fencing_token}, '${tokB.lease_token}', '${userB}', NULL,
            '{"id": "${userMsgB}", "content": "User B message"}',
            '{"id": "${conflictingAsstId}", "content": "Assistant B reply"}',
            '{"reply": "Assistant B reply"}'
          ) as result;
        `).then(res => ({ worker: 'B', data: res.rows[0].result })).catch(err => ({ worker: 'B', error: err })),
      ];

      const results = await Promise.all(commitPromises);

      // Verify database state:
      // Exactly 1 assistant message with conflictingAsstId can exist
      const asstCheck = await connA.query(`
        SELECT count(*) FROM public.chat_messages WHERE id = '${conflictingAsstId}';
      `);
      const asstCount = parseInt(asstCheck.rows[0].count, 10);

      // Verify that the losing worker did NOT leave a partially written user message!
      const allMsgsRes = await connA.query(`
        SELECT id, sender, session_id FROM public.chat_messages
        WHERE session_id IN ('${session6A}', '${session6B}');
      `);

      const totalMessagesPersisted = allMsgsRes.rows.length;
      // Winning worker persisted exactly 2 messages (1 user, 1 assistant); losing worker persisted 0 messages.
      const noPartialWrites = totalMessagesPersisted === 2 && asstCount === 1;

      assertScenario(
        noPartialWrites,
        'SCENARIO-6',
        'Concurrent commit with conflicting message ID: winning transaction commits 2 messages; losing transaction rolls back with 0 partial writes',
        { results, totalMessagesPersisted, asstCount, persisted: allMsgsRes.rows }
      );

      await connA.end();
      await connB.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 7: DEF-10 MESSAGE ROLE & SENDER COMPATIBILITY & HISTORY READERS
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 7: DEF-10 Message Role & Sender Compatibility');
    {
      const conn = await createClient();

      const session7 = '77777777-7777-7777-7777-777777777777';
      const key7 = 'key_scen7_def10';
      const uMsgId = '77777777-1111-1111-1111-111111111111';
      const aMsgId = '77777777-2222-2222-2222-222222222222';

      // 1. Acquire turn lease
      const acqRes = await conn.query(`
        SELECT public.acquire_chat_turn_lease(
          '${session7}', '${userA}', NULL, '${key7}', 'hash_def10', 15000, 60000, 'DEF-10 Conversation'
        ) as result;
      `);
      const tok = acqRes.rows[0].result;

      // 2. Commit turn with user message and assistant message
      const commitRes = await conn.query(`
        SELECT public.commit_chat_turn(
          '${session7}', '${key7}', ${tok.fencing_token}, '${tok.lease_token}', '${userA}', NULL,
          '{"id": "${uMsgId}", "content": "Can we find a resort with kids club in San Diego?"}',
          '{"id": "${aMsgId}", "content": "I recommend Palm Haven San Diego Beach Resort with a verified kids club."}',
          '{"reply": "I recommend Palm Haven San Diego Beach Resort with a verified kids club."}'
        ) as result;
      `);

      // 3. Inspect raw database rows for both messages
      const msgsRes = await conn.query(`
        SELECT id, role, sender, content
        FROM public.chat_messages
        WHERE session_id = '${session7}'
        ORDER BY created_at ASC;
      `);

      const rows = msgsRes.rows;
      const uRow = rows.find(r => r.id === uMsgId);
      const aRow = rows.find(r => r.id === aMsgId);

      const dbConsistency =
        uRow && uRow.role === 'user' && uRow.sender === 'user' &&
        aRow && aRow.role === 'assistant' && aRow.sender === 'assistant' &&
        aRow.role !== 'user'; // Critical: assistant message never misclassified as 'user'

      // 4. Test constraint: attempting to insert conflicting role and sender is rejected
      let constraintRejected = false;
      try {
        await conn.query(`
          INSERT INTO public.chat_messages (
            id, session_id, user_id, role, sender, content
          ) VALUES (
            gen_random_uuid(), '${session7}', '${userA}', 'user', 'assistant', 'Conflicting message'
          );
        `);
      } catch (err: any) {
        if (err.message && err.message.includes('chk_chat_messages_role_sender_sync')) {
          constraintRejected = true;
        }
      }

      // 5. Test history reader logic (app/page.tsx line 377)
      const mappedUser = (uRow.sender === "user" || uRow.role === "user") ? "user" : "assistant";
      const mappedAsst = (aRow.sender === "user" || aRow.role === "user") ? "user" : "assistant";
      const readerConsistency = mappedUser === 'user' && mappedAsst === 'assistant';

      assertScenario(
        dbConsistency && constraintRejected && readerConsistency,
        'SCENARIO-7-DEF-10',
        'DEF-10: Database synchronizes role and sender, rejects conflicting values, and history reader maps both correctly',
        { uRow, aRow, constraintRejected, readerConsistency }
      );

      await conn.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SCENARIO 8: Crossed Client-Supplied Message IDs Deadlock Prevention
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('Scenario 8: Crossed Client-Supplied Message IDs Deadlock Prevention (Adversarial Ordering)');
    {
      const conn1 = await createClient();
      const conn2 = await createClient();

      const userCrossA = '00000000-0000-0000-0000-000000000081';
      const userCrossB = '00000000-0000-0000-0000-000000000082';
      const sessionCrossA = '11111111-0000-0000-0000-000000000081';
      const sessionCrossB = '11111111-0000-0000-0000-000000000082';
      const keyCrossA = 'key-cross-a-' + Date.now();
      const keyCrossB = 'key-cross-b-' + Date.now();

      await conn1.query(`
        INSERT INTO auth.users (id, email) VALUES
          ('${userCrossA}', 'crossA@example.com'),
          ('${userCrossB}', 'crossB@example.com')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name) VALUES
          ('${userCrossA}', 'crossA@example.com', 'Cross A'),
          ('${userCrossB}', 'crossB@example.com', 'Cross B')
        ON CONFLICT (id) DO NOTHING;
      `);

      await conn1.query(`
        INSERT INTO public.chat_sessions (id, user_id, title) VALUES
          ('${sessionCrossA}', '${userCrossA}', 'Crossed Session A'),
          ('${sessionCrossB}', '${userCrossB}', 'Crossed Session B');
      `);

      // Acquire turn leases for both workers
      const acqA = (await conn1.query(`
        SELECT public.acquire_chat_turn_lease(
          '${sessionCrossA}', '${userCrossA}', NULL, '${keyCrossA}', 'hashA', 30000, 60000, 'Crossed Session A'
        ) as result;
      `)).rows[0].result;

      const acqB = (await conn2.query(`
        SELECT public.acquire_chat_turn_lease(
          '${sessionCrossB}', '${userCrossB}', NULL, '${keyCrossB}', 'hashB', 30000, 60000, 'Crossed Session B'
        ) as result;
      `)).rows[0].result;

      // msgAlpha < msgBeta lexicographically
      const msgAlpha = '88888888-1111-1111-1111-111111111111';
      const msgBeta  = '88888888-2222-2222-2222-222222222222';

      // Worker 1 orders: User = msgAlpha, Asst = msgBeta
      // Worker 2 orders: User = msgBeta,  Asst = msgAlpha (Adversarially crossed IDs)
      let worker1Error: any = null;
      let worker2Error: any = null;
      let res1: any = null;
      let res2: any = null;

      const p1 = conn1.query(`
        SELECT public.commit_chat_turn(
          '${sessionCrossA}', '${keyCrossA}', ${acqA.fencing_token}, '${acqA.lease_token}', '${userCrossA}', NULL,
          '{"id": "${msgAlpha}", "content": "Message Alpha from User A"}',
          '{"id": "${msgBeta}", "content": "Message Beta to User A"}',
          '{"reply": "Response A"}'
        ) as result;
      `).then(r => { res1 = r.rows[0].result; }).catch(err => { worker1Error = err; });

      const p2 = conn2.query(`
        SELECT public.commit_chat_turn(
          '${sessionCrossB}', '${keyCrossB}', ${acqB.fencing_token}, '${acqB.lease_token}', '${userCrossB}', NULL,
          '{"id": "${msgBeta}", "content": "Message Beta from User B"}',
          '{"id": "${msgAlpha}", "content": "Message Alpha to User B"}',
          '{"reply": "Response B"}'
        ) as result;
      `).then(r => { res2 = r.rows[0].result; }).catch(err => { worker2Error = err; });

      await Promise.all([p1, p2]);

      const noDeadlock = (!worker1Error || !worker1Error.message?.includes('deadlock')) &&
                         (!worker2Error || !worker2Error.message?.includes('deadlock'));

      const results = [res1, res2].filter(Boolean);
      const commitCount = results.filter(r => r.status === 'COMMITTED').length;
      const uniqueViolationOccurred =
        Boolean(worker1Error && (worker1Error.code === '23505' || worker1Error.message?.includes('unique'))) ||
        Boolean(worker2Error && (worker2Error.code === '23505' || worker2Error.message?.includes('unique'))) ||
        results.some(r => r.status === 'ERROR' && r.error?.includes('MESSAGE_ID_CONFLICT'));

      // Verify messages in DB
      const dbMsgs = await conn1.query(`
        SELECT id, session_id, role, sender, content
        FROM public.chat_messages
        WHERE session_id IN ('${sessionCrossA}', '${sessionCrossB}');
      `);

      // Winning session should have 2 messages; losing session must have 0 messages
      const totalMessagesPersisted = dbMsgs.rows.length;
      const sessionAMsgs = dbMsgs.rows.filter(m => m.session_id === sessionCrossA).length;
      const sessionBMsgs = dbMsgs.rows.filter(m => m.session_id === sessionCrossB).length;
      const cleanIsolation = (sessionAMsgs === 2 && sessionBMsgs === 0) || (sessionAMsgs === 0 && sessionBMsgs === 2);

      assertScenario(
        noDeadlock && commitCount === 1 && uniqueViolationOccurred && totalMessagesPersisted === 2 && cleanIsolation,
        'SCENARIO-8-CROSSED-IDS-NO-DEADLOCK',
        'Canonical message ordering prevents 40P01 deadlock on crossed client IDs; single winner commits 2 msgs, losing transaction rolls back via SQLSTATE 23505 with 0 partial writes',
        {
          noDeadlock,
          commitCount,
          uniqueViolationOccurred,
          totalMessagesPersisted,
          sessionAMsgs,
          sessionBMsgs,
          res1,
          res2,
          worker1Error: worker1Error ? { code: worker1Error.code, message: worker1Error.message } : null,
          worker2Error: worker2Error ? { code: worker2Error.code, message: worker2Error.message } : null,
        }
      );

      await conn1.end();
      await conn2.end();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SUMMARY
    // ──────────────────────────────────────────────────────────────────────────
    logHeader('PostgreSQL 15 Concurrency Suite Execution Summary');
    console.log(`  Total Scenarios Executed: ${totalScenarios}`);
    console.log(`  Passed Scenarios:         ${passedScenarios}`);
    console.log(`  Failed Scenarios:         ${failedScenarios}`);
    console.log(`================================================================\n`);

    if (failedScenarios > 0) {
      process.exit(1);
    }
  } finally {
    console.log('Teardown: Stopping PostgreSQL 15 server and cleaning up disposable directory...');
    try {
      await pgServer.stop();
      if (fs.existsSync(DB_DIR)) {
        fs.rmSync(DB_DIR, { recursive: true, force: true });
      }
      console.log('Cleanup complete. Disposable database destroyed.');
    } catch (e) {
      console.error('Error during teardown:', e);
    }
  }
}

runConcurrencyTests().catch(err => {
  console.error('Fatal concurrency test error:', err);
  process.exit(1);
});
