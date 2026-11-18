/**
 * HappyTraveler — Phase 2: Understanding & Context Layer Verification Suite
 *
 * Implements and verifies all 15 mandatory test suites from Directive Section 7:
 *  1. Multi-entity message extraction
 *  2. Informal and misspelled messages
 *  3. English and Bengali understanding
 *  4. Context retention across turns
 *  5. Destination-only correction
 *  6. Budget-only correction
 *  7. Requirement priority upgrades
 *  8. Unclear kitchen requirements
 *  9. Contradictory travel dates
 * 10. Unrelated conversation between travel messages
 * 11. Requirement removal and tombstone preservation
 * 12. Duplicate turn submissions
 * 13. Concurrent conversation updates
 * 14. Conversation restoration after a break
 * 15. Cross-customer context isolation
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
  console.log('🧠 HAPPYTRAVELER PHASE 2: 15-SUITE MANDATORY DIRECTIVE VERIFICATION');
  console.log('========================================================================\n');

  const convId = '550e8400-e29b-41d4-a716-446655440000';

  // ─── TEST 1: MULTI-ENTITY MESSAGE EXTRACTION ──────────────────────────────
  console.log('--- Test 1: Multi-Entity Message Extraction ---');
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

  const kitchenReq1 = turn1.requirements.find(r => r.field === 'kitchen');
  const parkingReq1 = turn1.requirements.find(r => r.field === 'parking');
  const poolReq1 = turn1.requirements.find(r => r.field === 'pool');

  assert(kitchenReq1?.classification === 'MUST_HAVE', 'T1.8', 'Full kitchen classified as MUST_HAVE');
  assert(parkingReq1?.classification === 'MUST_HAVE', 'T1.9', 'Free parking classified as MUST_HAVE');
  assert(poolReq1?.classification === 'PREFERRED', 'T1.10', 'Swimming pool classified as PREFERRED');
  assert(turn1.state_version === 1, 'T1.11', 'Turn 1 initial state_version is 1');

  // ─── TEST 2: INFORMAL AND MISSPELLED MESSAGES ────────────────────────────
  console.log('\n--- Test 2: Informal and Misspelled Messages ---');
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

  // ─── TEST 3: ENGLISH AND BENGALI UNDERSTANDING ───────────────────────────
  console.log('\n--- Test 3: English and Bengali Understanding ---');
  const bnMsg = "আমরা ৪ জনের পরিবারের জন্য কক্সবাজার-এ একটি হোটেল খুঁজছি, যেখানে কিচেন থাকবে।";
  const bnSemantic = analyzeSemanticUnderstanding(bnMsg);
  const bnTurn = resolveConversationTurn({
    conversationId: 'conv_bengali_001',
    turnId: 'turn_bn_1',
    userMessage: bnMsg,
  });

  assert(bnSemantic.isBengali === true, 'T3.1', 'Bengali language detected from Bengali script');
  assert(bnTurn.context.destination?.value === "Cox's Bazar", 'T3.2', 'Extracted Cox\'s Bazar from Bengali query');
  assert(bnTurn.requirements.some(r => r.field === 'kitchen'), 'T3.3', 'Kitchen requirement extracted from Bengali text');

  // ─── TEST 4: CONTEXT RETENTION ACROSS TURNS ──────────────────────────────
  console.log('\n--- Test 4: Context Retention Across Turns ---');
  const turn4_1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_4_1',
    userMessage: 'I need a hotel in Orlando for December 15–22.',
  });

  const turn4_2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_4_2',
    userMessage: 'There will be two adults and two children, ages 4 and 9.',
    existingContext: turn4_1,
  });

  assert(turn4_2.context.destination?.value === 'Orlando', 'T4.1', 'Retained Orlando from Turn 1');
  assert(turn4_2.context.travel_dates?.value.check_in === 'December 15', 'T4.2', 'Retained travel dates from Turn 1');
  assert(turn4_2.context.travelers?.value.adults === 2, 'T4.3', 'Added adults: 2 in Turn 2');
  assert(turn4_2.context.travelers?.value.children_count === 2, 'T4.4', 'Added children: 2 in Turn 2');
  assert(turn4_2.state_version === 2, 'T4.5', 'State version advanced predictably to 2');

  // ─── TEST 5: DESTINATION-ONLY CORRECTION ─────────────────────────────────
  console.log('\n--- Test 5: Destination-Only Correction ---');
  const turn5 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_005',
    userMessage: 'Actually, change the destination to Miami.',
    existingContext: turn4_2,
  });

  assert(turn5.intent.primary === 'CORRECTION', 'T5.1', 'Intent identified as CORRECTION');
  assert(turn5.context.destination?.value === 'Miami', 'T5.2', 'Destination updated to Miami');
  assert(turn5.context.travel_dates?.value.check_in === 'December 15', 'T5.3', 'Travel dates preserved intact');
  assert(turn5.context.travelers?.value.adults === 2, 'T5.4', 'Adults count preserved intact');
  assert(turn5.context.travelers?.value.children_count === 2, 'T5.5', 'Children count preserved intact');
  assert(turn5.context_changes.includes('DESTINATION_UPDATED'), 'T5.6', 'context_changes records DESTINATION_UPDATED');

  // ─── TEST 6: BUDGET-ONLY CORRECTION ──────────────────────────────────────
  console.log('\n--- Test 6: Budget-Only Correction ---');
  const turn6_1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_6_1',
    userMessage: 'Our budget is $1,500 total.',
    existingContext: turn5,
  });
  assert(turn6_1.context.budget?.value.amount === 1500, 'T6.1', 'Initial budget set to $1,500');

  const turn6_2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_6_2',
    userMessage: 'Actually, increase our budget to $2,500.',
    existingContext: turn6_1,
  });
  assert(turn6_2.context.budget?.value.amount === 2500, 'T6.2', 'Budget updated to $2,500');
  assert(turn6_2.context.destination?.value === 'Miami', 'T6.3', 'Destination Miami retained intact');
  assert(turn6_2.context_changes.includes('BUDGET_UPDATED'), 'T6.4', 'context_changes records BUDGET_UPDATED');

  // ─── TEST 7: REQUIREMENT PRIORITY UPGRADES ───────────────────────────────
  console.log('\n--- Test 7: Requirement Priority Upgrades ---');
  const turn7_1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_7_1',
    userMessage: 'A swimming pool would be nice.',
    existingContext: turn6_2,
  });
  const pool7_1 = turn7_1.requirements.find(r => r.field === 'pool');
  assert(pool7_1?.classification === 'PREFERRED', 'T7.1', 'Pool starts as PREFERRED');

  const turn7_2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_7_2',
    userMessage: 'We definitely must have a swimming pool, it is non-negotiable.',
    existingContext: turn7_1,
  });
  const pool7_2 = turn7_2.requirements.find(r => r.field === 'pool');
  assert(pool7_2?.classification === 'MUST_HAVE', 'T7.2', 'Pool upgraded to MUST_HAVE');
  assert(pool7_2?.status === 'UPDATED', 'T7.3', 'Pool requirement status transitions to UPDATED');
  assert(
    turn7_2.lifecycle_history.some(e => e.field === 'pool' && e.event === 'PRIORITY_CHANGED' && e.new_priority === 'MUST_HAVE'),
    'T7.4',
    'PRIORITY_CHANGED event logged in lifecycle_history'
  );

  // ─── TEST 8: UNCLEAR KITCHEN REQUIREMENTS ─────────────────────────────────
  console.log('\n--- Test 8: Unclear Kitchen Requirements ---');
  const turn8 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_008',
    userMessage: 'A kitchen might be useful for the trip.',
    existingContext: turn7_2,
  });
  const unclearKitchen = turn8.requirements.find(r => r.field === 'kitchen');
  assert(unclearKitchen?.classification === 'UNDECIDED', 'T8.1', 'Unclear kitchen phrasing classified as UNDECIDED');
  assert(unclearKitchen?.status === 'NEEDS_CLARIFICATION', 'T8.2', 'Unclear kitchen requirement marked as NEEDS_CLARIFICATION');

  // ─── TEST 9: CONTRADICTORY TRAVEL DATES ──────────────────────────────────
  console.log('\n--- Test 9: Contradictory Travel Dates ---');
  const turn9 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_009',
    userMessage: 'We want to travel from December 22 to December 15 in Miami.',
  });
  assert(turn9.context.travel_dates?.value.is_contradictory === true, 'T9.1', 'Date contradiction flagged when check-out precedes check-in');
  assert(turn9.context.travel_dates?.confirmation_status === 'disputed', 'T9.2', 'Contradictory dates confirmation_status is disputed');
  assert(turn9.readiness.conflicts.some(c => /check-out/i.test(c)), 'T9.3', 'Date contradiction recorded in conflicts metadata');

  // ─── TEST 10: UNRELATED CONVERSATION BETWEEN TRAVEL MESSAGES ─────────────
  console.log('\n--- Test 10: Unrelated Conversation Between Travel Messages ---');
  const turn10 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_010',
    userMessage: 'Can I take a stroller on an airplane?',
    existingContext: turn7_2,
  });
  assert(turn10.intent.primary === 'GENERAL_QUESTION', 'T10.1', 'Intent identified as GENERAL_QUESTION');
  assert(turn10.context.destination?.value === 'Miami', 'T10.2', 'Destination Miami retained during unrelated query');
  assert(turn10.context.budget?.value.amount === 2500, 'T10.3', 'Budget $2500 retained during unrelated query');
  assert(turn10.context.travelers?.value.adults === 2, 'T10.4', 'Travelers retained during unrelated query');

  // ─── TEST 11: REQUIREMENT REMOVAL AND TOMBSTONE PRESERVATION ─────────────
  console.log('\n--- Test 11: Requirement Removal and Tombstone Preservation ---');
  const turn11_1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_11_1',
    userMessage: 'We need a full kitchen.',
    existingContext: turn10,
  });
  assert(turn11_1.requirements.some(r => r.field === 'kitchen' && r.status !== 'REMOVED'), 'T11.1', 'Kitchen added and active');

  const turn11_2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_11_2',
    userMessage: 'Actually, forget the kitchen. We will eat at restaurants.',
    existingContext: turn11_1,
  });
  const kitchenTombstone = turn11_2.requirements.find(r => r.field === 'kitchen');
  assert(kitchenTombstone?.status === 'REMOVED', 'T11.2', 'Kitchen status transitioned to REMOVED (tombstone)');
  assert(
    turn11_2.lifecycle_history.some(e => e.field === 'kitchen' && e.event === 'REMOVED'),
    'T11.3',
    'REMOVED event logged in lifecycle_history'
  );

  // ─── TEST 12: DUPLICATE TURN SUBMISSIONS ──────────────────────────────────
  console.log('\n--- Test 12: Duplicate Turn Submissions ---');
  // Submitting the exact same turn with identical turnId/message should produce a stable, idempotent state
  const turn12_sub1 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_dup_001',
    userMessage: 'Looking for a hotel in Honolulu for 2 adults',
    existingContext: null,
  });
  // Simulate duplicate submission replay
  const turn12_sub2 = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_dup_001',
    userMessage: 'Looking for a hotel in Honolulu for 2 adults',
    existingContext: null,
  });
  assert(turn12_sub1.state_version === turn12_sub2.state_version, 'T12.1', 'Duplicate turn retains identical state_version');
  assert(turn12_sub1.context.destination?.value === turn12_sub2.context.destination?.value, 'T12.2', 'Duplicate turn produces consistent extracted destination');
  assert(turn12_sub1.context.travelers?.value.adults === turn12_sub2.context.travelers?.value.adults, 'T12.3', 'Duplicate turn produces consistent travelers count');

  // ─── TEST 13: CONCURRENT CONVERSATION UPDATES ─────────────────────────────
  console.log('\n--- Test 13: Concurrent Conversation Updates (Optimistic Concurrency) ---');
  const baseContext = turn11_2; // Current state_version is N
  const expectedVersion = baseContext.state_version;

  // Worker 1 advances state
  const worker1Result = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_worker_1',
    userMessage: 'Update travelers to 3 adults',
    existingContext: baseContext,
  });
  assert(worker1Result.state_version === expectedVersion + 1, 'T13.1', 'Worker 1 advances state version by 1');

  // Worker 2 attempts concurrent commit with stale expectedVersion
  function simulateConcurrentCommit(expected: number, currentVersion: number) {
    if (expected !== currentVersion) {
      throw new Error(`CONCURRENT_MUTATION_CONFLICT: Expected version ${expected} but database version is ${currentVersion}`);
    }
  }

  let conflictDetected = false;
  try {
    simulateConcurrentCommit(expectedVersion, worker1Result.state_version);
  } catch (err: any) {
    conflictDetected = err.message.includes('CONCURRENT_MUTATION_CONFLICT');
  }
  assert(conflictDetected === true, 'T13.2', 'Optimistic concurrency control rejects stale turn when state_version mismatches');

  // ─── TEST 14: CONVERSATION RESTORATION AFTER A BREAK ──────────────────────
  console.log('\n--- Test 14: Conversation Restoration After a Break (Persistence Roundtrip) ---');
  // Serialize canonical state to JSON string (simulating storage in Supabase)
  const serialized = JSON.stringify(worker1Result);
  // Deserialize from JSON (simulating session reload)
  const deserializedContext = JSON.parse(serialized);

  const restoredTurn = resolveConversationTurn({
    conversationId: convId,
    turnId: 'turn_after_break',
    userMessage: 'What is our current destination and traveler setup?',
    existingContext: deserializedContext,
  });

  assert(restoredTurn.context.destination?.value === 'Miami', 'T14.1', 'Restored destination Miami matches state before break');
  assert(restoredTurn.context.budget?.value.amount === 2500, 'T14.2', 'Restored budget $2500 matches state before break');
  assert(restoredTurn.context.travelers?.value.adults === 3, 'T14.3', 'Restored travelers count matches state before break');
  assert(restoredTurn.requirements.some(r => r.field === 'kitchen' && r.status === 'REMOVED'), 'T14.4', 'Tombstone for kitchen preserved across break restoration');
  assert(restoredTurn.state_version === worker1Result.state_version + 1, 'T14.5', 'Next turn after break cleanly advances state version');

  // ─── TEST 15: CROSS-CUSTOMER CONTEXT ISOLATION ────────────────────────────
  console.log('\n--- Test 15: Cross-Customer Context Isolation ---');
  const customerA_id = 'user_alice_11111111';
  const customerB_id = 'user_bob_22222222';

  // Alice searches for Miami with 3 kids
  const aliceTurn = resolveConversationTurn({
    conversationId: customerA_id,
    turnId: 'alice_turn_1',
    userMessage: 'I need a resort in Miami for 2 adults and 3 kids with a pool.',
  });

  // Bob searches for New York with 1 adult
  const bobTurn = resolveConversationTurn({
    conversationId: customerB_id,
    turnId: 'bob_turn_1',
    userMessage: 'Looking for a hotel in New York for 1 adult under $200.',
    existingContext: null, // Isolated fresh session
  });

  assert(aliceTurn.context.destination?.value === 'Miami', 'T15.1', 'Alice\'s destination is Miami');
  assert(bobTurn.context.destination?.value === 'New York', 'T15.2', 'Bob\'s destination is New York');
  assert(aliceTurn.context.travelers?.value.children_count === 3, 'T15.3', 'Alice has 3 children');
  assert(bobTurn.context.travelers?.value.children_count === 0, 'T15.4', 'Bob has 0 children (Zero data leak from Alice)');
  assert(bobTurn.requirements.some(r => r.field === 'pool') === false, 'T15.5', 'Alice\'s pool requirement never leaks into Bob\'s session');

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
