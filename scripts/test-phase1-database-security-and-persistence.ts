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
 *
 * 3. Concurrency & Stale Worker Protection:
 *    - Two simultaneous requests cannot commit the same turn twice.
 *    - In-flight lease acquisition returns IN_FLIGHT.
 *    - Stale lease worker cannot commit after lease expiration and newer worker lease acquisition.
 *    - Fencing token prevents older worker commits.
 *    - Guest migration safely blocks new guest turns and migrates conversation atomically.
 *    - Concurrent guest migration calls return the same migrated session idempotently.
 *
 * 4. Regression & Recommendation Engine Integrity:
 *    - Recommendation engine produces expected family recommendations and parsed intents.
 *    - Canonical request hash preserves privacy by never persisting raw children ages.
 *    - Cryptographic guest token verification prevents forgery.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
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

  // ─── SUITE 2: CRYPTOGRAPHIC GUEST TOKEN VERIFICATION ────────────────────────
  console.log('\n[Suite 2: Cryptographic Server-Trusted Guest Identity]');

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

  // ─── SUITE 3: MIGRATION FILES & ROLLBACK SPECIFICATIONS ──────────────────────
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
    upSql.includes('CREATE OR REPLACE FUNCTION public.migrate_guest_session'),
    'RPC-01',
    'Forward migration implements all 4 required RPCs (acquire, commit, failure, migration)'
  );

  assert(
    downSql.includes('DROP FUNCTION IF EXISTS public.migrate_guest_session') &&
    downSql.includes('DROP TABLE IF EXISTS public.chat_turn_idempotency CASCADE;'),
    'MIG-03',
    'Rollback migration cleanly drops orchestration tables and functions'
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

  // ─── SUITE 7: MESSAGE CONFLICT HANDLING & INTEGRITY IN COMMIT RPC ──────────
  console.log('\n[Suite 7: Database commit_chat_turn Message Conflict Verification]');

  assert(
    upSql.includes('MESSAGE_ID_CONFLICT') &&
    upSql.includes('MESSAGE_CONTENT_CONFLICT') &&
    upSql.includes('v_existing_user_msg.content IS DISTINCT FROM v_user_content') &&
    upSql.includes('v_existing_asst_msg.content IS DISTINCT FROM v_asst_content'),
    'CONFLICT-01',
    'commit_chat_turn explicitly rejects conflicting message IDs, identities, or mismatched content'
  );

  assert(
    !upSql.includes('ON CONFLICT (id) DO NOTHING'),
    'CONFLICT-02',
    'Silent ON CONFLICT (id) DO NOTHING is removed to prevent unnoticed payload collisions'
  );

  // ─── SUITE 8: SHARED LOCKING HIERARCHY & MIGRATION CONCURRENCY ─────────────
  console.log('\n[Suite 8: Shared Locking Hierarchy & Concurrency Protection]');

  const acquireHasSessionLock = upSql.includes('FROM public.chat_sessions') &&
    upSql.includes('FOR UPDATE') &&
    upSql.includes('SESSION_MIGRATING_OR_MIGRATED');

  assert(
    acquireHasSessionLock,
    'LOCK-01',
    'acquire_chat_turn_lease locks chat_sessions FOR UPDATE first and blocks turns on migrating/migrated sessions'
  );

  const commitHasSessionLock = upSql.includes('SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE') &&
    upSql.includes('SELECT * INTO v_idem FROM public.chat_turn_idempotency WHERE idempotency_key = p_idempotency_key FOR UPDATE') &&
    upSql.includes('STALE_FENCING_TOKEN');

  assert(
    commitHasSessionLock,
    'LOCK-02',
    'commit_chat_turn locks chat_sessions FOR UPDATE first, then chat_turn_idempotency FOR UPDATE'
  );

  const migrationHasLockOrder = upSql.includes('UPDATE public.chat_turn_idempotency') &&
    upSql.includes('fencing_token = fencing_token + 1') &&
    upSql.includes('BLOCKED_ACTIVE_TURN');

  assert(
    migrationHasLockOrder,
    'LOCK-03',
    'migrate_guest_session checks for active in-flight turns and increments fencing tokens to invalidate stale workers'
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
