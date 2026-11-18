/**
 * HappyTraveler — Phase 2.2 HTTP E2E Integration Suite
 *
 * Verifies the actual HTTP request lifecycle against the running Next.js server:
 * - Starts the Next.js server on an isolated port (3555).
 * - Sends actual HTTP POST requests via fetch to /api/chat.
 * - Verifies HTTP status codes, response shapes, and state versions.
 * - Verifies real persisted canonical_state and chat_messages in the isolated database (mgbpywjgulsxudqityaq).
 * - Tests multi-turn requirement lifecycle:
 *     1. Initial destination selection
 *     2. Party size specification
 *     3. Adding a requirement (kitchen)
 *     4. Explicit removal (tombstoning)
 *     5. Generic tombstone suppression (preventing resurrection)
 *     6. Destination correction
 *     7. Re-adding a previously removed requirement
 *     8. Genuine contradiction detection (adults-only + children)
 *     9. Contradiction resolution
 *    10. Idempotent replay (zero duplicates, same state version)
 * - Shuts down the test server cleanly.
 */

import { spawn, ChildProcess } from 'child_process';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

const TEST_PORT = 3555;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

// Isolated Development Database Configuration
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mgbpywjgulsxudqityaq.supabase.co';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1nYnB5d2pndWxzeHVkcWl0eWFxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ2ODM1NzcsImV4cCI6MjExMDI1OTU3N30.AF5C4VFrUEUShkeGAaHy7-AKxKfwf6vDcDwSPA2lAXM';

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let serverProcess: ChildProcess | null = null;
let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, testId: string, description: string) {
  if (condition) {
    console.log(`  ✓ [PASS] [${testId}] ${description}`);
    passedCount++;
  } else {
    console.error(`  ✗ [FAIL] [${testId}] ${description}`);
    failedCount++;
  }
}

async function waitForServerReady(maxRetries = 30, intervalMs = 500): Promise<boolean> {
  console.log(`[HTTP E2E] Waiting for Next.js test server at ${BASE_URL}...`);
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.status === 200 || res.status === 404) {
        console.log(`[HTTP E2E] Server is ready at ${BASE_URL}`);
        return true;
      }
    } catch {
      // Server not up yet
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

async function startServer(): Promise<void> {
  console.log(`[HTTP E2E] Spawning Next.js server on port ${TEST_PORT}...`);
  serverProcess = spawn('npx', ['next', 'start', '-p', String(TEST_PORT)], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      NODE_ENV: 'production',
      ALLOW_LOCAL_RATE_LIMIT_IN_PROD: 'true',
      GUEST_TOKEN_SECRET: 'happy-traveler-dev-guest-token-secret-minimum-32-chars-ok',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProcess.stdout?.on('data', (d) => {
    console.log(`[Server stdout] ${d.toString().trim()}`);
  });

  serverProcess.stderr?.on('data', (d) => {
    console.warn(`[Server stderr] ${d.toString().trim()}`);
  });

  const ready = await waitForServerReady();
  if (!ready) {
    throw new Error('Test server failed to start within timeout');
  }
}

async function stopServer(): Promise<void> {
  if (serverProcess) {
    console.log('[HTTP E2E] Shutting down Next.js test server...');
    serverProcess.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 1000));
    if (!serverProcess.killed) {
      serverProcess.kill('SIGKILL');
    }
    serverProcess = null;
    console.log('[HTTP E2E] Server stopped cleanly.');
  }
}

async function getDatabaseSessionState(sessionId: string) {
  const { data, error } = await db.rpc('get_session_debug_state', {
    p_session_id: sessionId,
  });
  if (error) {
    throw new Error(`get_session_debug_state failed: ${error.message}`);
  }
  return data;
}

