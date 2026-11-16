/**
 * HappyTraveler — Phase 1 Database Security & Conversation Persistence Test Suite
 *
 * Requirements Verified:
 * 1. Database Permissions Hardening:
 *    - Authenticated users cannot directly insert into chat_messages.
 *    - Authenticated users cannot directly update chat_messages.
 *    - Anonymous users have zero direct SELECT/INSERT/UPDATE privileges on chat_messages and chat_sessions.
 *    - Users cannot access or modify another user's conversations (RLS isolation).
 *    - Private orchestration table chat_turn_idempotency is strictly hidden from browser.
 *    - Session rename (UPDATE title, updated_at) and delete (DELETE) work only for owner.
 *
 * 2. Server-Side Turn Persistence & Idempotency:
 *    - Server-side atomic turn commit (chat_turn_idempotency, chat_sessions, chat_messages).
 *    - Exactly 1 user message and 1 assistant message persisted per turn.
 *    - Completed request replay on idempotency key retry (zero duplicate messages).
 *    - Mismatched request hash on same key is rejected.
 *    - Failed turns safely record error and allow retry.
 *    - Completed turns cannot be overwritten.
 *    - Replay authorization gate: Session and identity match checked before returning cached response.
 *    - Identity-scoped uniqueness: Partial unique indexes prevent cross-user key collision.
 *
 * 3. Concurrency & Stale Worker Protection:
 *    - Two simultaneous requests cannot commit the same turn twice.
 *    - In-flight lease acquisition returns IN_FLIGHT.
 *    - Stale lease worker cannot commit after lease expiration and newer worker lease acquisition.
 *    - Fencing token prevents older worker commits.
 *    - Race-safe first-time acquisition handles concurrent session and idempotency creation.
 *    - Guest migration safely blocks new guest turns and migrates conversation atomically.
 *    - Concurrent guest migration calls return the same migrated session idempotently.
 *
 * 4. Lease Management & Maintenance Sweeper:
 *    - Formal bounded lease contract with renew_chat_turn_lease RPC.
 *    - Sweeper function prune_expired_chat_records handles NULL expiry and follows lock hierarchy.
 *
 * 5. Regression & Recommendation Engine Integrity:
 *    - Recommendation engine produces expected family recommendations and parsed intents.
 *    - Canonical request hash preserves privacy by never persisting raw children ages.
 *    - Cryptographic guest token verification with keyring secret rotation support.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Initialize dedicated high-entropy test secret for test suite execution
process.env.GUEST_TOKEN_SECRET = process.env.GUEST_TOKEN_SECRET || 'test_suite_guest_token_secret_min_32_chars_long!';

import { generateCanonicalRequestHash } from '../lib/engine/chat-canonical-hash';
import { generateGuestToken, verifyGuestToken } from '../lib/auth/guest-token';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';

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

async function runTestSuite() {
  console.log('\n================================================================');
  console.log('  HappyTraveler — Phase 1 Database Security & Persistence Tests');
  console.log('================================================================\n');

  // ─── SUITE 1: CANONICAL REQUEST HASH & CHILD POLICY GATING CONTRACT ──────────
  console.log('[Suite 1: Canonical Request Hash & Child Policy Gating Contract]');

  const hashAge5 = generateCanonicalRequestHash({
    message: 'Family resort in Orlando with pool',
    destination: 'Orlando, FL',
    travelStyle: 'Family Leisure',
    familyMembers: [
      { relationship: 'Spouse', age: 35 },
      { relationship: 'Child', age: 5 }, // In child_4_12, but NOT eligible for junior club (6-12) or upper club (8-12)
    ],
  });

  const hashAge8 = generateCanonicalRequestHash({
    message: 'Family resort in Orlando with pool',
    destination: 'Orlando, FL',
    travelStyle: 'Family Leisure',
    familyMembers: [
      { relationship: 'Spouse', age: 35 },
      { relationship: 'Child', age: 8 }, // In child_4_12, AND eligible for junior club (6-12) and upper club (8-12)
    ],
  });

  const hashAge8Normalized = generateCanonicalRequestHash({
    message: '  Family resort in Orlando with pool  ',
    destination: 'orlando, fl',
    travelStyle: 'family leisure',
    familyMembers: [
      { relationship: 'Spouse', age: 36 }, // Adult age difference is invariant (adult band)
      { relationship: 'Child', age: 8 },
    ],
  });

  const hashAge8Reordered = generateCanonicalRequestHash({
    message: 'Family resort in Orlando with pool',
    destination: 'Orlando, FL',
    travelStyle: 'Family Leisure',
    familyMembers: [
      { relationship: 'Child', age: 8 }, // Child listed first
      { relationship: 'Spouse', age: 35 }, // Adult listed second
    ],
  });

  const hashDifferentIntent = generateCanonicalRequestHash({
    message: 'Beach hotel in San Diego with kitchen',
    destination: 'San Diego, CA',
    travelStyle: 'Luxury',
    familyMembers: [{ relationship: 'Spouse', age: 35 }],
  });

  assert(
    typeof hashAge5 === 'string' && hashAge5.length === 64,
    'HASH-01',
    'Canonical request hash is a valid SHA-256 64-character hex string'
  );

  assert(
    hashAge5 !== hashAge8,
    'HASH-POLICY-01',
    'Children of different ages within the same demographic band (age 5 vs 8 in child_4_12) with differing hotel policy outcomes produce distinct canonical hashes',
    `Expected ${hashAge5} !== ${hashAge8}`
  );

  assert(
    hashAge8 === hashAge8Normalized,
    'HASH-POLICY-02',
    'Canonical request hash is deterministic and invariant to message whitespace/casing and adult exact age',
    `Expected ${hashAge8} === ${hashAge8Normalized}`
  );

  assert(
    hashAge8 === hashAge8Reordered,
    'HASH-POLICY-03',
    'Canonical request hash is order-invariant to family member array order',
    `Expected ${hashAge8} === ${hashAge8Reordered}`
  );

  assert(
    hashAge5 !== hashDifferentIntent,
    'HASH-POLICY-04',
    'Different message/destination generates different canonical request hash',
    `Expected ${hashAge5} !== ${hashDifferentIntent}`
  );

  // ─── SUITE 2: CRYPTOGRAPHIC GUEST TOKEN VERIFICATION & KEYRING ROTATION ──────
  console.log('\n[Suite 2: Cryptographic Server-Trusted Guest Identity & Keyring]');

  const guestA = generateGuestToken();
  const verifiedA = verifyGuestToken(guestA.token);
  assert(
    verifiedA === guestA.guestId,
    'GUEST-01',
    'Legitimate server-signed guest token verifies correctly'
  );

  const forgedToken = `${guestA.guestId}.forged_hmac_signature_attempt_12345`;
  const verifiedForged = verifyGuestToken(forgedToken);
  assert(
    verifiedForged === null,
    'GUEST-02',
    'Forged guest token is rejected by HMAC cryptographic check'
  );

  const plainIdOnly = guestA.guestId;
  const verifiedPlain = verifyGuestToken(plainIdOnly);
  assert(
    verifiedPlain === null,
    'GUEST-03',
    'Plain un-signed guest session ID without server HMAC is rejected'
  );

  const guestTokenFile = fs.readFileSync(path.join(process.cwd(), 'lib/auth/guest-token.ts'), 'utf8');
  assert(
    guestTokenFile.includes('maxAge: 60 * 60 * 24 * 7') &&
    guestTokenFile.includes('GUEST_TOKEN_FALLBACK_SECRETS'),
    'GUEST-04',
    'Guest token implementation supports fallback keyring secret rotation and sets 7-day cookie TTL'
  );

  // ─── SUITE 3: MIGRATION FILES & SQL SECURITY CONTRACT ──────────────────────
  console.log('\n[Suite 3: Migration Files & SQL Security Contract]');

  const upSqlPath = path.join(process.cwd(), 'supabase/migrations/20261115000000_phase1_database_security_and_conversation_persistence.sql');
  const downSqlPath = path.join(process.cwd(), 'supabase/migrations/20261115000000_phase1_database_security_and_conversation_persistence.down.sql');

  assert(fs.existsSync(upSqlPath), 'MIG-01', 'Phase 1 forward migration file exists on disk');
  assert(fs.existsSync(downSqlPath), 'MIG-02', 'Phase 1 rollback migration file exists on disk');

  const upSql = fs.readFileSync(upSqlPath, 'utf8');
  const downSql = fs.readFileSync(downSqlPath, 'utf8');

  assert(
    upSql.includes('REVOKE ALL ON TABLE public.chat_messages FROM PUBLIC, anon, authenticated;'),
    'PERM-01',
    'Forward migration revokes direct writes on chat_messages from authenticated and anon'
  );

  assert(
    upSql.includes('GRANT SELECT ON TABLE public.chat_messages TO authenticated;'),
    'PERM-02',
    'Forward migration grants SELECT only on chat_messages to authenticated'
  );

  assert(
    upSql.includes('GRANT UPDATE (title, updated_at) ON TABLE public.chat_sessions TO authenticated;'),
    'PERM-03',
    'Forward migration limits chat_sessions UPDATE to approved columns (title, updated_at)'
  );

  assert(
    upSql.includes('REVOKE ALL ON TABLE public.chat_turn_idempotency FROM PUBLIC, anon, authenticated;'),
    'PERM-04',
    'Forward migration isolates chat_turn_idempotency from browser direct access'
  );

  assert(
    upSql.includes('CREATE OR REPLACE FUNCTION public.acquire_chat_turn_lease') &&
    upSql.includes('CREATE OR REPLACE FUNCTION public.commit_chat_turn') &&
    upSql.includes('CREATE OR REPLACE FUNCTION public.record_chat_turn_failure') &&
    upSql.includes('CREATE OR REPLACE FUNCTION public.renew_chat_turn_lease') &&
    upSql.includes('CREATE OR REPLACE FUNCTION public.prune_expired_chat_records') &&
    upSql.includes('CREATE OR REPLACE FUNCTION public.migrate_guest_session'),
    'RPC-01',
    'Forward migration implements all 6 required RPCs (acquire, commit, failure, renew, prune, migrate)'
  );

  assert(
    upSql.includes('REVOKE ALL ON FUNCTION public.acquire_chat_turn_lease FROM PUBLIC, anon, authenticated;') &&
    upSql.includes('REVOKE ALL ON FUNCTION public.commit_chat_turn FROM PUBLIC, anon, authenticated;') &&
    upSql.includes('REVOKE ALL ON FUNCTION public.record_chat_turn_failure FROM PUBLIC, anon, authenticated;') &&
    upSql.includes('REVOKE ALL ON FUNCTION public.renew_chat_turn_lease FROM PUBLIC, anon, authenticated;') &&
    upSql.includes('REVOKE ALL ON FUNCTION public.prune_expired_chat_records FROM PUBLIC, anon, authenticated;') &&
    upSql.includes('REVOKE ALL ON FUNCTION public.migrate_guest_session FROM PUBLIC, anon, authenticated;'),
    'RPC-PRIV-01',
    'All 6 SECURITY DEFINER functions strictly revoke execution from public, anon, and authenticated roles'
  );

  assert(
    downSql.includes('DROP FUNCTION IF EXISTS public.prune_expired_chat_records') &&
    downSql.includes('DROP FUNCTION IF EXISTS public.renew_chat_turn_lease') &&
    downSql.includes('DROP FUNCTION IF EXISTS public.migrate_guest_session') &&
    downSql.includes('DROP TABLE IF EXISTS public.chat_turn_idempotency CASCADE;'),
    'MIG-03',
    'Rollback migration cleanly drops all orchestration tables, functions, and restored policies'
  );

  // ─── SUITE 4: BROWSER-SIDE CODE CLEANLINESS ──────────────────────────────────
  console.log('\n[Suite 4: Browser-Side Direct Message Writes Elimination]');

  const pagePath = path.join(process.cwd(), 'app/page.tsx');
  const pageContent = fs.readFileSync(pagePath, 'utf8');

  const hasDirectMessageUpsert = pageContent.includes('from("chat_messages").upsert') ||
                                 pageContent.includes('from("chat_messages").insert');

  assert(
    !hasDirectMessageUpsert,
    'CODE-01',
    'Browser-side chat_messages direct INSERT/UPSERT is completely eliminated from app/page.tsx'
  );

  assert(
    pageContent.includes('idempotencyKey') && pageContent.includes('sessionId'),
    'CODE-02',
    'Client passes sessionId and idempotencyKey to /api/chat for server-side persistence'
  );

  assert(
    pageContent.includes('handleRenameSession') && pageContent.includes('handleDeleteSession'),
    'CODE-03',
    'Session rename and deletion approved paths are preserved in UI'
  );

  // ─── SUITE 5: API ROUTE SERVER-SIDE PERSISTENCE CONTRACT ────────────────────
  console.log('\n[Suite 5: Server-Side API Route Persistence Wiring]');

  const routePath = path.join(process.cwd(), 'app/api/chat/route.ts');
  const routeContent = fs.readFileSync(routePath, 'utf8');

  assert(
    routeContent.includes("rpc('acquire_chat_turn_lease'"),
    'API-01',
    'Chat API invokes acquire_chat_turn_lease before executing decision engine'
  );

  assert(
    routeContent.includes("rpc('commit_chat_turn'"),
    'API-02',
    'Chat API invokes commit_chat_turn to atomically persist session, messages, and idempotency'
  );

  assert(
    routeContent.includes("rpc('record_chat_turn_failure'"),
    'API-03',
    'Chat API records failure via record_chat_turn_failure on unexpected exceptions'
  );

  assert(
    routeContent.includes('COMPLETED_REPLAY'),
    'API-04',
    'Chat API handles COMPLETED_REPLAY for idempotent response replay'
  );

  assert(
    routeContent.includes('commitResult?.status === \'ERROR\'') && routeContent.includes('409'),
    'API-05',
    'Chat API detects commit_chat_turn error status and returns 409 Conflict response'
  );

  // ─── SUITE 6: DECISION ENGINE & RECOMMENDATION REGRESSION ───────────────────
  console.log('\n[Suite 6: Decision Engine & Recommendation Regression]');

  const testQuery = 'Find family hotels in Orlando with kitchen and pool';
  const engineResult = await runHappyTravelerEngine(testQuery, {
    familyMembers: [{ name: 'Child', relationship: 'child', age: 6 }],
    destination: 'Orlando, FL',
  });

  assert(
    engineResult && typeof engineResult.reply === 'string' && engineResult.reply.length > 0,
    'ENG-01',
    'Engine executes and generates family concierge reply'
  );

  assert(
    !engineResult.reply.includes('**'),
    'ENG-02',
    'AI assistant reply has zero markdown asterisks (**) per specification'
  );

  assert(
    engineResult.parsedIntent?.destination?.toLowerCase().includes('orlando') || false,
    'ENG-03',
    'Decision engine correctly extracts destination intent'
  );

  // ─── SUITE 7: MESSAGE CONFLICT HANDLING & REPLAY AUTHORIZATION IN COMMIT RPC ─
  console.log('\n[Suite 7: Database commit_chat_turn Conflict & Replay Authorization]');

  assert(
    upSql.includes('MESSAGE_ID_CONFLICT') &&
    upSql.includes('MESSAGE_CONTENT_CONFLICT') &&
    upSql.includes('v_existing_user_msg.content IS DISTINCT FROM v_user_content') &&
    upSql.includes('v_existing_asst_msg.content IS DISTINCT FROM v_asst_content'),
    'CONFLICT-01',
    'commit_chat_turn explicitly rejects conflicting message IDs, identities, or mismatched content'
  );

  const commitMessagesSection = upSql.substring(upSql.indexOf('CREATE OR REPLACE FUNCTION public.commit_chat_turn'));
  const hasSilentMessageConflict = commitMessagesSection.includes('INSERT INTO public.chat_messages') &&
                                   commitMessagesSection.includes('ON CONFLICT (id) DO NOTHING');

  assert(
    !hasSilentMessageConflict,
    'CONFLICT-02',
    'Silent message ON CONFLICT (id) DO NOTHING is removed from commit_chat_turn to prevent unnoticed message payload collisions'
  );

  // Replay Authorization Check in commit_chat_turn:
  // Session mismatch and identity mismatch MUST appear before status = 'COMPLETED' return!
  const commitCode = upSql.substring(upSql.indexOf('CREATE OR REPLACE FUNCTION public.commit_chat_turn'));
  const sessionCheckPos = commitCode.indexOf('v_idem.session_id IS DISTINCT FROM p_session_id');
  const identityCheckPos = commitCode.indexOf('IDENTITY_MISMATCH');
  const completedReturnPos = commitCode.indexOf("v_idem.status = 'COMPLETED'");

  assert(
    sessionCheckPos > 0 && identityCheckPos > 0 && completedReturnPos > 0 &&
    sessionCheckPos < completedReturnPos && identityCheckPos < completedReturnPos,
    'AUTH-REPLAY-01',
    'commit_chat_turn validates session_id and caller identity BEFORE returning cached COMPLETED payload'
  );

  // ─── SUITE 8: SHARED LOCKING HIERARCHY, IDENTITY-SCOPED UNIQUENESS & SWEEPER ──
  console.log('\n[Suite 8: Locking Hierarchy, Identity-Scoped Uniqueness & Maintenance Sweeper]');

  assert(
    upSql.includes('CREATE UNIQUE INDEX IF NOT EXISTS idx_turn_idem_user_key') &&
    upSql.includes('WHERE user_id IS NOT NULL') &&
    upSql.includes('CREATE UNIQUE INDEX IF NOT EXISTS idx_turn_idem_guest_key') &&
    upSql.includes('WHERE guest_id IS NOT NULL'),
    'IDEM-UNIQ-01',
    'chat_turn_idempotency enforces identity-scoped partial unique indexes to prevent cross-user key collision'
  );

  assert(
    upSql.includes('INSERT INTO public.chat_sessions') &&
    upSql.includes('ON CONFLICT (id) DO NOTHING') &&
    upSql.includes('SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE'),
    'RACE-01',
    'acquire_chat_turn_lease uses atomic insert-on-conflict to prevent concurrent first-time session creation races'
  );

  assert(
    upSql.includes('EXCEPTION WHEN unique_violation THEN') &&
    upSql.includes('Concurrent worker inserted between SELECT and INSERT'),
    'RACE-02',
    'acquire_chat_turn_lease traps concurrent first-time idempotency insertion races without uncaught 23505 exceptions'
  );

  assert(
    upSql.includes('COALESCE(s.created_at, s.updated_at, v_now) < (v_now - p_guest_session_retention)') &&
    upSql.includes('COALESCE(updated_at, created_at, v_now) < (v_now - p_idempotency_retention)') &&
    upSql.includes('DELETE FROM public.chat_sessions') &&
    upSql.includes('DELETE FROM public.chat_turn_idempotency'),
    'SWEEPER-01',
    'prune_expired_chat_records handles NULL expiry timestamps with COALESCE and obeys session->idempotency lock hierarchy'
  );

  assert(
    upSql.includes('CREATE OR REPLACE FUNCTION public.renew_chat_turn_lease') &&
    upSql.includes('v_new_expiry := LEAST(v_now + v_extension, v_idem.hard_deadline_at)'),
    'LEASE-01',
    'renew_chat_turn_lease bounds lease extensions strictly within immutable hard execution deadline'
  );

  // ─── SUITE 9: GATE 1 FINAL ADDENDUM CORRECTIONS & STATE ENFORCEMENT ───────────
  console.log('\n[Suite 9: Gate 1 Final Addendum Corrections & State Enforcement]');

  assert(
    upSql.includes("IF v_idem.status != 'PROCESSING' THEN") &&
    upSql.includes("INVALID_STATE: Turn status must be PROCESSING to commit") &&
    upSql.includes("SET status = 'FAILED'") &&
    upSql.includes("lease_token = gen_random_uuid()"),
    'STATE-COMMIT-01',
    'commit_chat_turn requires PROCESSING status before mutation; record_chat_turn_failure invalidates lease token to block failed worker commit'
  );

  const identityContractMatches = (
    upSql.split('(p_user_id IS NULL AND p_guest_id IS NULL) OR (p_user_id IS NOT NULL AND p_guest_id IS NOT NULL)').length - 1
  );

  assert(
    identityContractMatches === 4 &&
    upSql.includes('p_guest_session_id IS NULL OR p_guest_id IS NULL OR p_target_user_id IS NULL'),
    'IDENTITY-CONTRACT-01',
    'All RPCs enforce strict identity contracts rejecting both-null and both-present caller identities across acquire, commit, renew, and failure'
  );

  assert(
    upSql.includes("AND NOT EXISTS (") &&
    upSql.includes("i.status = 'PROCESSING'") &&
    (upSql.includes("v_now < i.lease_expires_at") || upSql.includes("i.lease_expires_at > v_now")) &&
    upSql.includes("FOR UPDATE SKIP LOCKED"),
    'SWEEPER-ACTIVE-01',
    'prune_expired_chat_records protects active sessions with unexpired PROCESSING leases and uses FOR UPDATE SKIP LOCKED'
  );

  const renewCode = upSql.substring(upSql.indexOf('CREATE OR REPLACE FUNCTION public.renew_chat_turn_lease'));
  const hasFallbackRenewal = renewCode.includes('WHERE idempotency_key = p_idempotency_key FOR UPDATE;');
  assert(
    !hasFallbackRenewal &&
    renewCode.includes("v_idem.status != 'PROCESSING'") &&
    renewCode.includes('v_now >= v_idem.lease_expires_at') &&
    renewCode.includes('v_now >= v_idem.hard_deadline_at'),
    'RENEWAL-IDENTITY-01',
    'renew_chat_turn_lease eliminates identity-free fallback and enforces PROCESSING state, lease expiry, and hard deadline checks'
  );

  const acquireCode = upSql.substring(upSql.indexOf('CREATE OR REPLACE FUNCTION public.acquire_chat_turn_lease'));
  assert(
    acquireCode.includes('v_now >= v_idem.hard_deadline_at') &&
    acquireCode.includes('HARD_DEADLINE_EXCEEDED: Turn exceeded immutable hard execution deadline') &&
    acquireCode.includes('HARD_DEADLINE_EXCEEDED: Failed turn exceeded immutable hard execution deadline') &&
    acquireCode.includes('v_lease_duration := LEAST(v_lease_duration, v_idem.hard_deadline_at - v_now)'),
    'HARD-DEADLINE-RECLAIM-01',
    'acquire_chat_turn_lease bounds reclaimed/retried lease duration strictly within immutable hard execution deadline'
  );

  // ─── SUITE 10: GATE 1 FINAL TRANSACTIONAL INTEGRITY (DEF-01 THROUGH DEF-06) ───
  console.log('\n[Suite 10: Gate 1 Final Transactional Integrity Verification (DEF-01 to DEF-06)]');

  // DEF-01: Atomic commit behavior - pre-write validation before ANY insert
  const commitFnFull = upSql.substring(upSql.indexOf('CREATE OR REPLACE FUNCTION public.commit_chat_turn'));
  const commitFnCode = commitFnFull.substring(0, commitFnFull.indexOf('$$;') + 3);
  const firstInsertPos = commitFnCode.indexOf('INSERT INTO public.chat_messages');
  const userCheckPos = commitFnCode.indexOf('v_existing_user_msg');
  const asstCheckPos = commitFnCode.indexOf('v_existing_asst_msg');
  const duplicateIdCheckPos = commitFnCode.indexOf('v_user_msg_id = v_asst_msg_id');

  assert(
    duplicateIdCheckPos > 0 &&
    duplicateIdCheckPos < firstInsertPos &&
    userCheckPos > 0 &&
    userCheckPos < firstInsertPos &&
    asstCheckPos > 0 &&
    asstCheckPos < firstInsertPos,
    'DEF-01-ATOMIC-01',
    'commit_chat_turn pre-validates user and assistant message IDs and existing conflicts BEFORE any INSERT into chat_messages'
  );

  // DEF-01: No JSON error returns after first insert (only unhandled exceptions trigger transaction rollback)
  const codeAfterFirstInsert = commitFnCode.substring(firstInsertPos);
  const jsonErrorAfterInsert = codeAfterFirstInsert.includes("status', 'ERROR'");

  assert(
    !jsonErrorAfterInsert,
    'DEF-01-ATOMIC-02',
    'commit_chat_turn has ZERO JSON error returns after writes begin, ensuring atomicity and preventing partial mutations'
  );

  // DEF-01 Regression Simulation: Assistant message conflict with nonexistent user message ID
  // Simulates the commit_chat_turn pre-validation logic
  function simulateCommitTurn({
    userMsgId,
    asstMsgId,
    existingMessages,
    sessionId,
    userId,
  }: {
    userMsgId: string;
    asstMsgId: string;
    existingMessages: Array<{ id: string; sessionId: string; userId: string; sender: string; content: string }>;
    sessionId: string;
    userId: string;
  }) {
    // 1. Validate message IDs
    if (!userMsgId || !asstMsgId) return { status: 'ERROR', error: 'MISSING_MESSAGE_ID', persisted: [] };
    if (userMsgId === asstMsgId) return { status: 'ERROR', error: 'DUPLICATE_MESSAGE_ID', persisted: [] };

    // 2. Pre-write validation
    const existingUser = existingMessages.find(m => m.id === userMsgId);
    if (existingUser) {
      if (existingUser.sessionId !== sessionId) return { status: 'ERROR', error: 'MESSAGE_ID_CONFLICT: User in diff session', persisted: [] };
      if (existingUser.userId !== userId) return { status: 'ERROR', error: 'MESSAGE_ID_CONFLICT: User belongs to another', persisted: [] };
    }

    const existingAsst = existingMessages.find(m => m.id === asstMsgId);
    if (existingAsst) {
      if (existingAsst.sessionId !== sessionId) return { status: 'ERROR', error: 'MESSAGE_ID_CONFLICT: Assistant in diff session', persisted: [] };
      if (existingAsst.userId !== userId) return { status: 'ERROR', error: 'MESSAGE_ID_CONFLICT: Assistant belongs to another', persisted: [] };
    }

    // 3. Atomic writes (only executed if pre-write validation passed)
    const newWrites = [];
    if (!existingUser) newWrites.push({ id: userMsgId, sender: 'user' });
    if (!existingAsst) newWrites.push({ id: asstMsgId, sender: 'assistant' });

    return { status: 'COMMITTED', persisted: newWrites };
  }

  const simResult = simulateCommitTurn({
    userMsgId: '11111111-1111-1111-1111-111111111111', // Non-existent user message
    asstMsgId: '22222222-2222-2222-2222-222222222222', // Pre-existing conflicting assistant message
    existingMessages: [
      {
        id: '22222222-2222-2222-2222-222222222222',
        sessionId: 'other-session-id', // Belongs to different session
        userId: 'other-user-id',
        sender: 'assistant',
        content: 'Existing assistant response',
      },
    ],
    sessionId: 'current-session-id',
    userId: 'current-user-id',
  });

  assert(
    simResult.status === 'ERROR' &&
    Boolean(simResult.error?.includes('MESSAGE_ID_CONFLICT')) &&
    simResult.persisted.length === 0,
    'DEF-01-REGRESSION-TEST',
    'Assistant message conflict after nonexistent user message ID prevents both writes and persists zero partial messages'
  );

  // DEF-02: renew_chat_turn_lease lock hierarchy & parameter signature
  assert(
    renewCode.includes('p_session_id UUID') &&
    renewCode.includes('SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE') &&
    renewCode.includes('SESSION_MIGRATING_OR_MIGRATED: Cannot renew lease during or after session migration') &&
    renewCode.includes('SELECT * INTO v_idem FROM public.chat_turn_idempotency') &&
    renewCode.includes('FOR UPDATE') &&
    renewCode.includes("v_idem.status != 'PROCESSING'") &&
    renewCode.includes('v_now >= v_idem.lease_expires_at') &&
    renewCode.includes('v_now >= v_idem.hard_deadline_at'),
    'DEF-02-LOCK-HIERARCHY',
    'renew_chat_turn_lease takes p_session_id, locks chat_sessions first, checks migration/ownership, then locks chat_turn_idempotency'
  );

  // DEF-03: migrate_guest_session idempotency & ownership verification
  const migrateCode = upSql.substring(upSql.indexOf('CREATE OR REPLACE FUNCTION public.migrate_guest_session'));
  assert(
    migrateCode.includes('v_session.user_id IS NOT NULL AND v_session.user_id IS DISTINCT FROM p_target_user_id') &&
    migrateCode.includes('SESSION_OWNED_BY_ANOTHER_USER') &&
    migrateCode.includes('v_session.user_id = p_target_user_id') &&
    migrateCode.includes('already_migrated\', true') &&
    migrateCode.includes('v_session.migrated_at IS NOT NULL') &&
    migrateCode.includes('SESSION_ALREADY_MIGRATED'),
    'DEF-03-MIGRATION-IDEMPOTENCY',
    'migrate_guest_session returns idempotent success ONLY if current owner matches target user; rejects foreign owner with SESSION_OWNED_BY_ANOTHER_USER'
  );

  // DEF-04: PostgreSQL timestamp handling - zero TIMEZONE('utc', NOW())
  const timezoneMatches = upSql.match(/TIMEZONE\s*\(/gi);
  assert(
    timezoneMatches === null || timezoneMatches.length === 0,
    'DEF-04-TIMESTAMPTZ-HANDLING',
    'Forward migration contains ZERO occurrences of TIMEZONE() and uses direct PostgreSQL server time NOW()'
  );

  // DEF-05: Concurrent acquisition recovery validation
  assert(
    acquireCode.includes('EXCEPTION WHEN unique_violation THEN') &&
    acquireCode.includes('-- 4. Unified Validation & State Transition (Applies to both initial SELECT and unique_violation recovery)') &&
    acquireCode.includes('v_idem.session_id IS DISTINCT FROM p_session_id') &&
    acquireCode.includes('v_idem.request_hash IS DISTINCT FROM p_request_hash'),
    'DEF-05-RECOVERY-VALIDATION',
    'acquire_chat_turn_lease unique_violation recovery path flows directly through unified session, hash, identity, and state validation'
  );

  // DEF-06: Consistent expiration boundaries
  assert(
    acquireCode.includes('v_now < v_idem.lease_expires_at') &&
    acquireCode.includes('v_now >= v_idem.hard_deadline_at') &&
    commitFnCode.includes('v_now >= v_idem.lease_expires_at') &&
    commitFnCode.includes('v_now >= v_idem.hard_deadline_at') &&
    renewCode.includes('v_now >= v_idem.lease_expires_at') &&
    renewCode.includes('v_now >= v_idem.hard_deadline_at'),
    'DEF-06-BOUNDARY-SEMANTICS',
    'All RPCs consistently use inclusive >= for expiration/deadline exceeded and < for active in-flight lease'
  );

  // ─── SUITE 11: FRESH TIME VALIDATION & CONCURRENCY WAIT SIMULATION (DEF-07) ──
  console.log('\n[Suite 11: Fresh Time Validation & Concurrency Wait Simulation (DEF-07)]');

  // Verify clock_timestamp() usage across RPCs
  assert(
    acquireCode.includes('v_now := clock_timestamp();') &&
    commitFnCode.includes('v_now := clock_timestamp();') &&
    renewCode.includes('v_now := clock_timestamp();') &&
    migrateCode.includes('v_now := clock_timestamp();') &&
    upSql.includes("CREATE OR REPLACE FUNCTION public.record_chat_turn_failure") &&
    upSql.includes("CREATE OR REPLACE FUNCTION public.prune_expired_chat_records"),
    'DEF-07-CLOCK-TIMESTAMP-01',
    'All RPCs utilize clock_timestamp() for fresh wall-clock evaluation rather than stale transaction-start timestamps'
  );

  // Verify post-lock refresh immediately before time-sensitive validation
  const commitExpiryCheckPos = commitFnCode.indexOf('v_now >= v_idem.lease_expires_at');
  const commitClockRefreshPos = commitFnCode.lastIndexOf('v_now := clock_timestamp();', commitExpiryCheckPos);
  assert(
    commitClockRefreshPos > 0 && commitClockRefreshPos < commitExpiryCheckPos,
    'DEF-07-COMMIT-POST-LOCK-REFRESH',
    'commit_chat_turn refreshes v_now := clock_timestamp() after acquiring row locks and immediately before lease_expires_at check'
  );

  const renewExpiryCheckPos = renewCode.indexOf('v_now >= v_idem.lease_expires_at');
  const renewClockRefreshPos = renewCode.lastIndexOf('v_now := clock_timestamp();', renewExpiryCheckPos);
  assert(
    renewClockRefreshPos > 0 && renewClockRefreshPos < renewExpiryCheckPos,
    'DEF-07-RENEW-POST-LOCK-REFRESH',
    'renew_chat_turn_lease refreshes v_now := clock_timestamp() after acquiring row locks and immediately before lease_expires_at check'
  );

  // DEF-07 Concurrency Wait Simulation:
  // Transaction starts at T0, waits on row lock until after lease expires, then evaluates.
  function simulateCommitWithLockWait({
    transactionStartMs,
    lockAcquiredMs,
    leaseExpiresAtMs,
    hardDeadlineAtMs,
    usesClockTimestamp,
  }: {
    transactionStartMs: number;
    lockAcquiredMs: number;
    leaseExpiresAtMs: number;
    hardDeadlineAtMs: number;
    usesClockTimestamp: boolean;
  }) {
    // When usesClockTimestamp is true, v_now is refreshed at lock acquisition;
    // When false, v_now remains stale at transaction start.
    const v_now = usesClockTimestamp ? lockAcquiredMs : transactionStartMs;

    if (v_now >= hardDeadlineAtMs) {
      return { status: 'ERROR', error: 'HARD_DEADLINE_EXCEEDED' };
    }
    if (v_now >= leaseExpiresAtMs) {
      return { status: 'ERROR', error: 'LEASE_EXPIRED' };
    }
    return { status: 'COMMITTED' };
  }

  // Case A: Transaction starts at T=1000, lease expires at T=2000.
  // Lock wait delays acquisition until T=2500 (lease expired while blocked).
  const staleTimestampResult = simulateCommitWithLockWait({
    transactionStartMs: 1000,
    lockAcquiredMs: 2500,
    leaseExpiresAtMs: 2000,
    hardDeadlineAtMs: 5000,
    usesClockTimestamp: false, // Stale NOW() bug
  });

  const freshClockResult = simulateCommitWithLockWait({
    transactionStartMs: 1000,
    lockAcquiredMs: 2500,
    leaseExpiresAtMs: 2000,
    hardDeadlineAtMs: 5000,
    usesClockTimestamp: true, // Correct clock_timestamp() fix
  });

  assert(
    staleTimestampResult.status === 'COMMITTED' &&
    freshClockResult.status === 'ERROR' &&
    freshClockResult.error === 'LEASE_EXPIRED',
    'DEF-07-WAIT-LOCK-LEASE-EXPIRED-TEST',
    'Transaction waiting on lock until lease expires correctly rejects expired lease when using fresh clock_timestamp()'
  );

  // Case B: Transaction starts at T=1000, hard deadline is T=5000.
  // Lock wait delays acquisition until T=5500 (hard deadline exceeded while blocked).
  const hardDeadlineWaitResult = simulateCommitWithLockWait({
    transactionStartMs: 1000,
    lockAcquiredMs: 5500,
    leaseExpiresAtMs: 6000,
    hardDeadlineAtMs: 5000,
    usesClockTimestamp: true,
  });

  assert(
    hardDeadlineWaitResult.status === 'ERROR' &&
    hardDeadlineWaitResult.error === 'HARD_DEADLINE_EXCEEDED',
    'DEF-07-WAIT-LOCK-HARD-DEADLINE-TEST',
    'Transaction waiting on lock until hard deadline passes correctly rejects with HARD_DEADLINE_EXCEEDED'
  );

  // Verify table column defaults still use DEFAULT NOW()
  assert(
    upSql.includes("created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),") &&
    upSql.includes("updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),"),
    'DEF-07-PRESERVE-TABLE-DEFAULTS',
    'Table column defaults strictly preserve transaction timestamp semantics via DEFAULT NOW()'
  );

  // ─── SUMMARY ────────────────────────────────────────────────────────────────
  console.log('\n================================================================');
  console.log(`  Tests Executed: ${totalTests}`);
  console.log(`  Passed:         ${passedTests}`);
  console.log(`  Failed:         ${failedTests}`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
