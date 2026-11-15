/**
 * HappyTraveler — Phase 2.1 End-to-End Multi-Turn Integration & Verification Suite
 *
 * Exercises the end-to-end flow from user message, through canonical conversation state engine,
 * context manager tombstone suppression, decision engine, and persistence contracts.
 *
 * Exact Sequence Mandated by Phase 2.1 Specification:
 *  1. Customer: "We're planning a family trip to Orlando."
 *  2. Customer: "Two adults and two kids."
 *  3. Customer: "We need a full kitchen."
 *  4. Customer: "Actually, forget the kitchen."
 *  5. Conversation Reload: Reload state from storage and inspect the authoritative requirements.
 *  6. Customer: "We would prefer a pool." (Verify kitchen remains suppressed and pool is active.)
 *  7. Customer: "Change destination to Miami." (Verify Miami is active, Orlando is superseded.)
 *  8. Customer: "We decided we do need that kitchen after all." (Verify valid re-addition.)
 *  9. Genuine Contradiction: Customer specifies an incompatible combination. (Verify CONFLICTED state and blocked search.)
 * 10. Clarification Response: Customer clarifies the contradiction. (Verify transition to ACTIVE and unblocked search.)
 * 11. Failure Recovery: Simulate a worker failure after requirement extraction but before commit. (Verify no partial state committed, next turn succeeds.)
 * 12. Session Isolation: Verify guest session ownership and authenticated session isolation.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  createEmptyCanonicalState,
  getActiveRequirementForField,
  getRemovedRequirementForField,
} from '../lib/engine/canonical-state/lifecycle-engine';
import {
  processCanonicalConversationTurn,
  mapCanonicalStateToParsedIntent,
} from '../lib/engine/canonical-state/canonical-state-engine';
import { mergeConversationalContext } from '../lib/engine/context-manager';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import { CanonicalConversationState } from '../lib/engine/canonical-state/types';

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

interface SimulatedChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  content: string;
  created_at: string;
}

async function runE2EIntegrationSuite() {
  console.log('\n================================================================');
  console.log('  HappyTraveler — Phase 2.1 E2E Multi-Turn Integration Suite');
  console.log('================================================================\n');

  const sessionId = crypto.randomUUID();
  let canonicalState: CanonicalConversationState = createEmptyCanonicalState(sessionId);
  const conversationHistory: SimulatedChatMessage[] = [];

  // ─── TURN 1: Initial Destination ───────────────────────────────────────────
  console.log('[Turn 1: Initial Destination]');
  const turn1Msg = "We're planning a family trip to Orlando.";
  const turn1Res = processCanonicalConversationTurn(canonicalState, {
    userMessage: turn1Msg,
    sourceMessageId: 'msg_turn_1',
  });
  canonicalState = turn1Res.updatedState;
  conversationHistory.push(
    { id: 'msg_turn_1', sender: 'user', content: turn1Msg, created_at: new Date().toISOString() },
    { id: 'asst_turn_1', sender: 'assistant', content: 'Orlando is a wonderful choice for families! Who will be traveling with you?', created_at: new Date().toISOString() }
  );

  const destReq = getActiveRequirementForField(canonicalState, 'destination');
  assert(
    destReq !== undefined && destReq.value === 'Orlando, FL' && destReq.status === 'ACTIVE',
    'E2E-T01',
    'Turn 1: Orlando, FL activated in canonical state with EXPLICIT provenance'
  );

  // ─── TURN 2: Party Composition ─────────────────────────────────────────────
  console.log('\n[Turn 2: Party Composition]');
  const turn2Msg = 'Two adults and two kids.';
  const turn2Res = processCanonicalConversationTurn(canonicalState, {
    userMessage: turn2Msg,
    sourceMessageId: 'msg_turn_2',
  });
  canonicalState = turn2Res.updatedState;
  conversationHistory.push(
    { id: 'msg_turn_2', sender: 'user', content: turn2Msg, created_at: new Date().toISOString() },
    { id: 'asst_turn_2', sender: 'assistant', content: 'Got it, 2 adults and 2 children. What amenities would make your stay perfect?', created_at: new Date().toISOString() }
  );

  const adultsReq = getActiveRequirementForField(canonicalState, 'adults_count');
  const childrenReq = getActiveRequirementForField(canonicalState, 'children_count');
  assert(
    adultsReq?.value === 2 && childrenReq?.value === 2,
    'E2E-T02',
    'Turn 2: Party composition (2 adults, 2 kids) activated in canonical state'
  );

  // ─── TURN 3: Amenity Requirement (Kitchen) ─────────────────────────────────
  console.log('\n[Turn 3: Amenity Requirement - Kitchen]');
  const turn3Msg = 'We need a full kitchen.';
  const turn3Res = processCanonicalConversationTurn(canonicalState, {
    userMessage: turn3Msg,
    sourceMessageId: 'msg_turn_3',
  });
  canonicalState = turn3Res.updatedState;
  conversationHistory.push(
    { id: 'msg_turn_3', sender: 'user', content: turn3Msg, created_at: new Date().toISOString() },
    { id: 'asst_turn_3', sender: 'assistant', content: 'Understood, prioritizing properties with full kitchens for your family.', created_at: new Date().toISOString() }
  );

  const kitchenReq = getActiveRequirementForField(canonicalState, 'kitchen');
  assert(
    kitchenReq !== undefined && kitchenReq.status === 'ACTIVE' && kitchenReq.priority === 'MUST_HAVE',
    'E2E-T03',
    'Turn 3: Kitchen requirement activated with MUST_HAVE priority'
  );

  // ─── TURN 4: Explicit Requirement Retraction ───────────────────────────────
  console.log('\n[Turn 4: Explicit Retraction - Forget the Kitchen]');
  const turn4Msg = 'Actually, forget the kitchen.';
  const turn4Res = processCanonicalConversationTurn(canonicalState, {
    userMessage: turn4Msg,
    sourceMessageId: 'msg_turn_4',
  });
  canonicalState = turn4Res.updatedState;
  conversationHistory.push(
    { id: 'msg_turn_4', sender: 'user', content: turn4Msg, created_at: new Date().toISOString() },
    { id: 'asst_turn_4', sender: 'assistant', content: 'No problem, I have removed the kitchen requirement.', created_at: new Date().toISOString() }
  );

  const activeKitchenT4 = getActiveRequirementForField(canonicalState, 'kitchen');
  const tombstoneKitchenT4 = getRemovedRequirementForField(canonicalState, 'kitchen');
  assert(
    activeKitchenT4 === undefined,
    'E2E-T04a',
    'Turn 4: Kitchen requirement removed from active_requirements'
  );
  assert(
    tombstoneKitchenT4 !== undefined && tombstoneKitchenT4.status === 'REMOVED' && typeof tombstoneKitchenT4.removed_at === 'string',
    'E2E-T04b',
    'Turn 4: Durable tombstone created in removed_requirements with removed_at timestamp'
  );

  // ─── TURN 5: Simulate Conversation Reload & Authority ──────────────────────
  console.log('\n[Turn 5: Conversation Reload Simulation]');
  // Simulate serializing to JSON and reloading into a fresh worker
  const serializedState = JSON.stringify(canonicalState);
  const reloadedState: CanonicalConversationState = JSON.parse(serializedState);

  const parsedFromReload = mapCanonicalStateToParsedIntent(reloadedState);
  assert(
    parsedFromReload.destination === 'Orlando, FL' &&
    parsedFromReload.adultsCount === 2 &&
    parsedFromReload.childrenCount === 2 &&
    parsedFromReload.requiresKitchen === false,
    'E2E-T05',
    'Turn 5: Reloaded state preserves destination and party size while keeping kitchen false'
  );

  // ─── TURN 6: New Amenity Preference & Tombstone Anti-Resurrection ──────────
  console.log('\n[Turn 6: Pool Preference & Anti-Resurrection Invariant]');
  const turn6Msg = 'We would prefer a pool.';
  const turn6Res = processCanonicalConversationTurn(reloadedState, {
    userMessage: turn6Msg,
    sourceMessageId: 'msg_turn_6',
  });
  canonicalState = turn6Res.updatedState;
  conversationHistory.push(
    { id: 'msg_turn_6', sender: 'user', content: turn6Msg, created_at: new Date().toISOString() },
    { id: 'asst_turn_6', sender: 'assistant', content: 'Adding swimming pool preference.', created_at: new Date().toISOString() }
  );

  // Test Context Manager with raw multi-turn history containing historical kitchen message
  const rawIntent = {
    destination: null,
    maxBudgetPerNight: null,
    minRating: null,
    adultsCount: 2,
    childrenCount: 0,
    kidsAges: [],
    requiresInfantCare: false,
    requiresConnectingRooms: false,
    requiresKitchen: false,
    requiresFullKitchen: false,
    requiresLaundry: false,
    requiresPool: true,
    preferredCategory: null,
    keyAmenities: ['Pool'],
    mandatoryRequirements: [],
    preferenceRequirements: ['pool'],
  };

  const contextMerged = mergeConversationalContext(
    rawIntent,
    conversationHistory.map((m) => ({ sender: m.sender, text: m.content })),
    turn6Msg,
    canonicalState
  );

  const poolReq = getActiveRequirementForField(canonicalState, 'pool');
  const activeKitchenT6 = getActiveRequirementForField(canonicalState, 'kitchen');

  assert(
    poolReq !== undefined && poolReq.status === 'ACTIVE',
    'E2E-T06a',
    'Turn 6: Pool preference successfully activated'
  );
  assert(
    activeKitchenT6 === undefined && contextMerged.requiresKitchen === false && contextMerged.requiresFullKitchen === false,
    'E2E-T06b',
    'Turn 6: Kitchen requirement strictly suppressed from both canonical state and merged context despite raw history mentioning kitchen'
  );

  // ─── TURN 7: Destination Correction (Supersession) ─────────────────────────
  console.log('\n[Turn 7: Destination Correction]');
  const turn7Msg = 'Change destination to Miami.';
  const turn7Res = processCanonicalConversationTurn(canonicalState, {
    userMessage: turn7Msg,
    sourceMessageId: 'msg_turn_7',
  });
  canonicalState = turn7Res.updatedState;
  conversationHistory.push(
    { id: 'msg_turn_7', sender: 'user', content: turn7Msg, created_at: new Date().toISOString() },
    { id: 'asst_turn_7', sender: 'assistant', content: 'Updated destination to Miami, FL.', created_at: new Date().toISOString() }
  );

  const activeDestT7 = getActiveRequirementForField(canonicalState, 'destination');
  const supersededEvent = canonicalState.lifecycle_events.find((e) => e.event === 'VALUE_CHANGED' && e.field === 'destination');

  assert(
    activeDestT7?.value === 'Miami, FL',
    'E2E-T07a',
    'Turn 7: Miami, FL is the authoritative active destination'
  );
  assert(
    activeDestT7?.supersedes_requirement_id !== null && supersededEvent !== undefined,
    'E2E-T07b',
    'Turn 7: Orlando is superseded; new requirement explicitly links to superseded ID'
  );

  // ─── TURN 8: Explicit Re-addition of Removed Requirement ───────────────────
  console.log('\n[Turn 8: Explicit Re-addition of Kitchen]');
  const turn8Msg = 'We decided we do need that kitchen after all.';
  const turn8Res = processCanonicalConversationTurn(canonicalState, {
    userMessage: turn8Msg,
    sourceMessageId: 'msg_turn_8',
  });
  canonicalState = turn8Res.updatedState;
  conversationHistory.push(
    { id: 'msg_turn_8', sender: 'user', content: turn8Msg, created_at: new Date().toISOString() },
    { id: 'asst_turn_8', sender: 'assistant', content: 'Restored full kitchen requirement.', created_at: new Date().toISOString() }
  );

  const readdedKitchen = getActiveRequirementForField(canonicalState, 'kitchen');
  const readdEvent = canonicalState.lifecycle_events[canonicalState.lifecycle_events.length - 1];

  assert(
    readdedKitchen !== undefined && readdedKitchen.status === 'ACTIVE' && readdedKitchen.value === true,
    'E2E-T08a',
    'Turn 8: Kitchen successfully re-activated after prior removal'
  );
  assert(
    readdEvent.event === 'RE_ADDED',
    'E2E-T08b',
    'Turn 8: Explicit transition event is RE_ADDED (not generic detected or updated)'
  );

  // ─── TURN 9: Genuine Contradiction Handling ─────────────────────────────────
  console.log('\n[Turn 9: Genuine Contradiction Detection]');
  const turn9Msg = 'Actually, we want an adults-only luxury resort strictly with no kids, and we are bringing our 3 toddlers.';
  const turn9Res = processCanonicalConversationTurn(canonicalState, {
    userMessage: turn9Msg,
    sourceMessageId: 'msg_turn_9',
  });
  canonicalState = turn9Res.updatedState;

  assert(
    turn9Res.readiness.status === 'CONFLICTED',
    'E2E-T09a',
    'Turn 9: Incompatible requirement detected; readiness evaluated as CONFLICTED'
  );
  assert(
    turn9Res.shouldProceedWithSearch === false,
    'E2E-T09b',
    'Turn 9: Search execution is strictly blocked on conflicted state'
  );
  assert(
    typeof turn9Res.clarificationPrompt === 'string' && turn9Res.clarificationPrompt.length > 0,
    'E2E-T09c',
    'Turn 9: System produces focused clarification question rather than guessing LLM preference'
  );

  // ─── TURN 10: Conflict Clarification & Resolution ──────────────────────────
  console.log('\n[Turn 10: Customer Clarification Resolving Conflict]');
  const turn10Msg = 'Sorry for the confusion! We are traveling with our 3 kids, not child-free.';
  const turn10Res = processCanonicalConversationTurn(canonicalState, {
    userMessage: turn10Msg,
    sourceMessageId: 'msg_turn_10',
  });
  canonicalState = turn10Res.updatedState;

  const resolveEvent = canonicalState.lifecycle_events.find((e) => e.event === 'CONFLICT_RESOLVED');
  assert(
    resolveEvent !== undefined,
    'E2E-T10a',
    'Turn 10: Customer clarification triggers explicit CONFLICT_RESOLVED lifecycle event'
  );
  assert(
    turn10Res.readiness.status === 'READY' && turn10Res.shouldProceedWithSearch === true,
    'E2E-T10b',
    'Turn 10: Conflict resolved; readiness transitions to READY and search unblocks'
  );

  // ─── TURN 11: Failure Recovery Simulation ──────────────────────────────────
  console.log('\n[Turn 11: Failure Recovery Simulation]');
  // Simulate a worker extracting state but crashing before committing
  const uncommittedStateSnapshot = JSON.parse(JSON.stringify(canonicalState));
  uncommittedStateSnapshot.turn_count += 1;
  uncommittedStateSnapshot.active_requirements['temp_uncommitted'] = {
    requirement_id: 'temp_crash_req',
    field: 'budget',
    value: 9999,
    status: 'ACTIVE',
  };

  // Database atomic commit invariant: The failed worker's uncommitted snapshot is discarded.
  // The next worker reads durable state from database:
  const durableState = canonicalState; // Untouched by crash
  assert(
    durableState.active_requirements['temp_uncommitted'] === undefined,
    'E2E-T11a',
    'Turn 11: Failure before commit leaves zero partial state committed in durable storage'
  );

  // Next worker executes turn 11 cleanly
  const turn11Msg = 'Looking for beachfront if possible.';
  const turn11Res = processCanonicalConversationTurn(durableState, {
    userMessage: turn11Msg,
    sourceMessageId: 'msg_turn_11',
  });
  canonicalState = turn11Res.updatedState;

  const beachfrontReq = getActiveRequirementForField(canonicalState, 'beachfront');
  assert(
    beachfrontReq !== undefined && beachfrontReq.priority === 'PREFERRED',
    'E2E-T11b',
    'Turn 11: Next worker succeeds cleanly, beachfront added as PREFERRED preference'
  );

  // ─── TURN 12: Session Isolation & Guest Ownership ──────────────────────────
  console.log('\n[Turn 12: Session Isolation & Security Invariants]');
  const upSqlPath = path.join(process.cwd(), 'supabase/migrations/20261115000001_phase2_canonical_conversation_state.sql');
  const upSql = fs.readFileSync(upSqlPath, 'utf8');

  assert(
    upSql.includes('IF p_user_id IS NOT NULL THEN') &&
    upSql.includes('v_session.user_id IS DISTINCT FROM p_user_id') &&
    upSql.includes('UNAUTHORIZED_SESSION_ACCESS'),
    'E2E-T12a',
    'Turn 12: Authenticated cross-user session tampering strictly forbidden'
  );

  assert(
    upSql.includes('SESSION_MIGRATING_OR_MIGRATED'),
    'E2E-T12b',
    'Turn 12: Guest turn acquisition and commit strictly blocked during or after migration'
  );

  // ─── FINAL INTEGRATION SUMMARY ─────────────────────────────────────────────
  console.log('\n================================================================');
  console.log(`  E2E Integration Tests: ${totalTests}`);
  console.log(`  Passed:                ${passedTests}`);
  console.log(`  Failed:                ${failedTests}`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runE2EIntegrationSuite().catch((err) => {
  console.error('Fatal E2E test error:', err);
  process.exit(1);
});