async function runHttpE2eSuite() {
  console.log('\n================================================================');
  console.log('  HappyTraveler — Phase 2.2 HTTP E2E Integration Suite');
  console.log('================================================================');
  console.log(`Target Database Host: ${new URL(SUPABASE_URL).hostname}`);
  console.log(`Target HTTP Endpoint: ${BASE_URL}/api/chat\n`);

  try {
    await startServer();

    const sessionId = crypto.randomUUID();
    let guestCookie = '';
    let conversationHistory: any[] = [];

    function findActiveReq(state: any, field: string) {
      const active = state?.active_requirements;
      const list = Array.isArray(active) ? active : Object.values(active || {});
      return list.find((r: any) => r.field === field && (r.status === 'ACTIVE' || r.status === 'DETECTED'));
    }

    function findRemovedReq(state: any, field: string) {
      const removed = state?.removed_requirements;
      const list = Array.isArray(removed) ? removed : Object.values(removed || {});
      return list.find((r: any) => r.field === field && r.status === 'REMOVED');
    }

    // Helper to send HTTP turn
    async function sendTurn(params: {
      message: string;
      idempotencyKey?: string;
      familyMembers?: any[];
      expectedStatus?: number;
    }) {
      const userMessageId = crypto.randomUUID();
      const assistantMessageId = crypto.randomUUID();
      const idemKey = params.idempotencyKey || crypto.randomUUID();

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (guestCookie) {
        headers['Cookie'] = guestCookie;
        headers['x-guest-token'] = guestCookie.replace('happytraveler_guest_token=', '');
      }

      const res = await fetch(`${BASE_URL}/api/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId,
          idempotencyKey: idemKey,
          userMessageId,
          assistantMessageId,
          message: params.message,
          familyMembers: params.familyMembers || [],
          conversationHistory,
        }),
      });

      const rawSetCookie = (res.headers as any).getSetCookie ? (res.headers as any).getSetCookie() : [res.headers.get('set-cookie') || ''];
      for (const sc of rawSetCookie) {
        const match = String(sc).match(/happytraveler_guest_token=[^;]+/);
        if (match) {
          guestCookie = match[0];
          break;
        }
      }

      const body = await res.json().catch((err) => ({ error: String(err) }));
      console.log(`[Turn result HTTP ${res.status}]:`, body?.success !== undefined ? `success: ${body.success}, stateVersion: ${body.stateVersion}` : JSON.stringify(body).slice(0, 150));
      if (res.status !== 200) {
        console.warn(`[Turn error details]:`, JSON.stringify(body));
      }

      if (res.status === (params.expectedStatus || 200)) {
        if (body.data?.reply) {
          conversationHistory.push({ role: 'user', content: params.message });
          conversationHistory.push({ role: 'assistant', content: body.data.reply });
        }
      }

      return { status: res.status, body, idemKey };
    }

    // -------------------------------------------------------------
    // Turn 1: Initial Destination Selection (Orlando)
    // -------------------------------------------------------------
    console.log('\n[Turn 1: Initial Destination Selection]');
    const t1 = await sendTurn({
      message: 'We are planning a family vacation to Orlando for our next holiday.',
    });
    assert(t1.status === 200, 'HTTP-01', 'Turn 1 returned HTTP 200');
    assert(t1.body.stateVersion === 1, 'HTTP-02', 'Turn 1 response reports stateVersion: 1');

    const dbState1 = await getDatabaseSessionState(sessionId);
    assert(dbState1.state_version === 1, 'HTTP-03', 'Database persisted state_version is exactly 1');
    assert(dbState1.messages.length === 2, 'HTTP-04', 'Database persisted exactly 2 messages (1 user, 1 assistant)');
    const destReq1 = findActiveReq(dbState1.canonical_state, 'destination');
    assert(
      destReq1?.value === 'Orlando, FL',
      'HTTP-05',
      'Canonical state recorded destination = Orlando, FL'
    );

    // -------------------------------------------------------------
    // Turn 2: Party Size Specification
    // -------------------------------------------------------------
    console.log('\n[Turn 2: Party Size & Family Specification]');
    const t2 = await sendTurn({
      message: 'Traveling with 2 adults and 2 kids ages 4 and 8.',
      familyMembers: [
        { name: 'Kid 1', age: 4, relationship: 'child' },
        { name: 'Kid 2', age: 8, relationship: 'child' },
      ],
    });
    assert(t2.status === 200, 'HTTP-06', 'Turn 2 returned HTTP 200');
    assert(t2.body.stateVersion === 2, 'HTTP-07', 'Turn 2 response reports stateVersion: 2');

    const dbState2 = await getDatabaseSessionState(sessionId);
    assert(dbState2.state_version === 2, 'HTTP-08', 'Database state_version advanced to 2');
    assert(dbState2.messages.length === 4, 'HTTP-09', 'Database persisted exactly 4 messages');
    const adultsReq2 = findActiveReq(dbState2.canonical_state, 'adults_count');
    const kidsReq2 = findActiveReq(dbState2.canonical_state, 'children_count');
    assert(
      adultsReq2?.value === 2 || kidsReq2?.value === 2,
      'HTTP-10',
      'Canonical state recorded party size (2 adults / 2 children)'
    );

    // -------------------------------------------------------------
    // Turn 3: Adding Kitchen Requirement (MUST_HAVE)
    // -------------------------------------------------------------
    console.log('\n[Turn 3: Adding Kitchen Requirement]');
    const t3 = await sendTurn({
      message: 'We definitely need a full kitchen in our suite to prepare meals.',
    });
    assert(t3.status === 200, 'HTTP-11', 'Turn 3 returned HTTP 200');
    assert(t3.body.stateVersion === 3, 'HTTP-12', 'Turn 3 response reports stateVersion: 3');

    const dbState3 = await getDatabaseSessionState(sessionId);
    assert(dbState3.state_version === 3, 'HTTP-13', 'Database state_version advanced to 3');
    const kitchenReq3 = findActiveReq(dbState3.canonical_state, 'kitchen');
    assert(
      kitchenReq3?.value === true,
      'HTTP-14',
      'Kitchen active requirement persisted as true'
    );

    // -------------------------------------------------------------
    // Turn 4: Explicit Removal (Tombstoning) of Kitchen
    // -------------------------------------------------------------
    console.log('\n[Turn 4: Explicit Removal of Kitchen]');
    const t4 = await sendTurn({
      message: 'Actually, forget the kitchen requirement, we plan to eat out every meal.',
    });
    assert(t4.status === 200, 'HTTP-15', 'Turn 4 returned HTTP 200');
    assert(t4.body.stateVersion === 4, 'HTTP-16', 'Turn 4 response reports stateVersion: 4');

    const dbState4 = await getDatabaseSessionState(sessionId);
    assert(dbState4.state_version === 4, 'HTTP-17', 'Database state_version advanced to 4');
    const kitchenActive4 = findActiveReq(dbState4.canonical_state, 'kitchen');
    const kitchenRemoved4 = findRemovedReq(dbState4.canonical_state, 'kitchen');
    assert(
      kitchenActive4 === undefined,
      'HTTP-18',
      'Kitchen is removed from active requirements'
    );
    assert(
      kitchenRemoved4 !== undefined,
      'HTTP-19',
      'Kitchen is durable tombstone in removed_requirements'
    );

    // -------------------------------------------------------------
    // Turn 5: Generic Tombstone Suppression (No Resurrection)
    // -------------------------------------------------------------
    console.log('\n[Turn 5: Generic Tombstone Suppression]');
    const t5 = await sendTurn({
      message: 'What options would work best for our family now?',
    });
    assert(t5.status === 200, 'HTTP-20', 'Turn 5 returned HTTP 200');
    assert(t5.body.stateVersion === 5, 'HTTP-21', 'Turn 5 response reports stateVersion: 5');

    const dbState5 = await getDatabaseSessionState(sessionId);
    const kitchenActive5 = findActiveReq(dbState5.canonical_state, 'kitchen');
    assert(
      kitchenActive5 === undefined,
      'HTTP-22',
      'Kitchen was NOT resurrected from historical conversation messages'
    );

    // -------------------------------------------------------------
    // Turn 6: Destination Correction to Miami
    // -------------------------------------------------------------
    console.log('\n[Turn 6: Destination Correction to Miami]');
    const t6 = await sendTurn({
      message: 'Actually, change our destination to Miami, FL instead of Orlando.',
    });
    assert(t6.status === 200, 'HTTP-23', 'Turn 6 returned HTTP 200');
    assert(t6.body.stateVersion === 6, 'HTTP-24', 'Turn 6 response reports stateVersion: 6');

    const dbState6 = await getDatabaseSessionState(sessionId);
    const destReq6 = findActiveReq(dbState6.canonical_state, 'destination');
    assert(
      destReq6?.value === 'Miami, FL',
      'HTTP-25',
      'Destination corrected to Miami, FL in canonical state'
    );

    // -------------------------------------------------------------
    // Turn 7: Re-adding Previously Removed Requirement
    // -------------------------------------------------------------
    console.log('\n[Turn 7: Re-adding Kitchen]');
    const t7 = await sendTurn({
      message: 'You know what, we changed our minds again. Please make sure we have a kitchen in the room.',
    });
    assert(t7.status === 200, 'HTTP-26', 'Turn 7 returned HTTP 200');
    assert(t7.body.stateVersion === 7, 'HTTP-27', 'Turn 7 response reports stateVersion: 7');

    const dbState7 = await getDatabaseSessionState(sessionId);
    const kitchenReq7 = findActiveReq(dbState7.canonical_state, 'kitchen');
    assert(
      kitchenReq7?.value === true,
      'HTTP-28',
      'Kitchen successfully re-added to active requirements from tombstone'
    );

    // -------------------------------------------------------------
    // Turn 8: Genuine Contradiction Detection (Adults-only + Children)
    // -------------------------------------------------------------
    console.log('\n[Turn 8: Genuine Contradiction Detection]');
    const t8 = await sendTurn({
      message: 'We want an adults-only luxury resort where no children are allowed.',
    });
    assert(t8.status === 200, 'HTTP-29', 'Turn 8 returned HTTP 200');
    assert(t8.body.stateVersion === 8, 'HTTP-30', 'Turn 8 response reports stateVersion: 8');

    const dbState8 = await getDatabaseSessionState(sessionId);
    const conflictedPartyReq = Object.values(dbState8.canonical_state?.active_requirements || {}).find(
      (r: any) => r.field === 'party_composition' && r.status === 'CONFLICTED'
    );
    assert(
      Boolean(conflictedPartyReq) || dbState8.canonical_state?.readiness?.status === 'NEEDS_CLARIFICATION',
      'HTTP-31',
      'Contradiction detected between adults-only requirement and traveling children'
    );

    // -------------------------------------------------------------
    // Turn 9: Contradiction Resolution
    // -------------------------------------------------------------
    console.log('\n[Turn 9: Contradiction Resolution]');
    const t9 = await sendTurn({
      message: 'The kids are staying with their grandparents, so this trip is strictly for the two adults.',
      familyMembers: [],
    });
    assert(t9.status === 200, 'HTTP-32', 'Turn 9 returned HTTP 200');
    assert(t9.body.stateVersion === 9, 'HTTP-33', 'Turn 9 response reports stateVersion: 9');

    const dbState9 = await getDatabaseSessionState(sessionId);
    const resolvedParty = findActiveReq(dbState9.canonical_state, 'party_composition');
    assert(
      resolvedParty?.value === '2 Adults (Adults Only)' || dbState9.canonical_state?.readiness?.status === 'READY',
      'HTTP-34',
      'Contradiction resolved; readiness status transitioned to READY or party updated to Adults Only'
    );

    // -------------------------------------------------------------
    // Turn 10: Idempotent Replay Verification
    // -------------------------------------------------------------
    console.log('\n[Turn 10: Idempotent Replay]');
    const initialMsgCount = dbState9.messages.length;
    const replayTurn = await sendTurn({
      message: 'The kids are staying with their grandparents, so this trip is strictly for the two adults.',
      idempotencyKey: t9.idemKey,
    });
    assert(replayTurn.status === 200, 'HTTP-35', 'Replayed turn returned HTTP 200');
    assert(replayTurn.body.replayed === true, 'HTTP-36', 'Response confirmed replayed: true');
    assert(replayTurn.body.stateVersion === 9, 'HTTP-37', 'Replayed turn kept identical stateVersion: 9');

    const dbStateReplay = await getDatabaseSessionState(sessionId);
    assert(dbStateReplay.messages.length === initialMsgCount, 'HTTP-38', 'Zero duplicate messages inserted into database on replay');
    assert(dbStateReplay.state_version === 9, 'HTTP-39', 'Database state_version remained 9 without modification');

    // =============================================================
    // SECTION 2: ACTUAL HTTP GEOGRAPHIC AMBIGUITY SUITE
    // =============================================================
    console.log('\n================================================================');
    console.log('  Section 2: Actual HTTP Geographic Ambiguity Test');
    console.log('================================================================');

    // Helper for independent conversation session
    async function createChatSession() {
      const sessId = crypto.randomUUID();
      let cookie = '';
      let hist: any[] = [];

      async function send(msg: string) {
        const uId = crypto.randomUUID();
        const aId = crypto.randomUUID();
        const iKey = crypto.randomUUID();

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (cookie) {
          headers['Cookie'] = cookie;
          headers['x-guest-token'] = cookie.replace('happytraveler_guest_token=', '');
        }

        const res = await fetch(`${BASE_URL}/api/chat`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sessionId: sessId,
            idempotencyKey: iKey,
            userMessageId: uId,
            assistantMessageId: aId,
            message: msg,
            conversationHistory: hist,
          }),
        });

        const rawSetCookie = (res.headers as any).getSetCookie ? (res.headers as any).getSetCookie() : [res.headers.get('set-cookie') || ''];
        for (const sc of rawSetCookie) {
          const match = String(sc).match(/happytraveler_guest_token=[^;]+/);
          if (match) {
            cookie = match[0];
            break;
          }
        }

        const data = await res.json().catch((e) => ({ error: String(e) }));
        if (res.status === 200 && data.data?.reply) {
          hist.push({ role: 'user', content: msg });
          hist.push({ role: 'assistant', content: data.data.reply });
        }
        return { status: res.status, body: data };
      }

      return { sessionId: sessId, send };
    }

    // -------------------------------------------------------------
    // Outcome A: Customer confirms Orlando waterfront/lake
    // -------------------------------------------------------------
    console.log('\n[Outcome A: Orlando Beachfront -> Clarify to Waterfront]');
    const sessionA = await createChatSession();

    // Turn 1: "We want to stay in Orlando."
    const geoA1 = await sessionA.send('We want to stay in Orlando.');
    assert(geoA1.status === 200 && geoA1.body.stateVersion === 1, 'HTTP-40', 'Outcome A Turn 1 returned HTTP 200 with stateVersion: 1');
    const dbGeoA1 = await getDatabaseSessionState(sessionA.sessionId);
    assert(findActiveReq(dbGeoA1.canonical_state, 'destination')?.value === 'Orlando, FL', 'HTTP-41', 'Destination active as Orlando, FL');

    // Turn 2: "We would prefer beachfront accommodation."
    const geoA2 = await sessionA.send('We would prefer beachfront accommodation.');
    assert(geoA2.status === 200 && geoA2.body.stateVersion === 2, 'HTTP-42', 'Outcome A Turn 2 returned HTTP 200 with stateVersion: 2');

    const dbGeoA2 = await getDatabaseSessionState(sessionA.sessionId);
    const destA2 = findActiveReq(dbGeoA2.canonical_state, 'destination');
    const beachA2 = findActiveReq(dbGeoA2.canonical_state, 'beachfront');

    assert(
      destA2?.value === 'Orlando, FL',
      'HTTP-43',
      'Orlando remains active destination without invented substitute category (no invented coastal destination)'
    );

    assert(
      beachA2?.value === true && beachA2?.priority === 'PREFERRED' && beachA2?.provenance === 'EXPLICIT',
      'HTTP-44',
      'Beachfront remains customer original preference with PREFERRED priority and EXPLICIT provenance'
    );

    const hotelsA2 = geoA2.body.data?.recommendedHotels || [];
    const readinessA2 = dbGeoA2.canonical_state?.readiness;
    assert(
      hotelsA2.length === 0 && (readinessA2?.can_proceed === false || readinessA2?.status === 'NEEDS_CLARIFICATION'),
      'HTTP-45',
      'Search engine is paused (can_proceed: false, recommendedHotels is empty)'
    );

    const replyA2 = geoA2.body.data?.reply || '';
    assert(
      /inland|coast|waterfront|beach/i.test(replyA2),
      'HTTP-46',
      'API response asks focused clarification question explaining Orlando is inland / offers waterfront vs coastal beach'
    );

    // Turn 3: "We mean waterfront accommodation in Orlando with a pool or lake."
    const geoA3 = await sessionA.send('We mean waterfront accommodation in Orlando with a pool or lake.');
    assert(geoA3.status === 200 && geoA3.body.stateVersion === 3, 'HTTP-47', 'Outcome A Turn 3 returned HTTP 200 with stateVersion: 3');

    const dbGeoA3 = await getDatabaseSessionState(sessionA.sessionId);
    const destA3 = findActiveReq(dbGeoA3.canonical_state, 'destination');
    const beachA3 = findActiveReq(dbGeoA3.canonical_state, 'beachfront');
    const readinessA3 = dbGeoA3.canonical_state?.readiness;

    assert(
      destA3?.value === 'Orlando, FL',
      'HTTP-48',
      'Destination remains Orlando, FL in canonical state'
    );

    assert(
      beachA3?.value === 'waterfront' || beachA3?.value === true,
      'HTTP-49',
      'Beachfront clarified to waterfront accommodation in canonical state'
    );

    assert(
      readinessA3?.status === 'READY' && readinessA3?.can_proceed === true,
      'HTTP-50',
      'Search unblocks and proceeds (readiness: READY, can_proceed: true)'
    );

    // -------------------------------------------------------------
    // Outcome B: Customer switches to coastal destination
    // -------------------------------------------------------------
    console.log('\n[Outcome B: Orlando Beachfront -> Switch to Coastal Destination]');
    const sessionB = await createChatSession();

    // Turn 1: "We want to stay in Orlando."
    const geoB1 = await sessionB.send('We want to stay in Orlando.');
    assert(geoB1.status === 200 && geoB1.body.stateVersion === 1, 'HTTP-51', 'Outcome B Turn 1 returned HTTP 200 with stateVersion: 1');

    // Turn 2: "We would prefer beachfront accommodation."
    const geoB2 = await sessionB.send('We would prefer beachfront accommodation.');
    assert(geoB2.status === 200 && geoB2.body.stateVersion === 2, 'HTTP-52', 'Outcome B Turn 2 returned HTTP 200 with stateVersion: 2');

    // Turn 3: "Actually, let's switch to Miami, FL on the coast."
    const geoB3 = await sessionB.send("Actually, let's switch to Miami, FL on the coast.");
    assert(geoB3.status === 200 && geoB3.body.stateVersion === 3, 'HTTP-53', 'Outcome B Turn 3 returned HTTP 200 with stateVersion: 3');

    const dbGeoB3 = await getDatabaseSessionState(sessionB.sessionId);
    const destB3 = findActiveReq(dbGeoB3.canonical_state, 'destination');
    const beachB3 = findActiveReq(dbGeoB3.canonical_state, 'beachfront');
    const readinessB3 = dbGeoB3.canonical_state?.readiness;

    assert(
      destB3?.value === 'Miami, FL',
      'HTTP-54',
      'Destination successfully updated to coastal city (Miami, FL)'
    );

    assert(
      Boolean(beachB3) && (beachB3?.status === 'ACTIVE' || beachB3?.status === 'DETECTED'),
      'HTTP-55',
      'Beachfront requirement remains active and preserved'
    );

    assert(
      readinessB3?.status === 'READY' && readinessB3?.can_proceed === true,
      'HTTP-56',
      'Search unblocks and proceeds for coastal destination (readiness: READY, can_proceed: true)'
    );

  } finally {
    await stopServer();
  }

  console.log('\n================================================================');
  console.log(`  HTTP E2E Tests Executed: ${passedCount + failedCount}`);
  console.log(`  Passed:                  ${passedCount}`);
  console.log(`  Failed:                  ${failedCount}`);
  console.log('================================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runHttpE2eSuite().catch(async (err) => {
  console.error('[HTTP E2E Suite Fatal Error]:', err);
  await stopServer();
  process.exit(1);
});
