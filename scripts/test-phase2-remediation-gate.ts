/**
 * HappyTraveler — Phase 2 Remediation Gate Verification Suite
 * Tests 10 Mandatory Requirements from the Remediation Directive.
 */

import {
  resolveConversationTurn,
  ensureCanonicalContext,
  adaptContextToCanonicalState,
} from '../lib/conversation-intelligence';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import { isRequirementRecallRequest } from '../lib/engine/input-classifier';
import { CanonicalConversationContext } from '../lib/conversation-intelligence/types';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, name: string, detail?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ [PASS] ${name}`);
  } else {
    failedTests++;
    console.error(`  ✗ [FAIL] ${name} ${detail ? `— ${detail}` : ''}`);
  }
}

async function runGateVerification() {
  console.log('========================================================================');
  console.log('🛡️ PHASE 2 REMEDIATION GATE: 10 MANDATORY VERIFICATION CHECKS');
  console.log('========================================================================\n');

  const sessionId = 'test-session-gate-1001';

  // ────────────────────────────────────────────────────────────────────────────
  // Test 1: Providing children's ages does not erase destination
  // ────────────────────────────────────────────────────────────────────────────
  console.log('--- Check 1: Providing Children\'s Ages Does Not Erase Destination ---');
  let turn1 = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn_1',
    userMessage: 'We are planning a trip to Orlando for December 15 to 22.',
  });
  assert(turn1.context.destination?.value === 'Orlando', 'Turn 1 sets destination to Orlando');

  let turn2 = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn_2',
    userMessage: 'The kids are 4 and 9.',
    existingContext: turn1,
  });
  assert(turn2.context.destination?.value === 'Orlando', 'Turn 2 retains destination Orlando after providing children ages');
  assert(turn2.context.travelers?.value.children_count === 2, 'Children count is 2 (not 4)');
  assert(
    turn2.context.travelers?.value.children.length === 2 &&
    turn2.context.travelers?.value.children[0].age === 4 &&
    turn2.context.travelers?.value.children[1].age === 9,
    'Children ages [4, 9] parsed correctly'
  );

  // ────────────────────────────────────────────────────────────────────────────
  // Test 2: Total-stay budget remains unchanged after processing
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 2: Total-Stay Budget Semantics Preserved ---');
  let budgetTurn = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn_3',
    userMessage: 'Our total accommodation budget is $1,500.',
    existingContext: turn2,
  });
  assert(budgetTurn.context.budget?.value.amount === 1500, 'Original budget amount $1500 preserved');
  assert(budgetTurn.context.budget?.value.scope === 'total_stay', 'Budget scope is total_stay');
  assert(budgetTurn.context.budget?.value.calculated_per_night !== undefined, 'Derived calculated_per_night exists');

  const adaptedState = adaptContextToCanonicalState(budgetTurn);
  const budgetReq = Object.values(adaptedState.active_requirements).find(r => r.field === 'budget');
  assert(budgetReq !== undefined, 'Budget requirement exists in canonical state');
  assert(budgetReq?.value === 1500, 'Budget requirement value is 1500 (not overwritten with 214)');
  assert(budgetReq?.budget_metadata?.scope === 'TOTAL_STAY', 'Budget metadata scope is TOTAL_STAY');

  // ────────────────────────────────────────────────────────────────────────────
  // Test 3: Budget corrections update only the intended field
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 3: Budget Correction Updates Only Intended Field ---');
  let budgetCorrection = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn_4',
    userMessage: "Let's update the budget from $1,500 to $1,800.",
    existingContext: budgetTurn,
  });
  assert(budgetCorrection.context.budget?.value.amount === 1800, 'Budget updated to $1800');
  assert(budgetCorrection.context.budget?.value.scope === 'total_stay', 'Budget scope remains total_stay');
  assert(budgetCorrection.context.destination?.value === 'Orlando', 'Destination Orlando remains intact');
  assert(budgetCorrection.context.travelers?.value.children_count === 2, 'Travelers count remains intact');

  // ────────────────────────────────────────────────────────────────────────────
  // Test 4: Uncertain preferences are not upgraded to mandatory
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 4: Uncertain Preferences Retain Proper Modality ---');
  let tentativeKitchenTurn = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn_5',
    userMessage: 'We might need a full kitchen, but we are not sure yet.',
    existingContext: budgetCorrection,
  });
  const kitchenReq = tentativeKitchenTurn.requirements.find(r => r.field === 'kitchen');
  assert(kitchenReq?.classification === 'UNDECIDED', 'Tentative kitchen classified as UNDECIDED (not MUST_HAVE)');
  assert(kitchenReq?.status === 'NEEDS_CLARIFICATION', 'Tentative kitchen status is NEEDS_CLARIFICATION');

  // ────────────────────────────────────────────────────────────────────────────
  // Test 5: Removed requirements remain removed after reload
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 5: Requirement Removal & Tombstone Preservation Across Reload ---');
  // First add pool
  let poolTurn = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn_6',
    userMessage: 'We definitely need a swimming pool.',
    existingContext: tentativeKitchenTurn,
  });
  assert(poolTurn.requirements.some(r => r.field === 'pool' && r.status === 'CONFIRMED'), 'Pool added as active requirement');

  // Now remove pool
  let removePoolTurn = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn_7',
    userMessage: 'Actually, forget the pool.',
    existingContext: poolTurn,
  });
  const poolTombstone = removePoolTurn.requirements.find(r => r.field === 'pool');
  assert(poolTombstone?.status === 'REMOVED', 'Pool requirement transitioned to REMOVED tombstone');

  // Simulate Postgres persistence roundtrip
  const serialized = adaptContextToCanonicalState(removePoolTurn);
  const jsonRoundtrip = JSON.parse(JSON.stringify(serialized));
  const restoredContext = ensureCanonicalContext(jsonRoundtrip, sessionId);

  const restoredPool = restoredContext.requirements.find(r => r.field === 'pool');
  assert(restoredPool?.status === 'REMOVED', 'Removed pool remains REMOVED after JSON serialization roundtrip');

  // ────────────────────────────────────────────────────────────────────────────
  // Test 6: Context-recall requests do not trigger hotel retrieval
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 6: Context-Recall Requests Do Not Trigger Hotel Retrieval ---');
  const recallPhrases = [
    'What are our confirmed trip requirements so far?',
    'Summarize our trip requirements',
    'What are my requirements so far?',
    'Review requirements',
  ];
  for (const phrase of recallPhrases) {
    assert(isRequirementRecallRequest(phrase), `Phrase matches recall detector: "${phrase}"`);
  }

  const recallResult = await runHappyTravelerEngine('What are our confirmed trip requirements so far?', {
    canonicalState: serialized,
    sessionId,
  });
  assert(recallResult.responseType === 'REQUIREMENT_SUMMARY', 'Recall response type is REQUIREMENT_SUMMARY');
  assert(Array.isArray(recallResult.recommendedHotels) && recallResult.recommendedHotels.length === 0, 'Zero hotel candidates returned on recall');
  assert(recallResult.reply.includes('$1,800 total stay'), 'Summary accurately reflects total accommodation budget ($1,800 total stay)');

  // ────────────────────────────────────────────────────────────────────────────
  // Test 7: Pure context updates produce zero hotel candidate queries
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 7: Pure Context Updates Produce Zero Hotel Candidates ---');
  const contextUpdateTurn = await runHappyTravelerEngine(
    "I'm planning a family vacation to Orlando from December 15 to December 22. There will be two adults and two children, ages 4 and 9. Our total accommodation budget is $1,500. We need a full kitchen, free parking, and an in-suite washer and dryer. A swimming pool would be nice, but it's optional.",
    {
      sessionId,
      canonicalState: adaptContextToCanonicalState(turn1),
    }
  );
  assert(contextUpdateTurn.responseType === 'REQUIREMENT_SUMMARY', 'Context update returns REQUIREMENT_SUMMARY');
  assert(contextUpdateTurn.recommendedHotels.length === 0, 'Zero hotel candidates evaluated/returned on pure context input');
  assert(!contextUpdateTurn.reply.includes('Excluded because Failed criteria'), 'No premature hotel exclusion dump in reply');
  assert(contextUpdateTurn.reply.includes('Orlando'), 'Reply acknowledges Orlando destination');

  // ────────────────────────────────────────────────────────────────────────────
  // Test 8: Explicit search requests remain compatible with Phase 3 boundary
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 8: Explicit Search Requests Are Routed to Search Flow ---');
  const searchResult = await runHappyTravelerEngine(
    'Find matching hotels in Orlando',
    {
      sessionId,
      canonicalState: serialized,
    }
  );
  assert(
    searchResult.responseType === 'HOTEL_RECOMMENDATIONS' || searchResult.responseType === 'NO_MATCH',
    'Explicit search request routes to search execution flow'
  );

  // ────────────────────────────────────────────────────────────────────────────
  // Test 9: No catalog price can overwrite user-provided budget data
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 9: Catalog Prices Cannot Overwrite User Budget ---');
  // After search execution, verify user budget in canonical state was not modified by hotel rate ($350)
  const canonicalAfterSearch = searchResult.canonicalState;
  const budgetAfterSearch = Object.values(canonicalAfterSearch?.active_requirements || {}).find((r: any) => r.field === 'budget') as any;
  assert(budgetAfterSearch !== undefined, 'Budget requirement persists after search');
  assert(budgetAfterSearch?.value === 1800, 'User budget value ($1800) not overwritten by any catalog hotel price');
  assert(budgetAfterSearch?.budget_metadata?.scope === 'TOTAL_STAY', 'User budget scope (TOTAL_STAY) preserved');

  // ────────────────────────────────────────────────────────────────────────────
  // Test 10: Existing users and sessions remain compatible
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Check 10: Existing Legacy Sessions & Backward Compatibility ---');
  const legacyCanonicalState = {
    version: 3,
    session_id: 'legacy-session-999',
    active_requirements: {
      req_dest: {
        requirement_id: 'req_dest',
        field: 'destination',
        value: 'Miami',
        priority: 'MUST_HAVE',
        status: 'ACTIVE',
        provenance: 'EXPLICIT',
        confidence: 1.0,
      },
      req_budget: {
        requirement_id: 'req_budget',
        field: 'budget',
        value: 1200, // Legacy format: raw number without budget_metadata
        priority: 'MUST_HAVE',
        status: 'ACTIVE',
        provenance: 'EXPLICIT',
        confidence: 0.9,
      },
    },
    removed_requirements: {},
    lifecycle_events: [],
    clarifications: {},
    turn_count: 3,
    last_updated_at: new Date().toISOString(),
  };

  const adaptedLegacy = ensureCanonicalContext(legacyCanonicalState, 'legacy-session-999');
  assert(adaptedLegacy.context.destination?.value === 'Miami', 'Legacy destination "Miami" read cleanly');
  assert(adaptedLegacy.context.budget?.value.amount === 1200, 'Legacy budget $1200 read cleanly');
  assert(adaptedLegacy.state_version === 3, 'Legacy state version 3 preserved');

  console.log('\n========================================================================');
  console.log(`📊 REMEDIATION GATE SUMMARY: ${passedTests} / ${totalTests} Passed (${Math.round((passedTests / totalTests) * 100)}% SUCCESS)`);
  console.log('========================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runGateVerification().catch(err => {
  console.error('Fatal Test Error:', err);
  process.exit(1);
});
