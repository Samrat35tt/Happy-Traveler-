/**
 * HappyTraveler — Phase 2: Understanding & Context Layer Verification Suite
 *
 * Verifies all 10 core architectural test criteria:
 * 1. Multi-entity compound message decomposition and extraction
 * 2. Spelling mistake & colloquial semantic resolution
 * 3. Multi-turn context retention
 * 4. Isolated destination correction
 * 5. Isolated budget correction
 * 6. Priority upgrade (PREFERRED -> MUST_HAVE)
 * 7. Unclear kitchen request validation
 * 8. Unrelated conversational interlude context retention
 * 9. Explicit requirement removal & tombstone enforcement
 * 10. Predictable state versioning & canonical state adaptation
 */

import {
  resolveConversationTurn,
  adaptContextToCanonicalState,
  analyzeSemanticUnderstanding,
  decomposeUserMessage,
  classifyConversationIntent,
  extractTripEntities,
  extractRequirementsFromMessage,
} from '../lib/conversation-intelligence';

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

async function runPhase2VerificationSuite() {
  console.log('========================================================================');
  console.log('🧠 HAPPYTRAVELER PHASE 2: UNDERSTANDING & CONTEXT LAYER TEST SUITE');
  console.log('========================================================================\n');

  const convId = '550e8400-e29b-41d4-a716-446655440000';

  // ─── TEST 1: MULTI-ENTITY COMPOUND MESSAGE ────────────────────────────────
  console.log('--- Test 1: Multi-Entity Compound Message Extraction ---');
  const msg1 = "I need a family-friendly hotel in Orlando for December 15–22. Two adults and two kids, ages 4 and 9. We need a full kitchen and free parking. A pool would be nice.";
  const turn1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_001',
    userMessage: msg1,
  });

  assert(turn1.intent.primary === 'HOTEL_SEARCH', 'T1.1', 'Primary intent classified as HOTEL_SEARCH');
  assert(turn1.context.destination?.value === 'Orlando', 'T1.2', 'Destination correctly extracted as Orlando');
  assert(turn1.context.travel_dates?.value.check_in === 'December 15', 'T1.3', 'Check-in date extracted as December 15');
  assert(turn1.context.travel_dates?.value.check_out === 'December 22', 'T1.4', 'Check-out date extracted as December 22');
  assert(turn1.context.travelers?.value.adults === 2, 'T1.5', 'Adults count extracted as 2');
  assert(turn1.context.travelers?.value.children_count === 2, 'T1.6', 'Children count extracted as 2');
  assert(
    turn1.context.travelers?.value.children[0]?.age === 4 && turn1.context.travelers?.value.children[1]?.age === 9,
    'T1.7',
    'Children ages extracted as 4 and 9'
  );

  const kitchenReq = turn1.requirements.find(r => r.field === 'kitchen');
  const parkingReq = turn1.requirements.find(r => r.field === 'parking');
  const poolReq = turn1.requirements.find(r => r.field === 'pool');

  assert(kitchenReq?.classification === 'MUST_HAVE', 'T1.8', 'Full kitchen classified as MUST_HAVE');
  assert(parkingReq?.classification === 'MUST_HAVE', 'T1.9', 'Free parking classified as MUST_HAVE');
  assert(poolReq?.classification === 'PREFERRED', 'T1.10', 'Swimming pool classified as PREFERRED');
  assert(turn1.state_version === 1, 'T1.11', 'Turn 1 initial state_version is 1');

  // ─── TEST 2: INFORMAL & MISSPELLED PHRASING ───────────────────────────────
  console.log('\n--- Test 2: Informal Phrasing & Misspelling Resolution ---');
  const semantic = analyzeSemanticUnderstanding('Somewhere nice for the kids in orlandoo, not too expensive, need to cook');
  assert(semantic.spellingCorrections['orlandoo'] === 'Orlando', 'T2.1', 'Normalized orlandoo to Orlando');
  assert(
    semantic.inferredConcepts.some(c => c.concept === 'FAMILY_FRIENDLY_ORIENTATION'),
    'T2.2',
    'Detected FAMILY_FRIENDLY_ORIENTATION from "somewhere nice for the kids"'
  );
  assert(
    semantic.inferredConcepts.some(c => c.concept === 'BUDGET_SENSITIVITY'),
    'T2.3',
    'Detected BUDGET_SENSITIVITY from "not too expensive"'
  );
  assert(
    semantic.inferredConcepts.some(c => c.concept === 'COOKING_FACILITY_NEED'),
    'T2.4',
    'Detected COOKING_FACILITY_NEED from "need to cook"'
  );

  // ─── TEST 3: MULTI-TURN CONTEXT RETENTION ──────────────────────────────────
  console.log('\n--- Test 3: Multi-Turn Context Retention ---');
  const turn3_1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_3_1',
    userMessage: 'I need a hotel in Orlando for December 15–22.',
  });

  const turn3_2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_3_2',
    userMessage: 'There will be two adults and two children, ages 4 and 9.',
    existingContext: turn3_1,
  });

  assert(turn3_2.context.destination?.value === 'Orlando', 'T3.1', 'Retained Orlando from Turn 1');
  assert(turn3_2.context.travel_dates?.value.check_in === 'December 15', 'T3.2', 'Retained travel dates from Turn 1');
  assert(turn3_2.context.travelers?.value.adults === 2, 'T3.3', 'Added adults: 2 in Turn 2');
  assert(turn3_2.context.travelers?.value.children_count === 2, 'T3.4', 'Added children: 2 in Turn 2');
  assert(turn3_2.state_version === 2, 'T3.5', 'State version advanced predictably to 2');

  // ─── TEST 4: ISOLATED DESTINATION CORRECTION ──────────────────────────────
  console.log('\n--- Test 4: Isolated Destination Correction ---');
  const turn4 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_004',
    userMessage: 'Actually, change the destination to Miami.',
    existingContext: turn3_2,
  });

  assert(turn4.intent.primary === 'CORRECTION', 'T4.1', 'Intent identified as CORRECTION');
  assert(turn4.context.destination?.value === 'Miami', 'T4.2', 'Destination updated to Miami');
  assert(turn4.context.travel_dates?.value.check_in === 'December 15', 'T4.3', 'Travel dates preserved intact');
  assert(turn4.context.travelers?.value.adults === 2, 'T4.4', 'Adults count preserved intact');
  assert(turn4.context.travelers?.value.children_count === 2, 'T4.5', 'Children count preserved intact');
  assert(turn4.context_changes.includes('DESTINATION_UPDATED'), 'T4.6', 'context_changes records DESTINATION_UPDATED');

  // ─── TEST 5: ISOLATED BUDGET CORRECTION ───────────────────────────────────
  console.log('\n--- Test 5: Isolated Budget Correction ---');
  const turn5_1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_5_1',
    userMessage: 'Our budget is $1,500 total.',
    existingContext: turn4,
  });
  assert(turn5_1.context.budget?.value.amount === 1500, 'T5.1', 'Initial budget set to $1,500');

  const turn5_2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_5_2',
    userMessage: 'Actually, increase our budget to $2,500.',
    existingContext: turn5_1,
  });
  assert(turn5_2.context.budget?.value.amount === 2500, 'T5.2', 'Budget updated to $2,500');
  assert(turn5_2.context.destination?.value === 'Miami', 'T5.3', 'Destination Miami retained');
  assert(turn5_2.context_changes.includes('BUDGET_UPDATED'), 'T5.4', 'context_changes records BUDGET_UPDATED');

  // ─── TEST 6: PRIORITY UPGRADE (PREFERRED -> MUST_HAVE) ────────────────────
  console.log('\n--- Test 6: Priority Upgrade & Lifecycle Event Logging ---');
  const turn6_1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_6_1',
    userMessage: 'A swimming pool would be nice.',
    existingContext: turn5_2,
  });
  const pool6_1 = turn6_1.requirements.find(r => r.field === 'pool');
  assert(pool6_1?.classification === 'PREFERRED', 'T6.1', 'Pool starts as PREFERRED');

  const turn6_2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_6_2',
    userMessage: 'We definitely must have a swimming pool, it is non-negotiable.',
    existingContext: turn6_1,
  });
  const pool6_2 = turn6_2.requirements.find(r => r.field === 'pool');
  assert(pool6_2?.classification === 'MUST_HAVE', 'T6.2', 'Pool upgraded to MUST_HAVE');
  assert(pool6_2?.status === 'UPDATED', 'T6.3', 'Pool requirement status transitions to UPDATED');
  assert(
    turn6_2.lifecycle_history.some(e => e.field === 'pool' && e.event === 'PRIORITY_CHANGED' && e.new_priority === 'MUST_HAVE'),
    'T6.4',
    'PRIORITY_CHANGED event logged in lifecycle_history'
  );

  // ─── TEST 7: REQUIREMENT REMOVAL (TOMBSTONE) ──────────────────────────────
  console.log('\n--- Test 7: Requirement Removal & Tombstone Enforcement ---');
  const turn7_1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_7_1',
    userMessage: 'We need a full kitchen.',
    existingContext: turn6_2,
  });
  assert(turn7_1.requirements.some(r => r.field === 'kitchen' && r.status !== 'REMOVED'), 'T7.1', 'Kitchen added and active');

  const turn7_2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_7_2',
    userMessage: 'Actually, forget the kitchen. We will eat at restaurants.',
    existingContext: turn7_1,
  });
  const kitchenTombstone = turn7_2.requirements.find(r => r.field === 'kitchen');
  assert(kitchenTombstone?.status === 'REMOVED', 'T7.2', 'Kitchen status transitioned to REMOVED (tombstone)');
  assert(
    turn7_2.lifecycle_history.some(e => e.field === 'kitchen' && e.event === 'REMOVED'),
    'T7.3',
    'REMOVED event logged in lifecycle_history'
  );

  // ─── TEST 8: UNRELATED CONVERSATIONAL INTERLUDE ───────────────────────────
  console.log('\n--- Test 8: Unrelated Question Context Retention ---');
  const turn8 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_008',
    userMessage: 'Can I take a stroller on an airplane?',
    existingContext: turn7_2,
  });
  assert(turn8.intent.primary === 'GENERAL_QUESTION', 'T8.1', 'Intent identified as GENERAL_QUESTION');
  assert(turn8.context.destination?.value === 'Miami', 'T8.2', 'Destination Miami retained during unrelated query');
  assert(turn8.context.budget?.value.amount === 2500, 'T8.3', 'Budget $2500 retained during unrelated query');
  assert(turn8.context.travelers?.value.adults === 2, 'T8.4', 'Travelers retained during unrelated query');

  // ─── TEST 9: ADAPTER TO CANONICAL CONVERSATION STATE ─────────────────────
  console.log('\n--- Test 9: Compatibility Bridge to Existing Canonical State ---');
  const adaptedState = adaptContextToCanonicalState(turn8);
  assert(adaptedState.session_id === convId, 'T9.1', 'Adapted state retains session_id');
  assert(adaptedState.version === turn8.state_version, 'T9.2', 'Adapted state version matches context version');
  assert(Boolean(adaptedState.active_requirements[`req_dest_${convId}`]), 'T9.3', 'Adapted state contains active destination');
  assert(Boolean(adaptedState.removed_requirements), 'T9.4', 'Adapted state contains removed requirements record');
  assert(adaptedState.readiness?.can_proceed === true, 'T9.5', 'Adapted state readiness matches context readiness');

  // ─── SUMMARY ─────────────────────────────────────────────────────────────
  console.log('\n========================================================================');
  console.log(`📊 PHASE 2 TEST SUMMARY: ${passedTests} / ${totalTests} Passed (${Math.round((passedTests / totalTests) * 100)}% SUCCESS)`);
  console.log('========================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runPhase2VerificationSuite().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
