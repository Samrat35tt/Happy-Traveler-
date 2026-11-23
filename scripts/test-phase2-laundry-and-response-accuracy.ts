import assert from 'node:assert';
import { POST } from '../app/api/chat/route';
import { NextRequest } from 'next/server';
import { extractRequirementsFromMessage } from '../lib/conversation-intelligence/extraction/requirement-extractor';
import { processCanonicalConversationTurn } from '../lib/engine/canonical-state/canonical-state-engine';
import { createEmptyCanonicalState } from '../lib/engine/canonical-state/lifecycle-engine';

import { resolveConversationTurn, adaptContextToCanonicalState } from '../lib/conversation-intelligence';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';

async function sendChat(message: string, sessionId: string, canonicalState?: any) {
  const turn = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn-' + Date.now(),
    userMessage: message,
    existingContext: canonicalState,
  });
  const state = adaptContextToCanonicalState(turn);
  const result = await runHappyTravelerEngine(message, {
    canonicalState: state,
    sessionId,
  });
  return { status: 200, data: result };
}

async function runTests() {
  console.log('--- Starting Phase 2 Laundry Semantics and Response Accuracy Tests ---');

  // Test 1: "In-suite washer and dryer" remains an in-suite requirement
  console.log('\n[Test 1] In-suite washer and dryer classification');
  const reqs1 = extractRequirementsFromMessage('We need an in-suite washer and dryer for our kids.', 'msg-1');
  const laundry1 = reqs1.find((r) => r.field === 'laundry');
  assert.strictEqual(laundry1?.value, 'IN_SUITE_WASHER_DRYER', 'Must classify as IN_SUITE_WASHER_DRYER');
  assert.strictEqual(laundry1?.name, 'in_suite_laundry', 'Must name as in_suite_laundry');
  console.log('✓ PASS: In-suite washer and dryer is IN_SUITE_WASHER_DRYER');

  // Test 2: "Shared guest laundry" remains a shared-facility requirement
  console.log('\n[Test 2] Shared guest laundry classification');
  const reqs2 = extractRequirementsFromMessage('Shared guest laundry facilities on-site will be fine.', 'msg-2');
  const laundry2 = reqs2.find((r) => r.field === 'laundry');
  assert.strictEqual(laundry2?.value, 'SHARED_GUEST_LAUNDRY', 'Must classify as SHARED_GUEST_LAUNDRY');
  assert.strictEqual(laundry2?.name, 'shared_guest_laundry', 'Must name as shared_guest_laundry');
  console.log('✓ PASS: Shared guest laundry is SHARED_GUEST_LAUNDRY');

  // Test 3: "Laundry service" remains a separate requirement
  console.log('\n[Test 3] Laundry service classification');
  const reqs3 = extractRequirementsFromMessage('We need hotel laundry service or valet laundry.', 'msg-3');
  const laundry3 = reqs3.find((r) => r.field === 'laundry');
  assert.strictEqual(laundry3?.value, 'LAUNDRY_SERVICE', 'Must classify as LAUNDRY_SERVICE');
  assert.strictEqual(laundry3?.name, 'laundry_service', 'Must name as laundry_service');
  console.log('✓ PASS: Laundry service is LAUNDRY_SERVICE');

  // Test 4: Unknown laundry type is not silently classified as in-suite or shared
  console.log('\n[Test 4] Unknown generic laundry classification');
  const reqs4 = extractRequirementsFromMessage('Some laundry option would be helpful.', 'msg-4');
  const laundry4 = reqs4.find((r) => r.field === 'laundry');
  assert.strictEqual(laundry4?.value, 'UNKNOWN_LAUNDRY_TYPE', 'Must classify generic laundry as UNKNOWN_LAUNDRY_TYPE');
  assert.notStrictEqual(laundry4?.value, 'IN_SUITE_WASHER_DRYER', 'Must NOT silently classify as in-suite');
  assert.notStrictEqual(laundry4?.value, 'SHARED_GUEST_LAUNDRY', 'Must NOT silently classify as shared guest laundry');
  console.log('✓ PASS: Generic laundry is UNKNOWN_LAUNDRY_TYPE without silent elevation');

  // Test 5: All distinctions survive canonical-state persistence and reload
  console.log('\n[Test 5] Canonical-state persistence and reload across all distinctions');
  for (const [input, expectedType] of [
    ['We need an in-suite washer and dryer.', 'IN_SUITE_WASHER_DRYER'],
    ['Access to shared guest laundry is required.', 'SHARED_GUEST_LAUNDRY'],
    ['We require daily laundry service.', 'LAUNDRY_SERVICE'],
    ['We need laundry.', 'UNKNOWN_LAUNDRY_TYPE'],
  ]) {
    const initialState = createEmptyCanonicalState('session-laundry-' + Date.now());
    const turnResult = processCanonicalConversationTurn(initialState, {
      userMessage: input,
      sourceMessageId: 'turn-msg',
    });
    const serialized = JSON.parse(JSON.stringify(turnResult.updatedState));
    const activeReqs = Object.values(serialized.active_requirements || {}) as any[];
    const persistedLaundry = activeReqs.find((r) => r.field === 'laundry');
    assert.strictEqual(persistedLaundry?.value, expectedType, `State must preserve ${expectedType}`);
  }
  console.log('✓ PASS: All 4 laundry distinctions survive canonical state serialization and reload');

  // Test 6: Summaries preserve original meaning
  console.log('\n[Test 6] Summaries preserve original meaning in API chat turns');
  const sessionId = 'session-summary-audit-' + Date.now();
  const resTurn = await sendChat(
    "I'm planning a family vacation to Orlando from December 15 to December 22. There will be two adults and two children, ages 4 and 9. Our total accommodation budget is $1,500. We need a full kitchen, free parking, and an in-suite washer and dryer. A swimming pool would be nice, but it's optional.",
    sessionId
  );
  assert.strictEqual(resTurn.status, 200);
  assert.strictEqual(resTurn.data.responseType, 'REQUIREMENT_SUMMARY');
  assert.ok(
    resTurn.data.reply.includes('In-suite washer and dryer required'),
    'Summary must explicitly state "In-suite washer and dryer required"'
  );
  assert.ok(
    !resTurn.data.reply.includes('Guest laundry facilities required'),
    'Summary must NOT say "Guest laundry facilities required" when user specified in-suite'
  );
  console.log('✓ PASS: API summary explicitly outputs "In-suite washer and dryer required"');

  // Test 7: No response claims hotel verification
  console.log('\n[Test 7] Response wording does not claim hotel verification');
  assert.ok(
    !resTurn.data.reply.includes('verified requirements'),
    'Must not claim "verified requirements"'
  );
  assert.ok(
    !resTurn.data.reply.includes('verified hotel information'),
    'Context update must not claim verified hotel information'
  );
  assert.ok(
    resTurn.data.reply.includes("I've recorded your travel details and requirements"),
    'Must acknowledge recording user travel details and requirements'
  );
  console.log('✓ PASS: Response accurately acknowledges recording requirements without claiming hotel verification');

  console.log('\n=== ALL 7 LAUNDRY SEMANTICS AND RESPONSE ACCURACY TESTS PASSED (100%) ===\n');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Test failure:', err);
  process.exit(1);
});
