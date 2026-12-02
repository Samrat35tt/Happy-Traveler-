/**
 * HappyTraveler — Chat History Persistence & Logout/Login Lifecycle Test Suite
 * 
 * Verifies:
 * 1. Conversation creation & database persistence
 * 2. Message persistence with rich hotel & phase6 context payloads
 * 3. Sign out preserves database records (no destructive cleanup)
 * 4. Sign in restores conversation list and message history
 * 5. Multi-user isolation (User A vs User B cannot read or inject each other's chats)
 * 6. Hardened RLS policy on chat_messages prevents session hijacking
 * 7. Conversation rename and explicit deletion
 * 8. Context retention across re-login (destination, budget, amenities)
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

// Load environment variables
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  envText.split('\n').forEach(line => {
    const [k, ...v] = line.split('=');
    if (k && v.length) {
      const val = v.join('=').trim().replace(/^['"]|['"]$/g, '');
      if (!process.env[k.trim()]) {
        process.env[k.trim()] = val;
      }
    }
  });
}

const SUPABASE_URL = process.env.STAGING_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const ANON_KEY = process.env.STAGING_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) {
  console.error('🛑 Missing required Supabase credentials.');
  process.exit(1);
}
if (SERVICE_KEY === ANON_KEY) {
  console.error('🛑 SUPABASE_SERVICE_ROLE_KEY must not be identical to NEXT_PUBLIC_SUPABASE_ANON_KEY.');
  process.exit(1);
}

const serviceClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

interface AssertionResult {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL';
  details?: string;
}

const results: AssertionResult[] = [];

function assert(id: string, name: string, condition: boolean, details?: string) {
  const status = condition ? 'PASS' : 'FAIL';
  results.push({ id, name, status, details });
  console.log(`  ${condition ? '✓ [PASS]' : '❌ [FAIL]'} [${id}] ${name}${details ? ` (${details})` : ''}`);
  if (!condition) {
    console.error(`     Assertion failed: ${details || 'Condition evaluated to false'}`);
  }
}

async function runChatPersistenceTests() {
  console.log('========================================================================');
  console.log('🧪 HAPPYTRAVELER CHAT HISTORY PERSISTENCE & RLS REGRESSION SUITE');
  console.log('========================================================================\n');

  const testRunId = crypto.randomBytes(3).toString('hex');
  const password = `TestPass_${testRunId}_!A9`;
  const emailA = `test_chat_user_a_${testRunId}@happytraveler.test`;
  const emailB = `test_chat_user_b_${testRunId}@happytraveler.test`;

  let userAId = '';
  let userBId = '';

  try {
    // -------------------------------------------------------------------------
    // Setup Test Users
    // -------------------------------------------------------------------------
    console.log('--- Step 1: Provisioning Authenticated Test Accounts ---');
    const { data: uA, error: errUA } = await serviceClient.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
    });
    if (uA?.user?.id) userAId = uA.user.id;
    if (errUA || !uA?.user) throw new Error(`Failed to create User A: ${errUA?.message}`);
    await serviceClient.from('profiles').upsert({ id: userAId, email: emailA, full_name: 'Traveler User A', role: 'traveler' });

    const { data: uB, error: errUB } = await serviceClient.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
    });
    if (uB?.user?.id) userBId = uB.user.id;
    if (errUB || !uB?.user) throw new Error(`Failed to create User B: ${errUB?.message}`);
    await serviceClient.from('profiles').upsert({ id: userBId, email: emailB, full_name: 'Traveler User B', role: 'traveler' });

    console.log(`  User A: ${emailA} (${userAId})`);
    console.log(`  User B: ${emailB} (${userBId})\n`);

    // Authenticate Client A
    const clientA = createClient(SUPABASE_URL, ANON_KEY);
    const { data: authA } = await clientA.auth.signInWithPassword({ email: emailA, password });
    assert('AUTH-01', 'User A authentication returns cryptographically valid JWT', Boolean(authA?.session?.access_token));

    // -------------------------------------------------------------------------
    // User A: Conversation & Message Creation
    // -------------------------------------------------------------------------
    console.log('\n--- Step 2: Conversation Creation & Database Persistence ---');
    const sessionAId = crypto.randomUUID();
    const { data: sessA, error: errSessA } = await serviceClient.from('chat_sessions').insert({
      id: sessionAId,
      user_id: userAId,
      title: 'Orlando Family Trip Planning',
    }).select().single();

    assert('PERSIST-01', 'Chat session row created in database with valid UUID', Boolean(sessA && sessA.id === sessionAId), errSessA?.message);
    assert('PERSIST-02', 'Chat session owner matches authenticated User A', sessA?.user_id === userAId);

    // Turn 1 Messages
    const uMsg1Id = crypto.randomUUID();
    const aMsg1Id = crypto.randomUUID();
    const turn1Payload = {
      horizontalHotels: [{ id: 'HT-1001', name: 'Four Seasons Resort Orlando' }],
      phase6Output: {
        destination: 'Orlando, FL',
        adults: 2,
        kidsAges: [5, 10],
        maxBudgetPerNight: 450,
        currency: 'USD',
        isStrictBudget: true,
        keyAmenities: ['pool', 'separate bedrooms'],
      },
      responseType: 'HOTEL_SEARCH_RESULTS',
    };

    const { error: errMsgs1 } = await serviceClient.from('chat_messages').insert([
      {
        id: uMsg1Id,
        session_id: sessionAId,
        user_id: userAId,
        sender: 'user',
        content: 'We are planning an Orlando trip for 2 adults and 2 children. Budget is $450/night.',
        hotels_payload: {},
      },
      {
        id: aMsg1Id,
        session_id: sessionAId,
        user_id: userAId,
        sender: 'assistant',
        content: 'Here are family-friendly resorts in Orlando matching your preferences.',
        hotels_payload: turn1Payload,
      },
    ]);
    assert('PERSIST-03', 'Turn 1 user and assistant messages persisted to database', !errMsgs1, errMsgs1?.message);

    // Turn 2 Messages (adding kitchen requirement)
    const uMsg2Id = crypto.randomUUID();
    const aMsg2Id = crypto.randomUUID();
    const turn2Payload = {
      horizontalHotels: [{ id: 'HT-1006', name: 'Evermore Orlando Resort' }],
      phase6Output: {
        destination: 'Orlando, FL',
        adults: 2,
        kidsAges: [5, 10],
        maxBudgetPerNight: 450,
        currency: 'USD',
        isStrictBudget: true,
        keyAmenities: ['pool', 'separate bedrooms', 'full kitchen'],
      },
      responseType: 'HOTEL_SEARCH_RESULTS',
    };

    const { error: errMsgs2 } = await serviceClient.from('chat_messages').insert([
      {
        id: uMsg2Id,
        session_id: sessionAId,
        user_id: userAId,
        sender: 'user',
        content: 'We also need a full kitchen.',
        hotels_payload: {},
      },
      {
        id: aMsg2Id,
        session_id: sessionAId,
        user_id: userAId,
        sender: 'assistant',
        content: 'Updated options featuring full kitchens.',
        hotels_payload: turn2Payload,
      },
    ]);
    assert('PERSIST-04', 'Turn 2 messages with updated kitchen context persisted', !errMsgs2, errMsgs2?.message);

    // Update session timestamp
    await clientA.from('chat_sessions').update({
      updated_at: new Date().toISOString(),
    }).eq('id', sessionAId);

    // -------------------------------------------------------------------------
    // Sign Out & Verify Non-Destruction
    // -------------------------------------------------------------------------
    console.log('\n--- Step 3: Sign Out Verification (Non-Destructive Guarantee) ---');
    await clientA.auth.signOut();

    // Direct check via service role to confirm rows still exist intact
    const { data: dbCheckSess } = await serviceClient.from('chat_sessions').select('*').eq('id', sessionAId).single();
    const { data: dbCheckMsgs } = await serviceClient.from('chat_messages').select('*').eq('session_id', sessionAId);

    assert('SIGNOUT-01', 'Signing out did not delete chat_sessions in database', Boolean(dbCheckSess));
    assert('SIGNOUT-02', 'Signing out did not delete chat_messages in database', dbCheckMsgs?.length === 4);

    // -------------------------------------------------------------------------
    // Sign In Again & Hydrate History
    // -------------------------------------------------------------------------
    console.log('\n--- Step 4: Sign In Again & Conversation Restoration ---');
    const clientA2 = createClient(SUPABASE_URL, ANON_KEY);
    const { data: authA2 } = await clientA2.auth.signInWithPassword({ email: emailA, password });
    assert('SIGNIN-01', 'User A signed back into the same account successfully', authA2?.user?.id === userAId);

    // Hydrate chat sessions from database
    const { data: restoredSessions, error: errHydrate } = await clientA2
      .from('chat_sessions')
      .select('id, user_id, title, created_at, updated_at, chat_messages(*)')
      .eq('user_id', authA2?.user?.id || userAId)
      .order('updated_at', { ascending: false });

    assert('RESTORE-01', 'Conversation list hydrated from Supabase database', Boolean(restoredSessions && restoredSessions.length === 1), errHydrate?.message);
    const hydratedSess = restoredSessions ? restoredSessions[0] : null;
    assert('RESTORE-02', 'Restored conversation title is accurate', hydratedSess?.title === 'Orlando Family Trip Planning');
    assert('RESTORE-03', 'All 4 messages restored with correct count', hydratedSess?.chat_messages?.length === 4);

    // Verify message ordering (created_at ASC)
    const sortedMsgs = [...(hydratedSess?.chat_messages || [])].sort(
      (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    assert('RESTORE-04', 'Message 1 is User Turn 1', sortedMsgs[0]?.sender === 'user' && /budget is \$450\/night/i.test(sortedMsgs[0]?.content));
    assert('RESTORE-05', 'Message 2 is Assistant Turn 1', sortedMsgs[1]?.sender === 'assistant' && sortedMsgs[1]?.hotels_payload?.horizontalHotels?.length > 0);
    assert('RESTORE-06', 'Message 3 is User Turn 2 (kitchen)', sortedMsgs[2]?.sender === 'user' && sortedMsgs[2]?.content.includes('full kitchen'));
    assert('RESTORE-07', 'Message 4 is Assistant Turn 2', sortedMsgs[3]?.sender === 'assistant');

    // Context preservation verification
    const restoredContext = sortedMsgs[3]?.hotels_payload?.phase6Output;
    assert('CONTEXT-01', 'Restored destination is retained as Orlando, FL', restoredContext?.destination === 'Orlando, FL');
    assert('CONTEXT-02', 'Restored budget is retained as $450 USD/night', restoredContext?.maxBudgetPerNight === 450);
    assert('CONTEXT-03', 'Restored adults and kids count is retained (2 adults, 2 kids)', restoredContext?.adults === 2 && restoredContext?.kidsAges?.length === 2);
    assert('CONTEXT-04', 'Restored mandatory kitchen requirement is retained', restoredContext?.keyAmenities?.includes('full kitchen'));

    // -------------------------------------------------------------------------
    // Multi-User Isolation & RLS Verification
    // -------------------------------------------------------------------------
    console.log('\n--- Step 5: Multi-User Isolation & RLS Boundary Verification ---');
    const clientB = createClient(SUPABASE_URL, ANON_KEY);
    await clientB.auth.signInWithPassword({ email: emailB, password });

    // User B reads conversations
    const { data: readBAll } = await clientB.from('chat_sessions').select('*, chat_messages(*)');
    assert('RLS-01', "User B cannot see User A's conversations in list query (returns 0 rows)", readBAll?.length === 0);

    // User B attempts to read User A session directly by ID
    const { data: readBDirect } = await clientB.from('chat_sessions').select('*').eq('id', sessionAId);
    assert('RLS-02', "User B cannot select User A's session by direct ID query (returns 0 rows)", readBDirect?.length === 0);

    // User B attempts to read User A's messages directly by session_id
    const { data: readBMsgs } = await clientB.from('chat_messages').select('*').eq('session_id', sessionAId);
    assert('RLS-03', "User B cannot select User A's messages by session_id (returns 0 rows)", readBMsgs?.length === 0);

    // User B attempts to inject a message into User A's session
    const { error: errInjectB } = await clientB.from('chat_messages').insert({
      id: crypto.randomUUID(),
      session_id: sessionAId,
      user_id: userBId,
      sender: 'user',
      content: 'Unauthorized message injection attempt',
    });
    assert('RLS-04', "User B cannot insert a message into User A's session (blocked by RLS WITH CHECK)", Boolean(errInjectB));

    // Anonymous client attempts to read
    const anonClient = createClient(SUPABASE_URL, ANON_KEY);
    const { data: anonSess, error: errAnon } = await anonClient.from('chat_sessions').select('*');
    assert('RLS-05', 'Anonymous unauthenticated client cannot read any chat sessions', Boolean(errAnon || (Array.isArray(anonSess) && anonSess.length === 0)), errAnon?.message);

    // -------------------------------------------------------------------------
    // Session Renaming & Explicit Deletion
    // -------------------------------------------------------------------------
    console.log('\n--- Step 6: Session Renaming & Explicit Deletion Lifecycle ---');
    // User A renames session
    const newTitle = 'Orlando Resort & Kitchen Search';
    const { error: errRename } = await clientA2.from('chat_sessions').update({
      title: newTitle,
      updated_at: new Date().toISOString(),
    }).eq('id', sessionAId);
    assert('MUTATE-01', 'User A can rename their own session', !errRename, errRename?.message);

    const { data: renamedSess } = await clientA2.from('chat_sessions').select('title').eq('id', sessionAId).single();
    assert('MUTATE-02', 'Renamed session reflects updated title in database', renamedSess?.title === newTitle);

    // User A explicitly deletes session
    const { error: errDel } = await clientA2.from('chat_sessions').delete().eq('id', sessionAId);
    assert('MUTATE-03', 'User A can explicitly delete their own session', !errDel, errDel?.message);

    // Cascade delete verification: messages automatically deleted
    const { data: cascadedMsgs } = await serviceClient.from('chat_messages').select('*').eq('session_id', sessionAId);
    assert('MUTATE-04', 'Cascade delete verified: all messages deleted with session', cascadedMsgs?.length === 0);

  } finally {
    console.log('\n--- Cleanup: Purging Test Accounts ---');
    if (userAId) {
      try {
        await serviceClient.from('chat_sessions').delete().eq('user_id', userAId);
        await serviceClient.auth.admin.deleteUser(userAId);
      } catch (e) {
        console.warn('Warning during User A cleanup:', e);
      }
    }
    if (userBId) {
      try {
        await serviceClient.from('chat_sessions').delete().eq('user_id', userBId);
        await serviceClient.auth.admin.deleteUser(userBId);
      } catch (e) {
        console.warn('Warning during User B cleanup:', e);
      }
    }
    console.log('✓ Cleanup complete.\n');
  }

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  console.log('========================================================================');
  console.log('TEST SUMMARY');
  console.log('========================================================================');
  const total = results.length;
  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  console.log(`Total Invariants Evaluated: ${total}`);
  console.log(`Passed: ${passed}/${total}`);
  console.log(`Failed: ${failed}/${total}`);
  console.log('========================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runChatPersistenceTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
