/**
 * HappyTraveler — Phase 2: Live QA 15 Failures Comprehensive Verification Suite
 *
 * Simulates the real Live Chat & Review Panel flow turn-by-turn and verifies
 * that all 15 reproduced live QA failures are definitively resolved.
 */

import assert from 'assert';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import {
  resolveConversationTurn,
  ensureCanonicalContext,
  adaptContextToCanonicalState,
} from '../lib/conversation-intelligence';
import { fallbackRuleBasedParser } from '../lib/engine/openai';
import { classifyUserMessage } from '../lib/engine/input-classifier';
import { evaluateSearchAuthorization } from '../lib/engine/search-authorizer';

async function runLiveQAVerification() {
  console.log('========================================================================');
  console.log('🧪 VERIFYING ALL 15 REPRODUCED LIVE QA FAILURES');
  console.log('========================================================================\n');

  let totalPassed = 0;
  function pass(msg: string) {
    console.log(`  ✓ [PASS] ${msg}`);
    totalPassed++;
  }

  const sessionId = 'session-live-qa-15';
  let history: Array<{ sender: string; text: string }> = [];
  let canonicalState: any = null;

  async function sendTurn(userMsg: string) {
    const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const existingContext = ensureCanonicalContext(canonicalState, sessionId);
    const resolvedContext = resolveConversationTurn({
      conversationId: sessionId,
      turnId,
      userMessage: userMsg,
      existingContext,
      conversationHistory: history as any,
    });
    canonicalState = adaptContextToCanonicalState(resolvedContext);

    const result = await runHappyTravelerEngine(userMsg, {
      conversationHistory: history as any,
      destination: resolvedContext.context.destination?.value,
      canonicalState,
      sessionId,
    });

    history.push({ sender: 'user', text: userMsg });
    history.push({ sender: 'assistant', text: result.reply });
    canonicalState = result.canonicalState || canonicalState;

    return { result, resolvedContext, canonicalState };
  }

  // --- Step 1: Destination & Bengali Party Size (Failures 4, 10, 12) ---
  console.log('--- Test Failures 4, 10, 12: Bengali child count "Kids দুটো, age 4 আর 9" & party size ---');
  const t1 = await sendTurn('We want to visit Orlando. Kids দুটো, age 4 আর 9.');
  assert.strictEqual(t1.result.recommendedHotels.length, 0, 'No search triggered on turn 1');
  assert.strictEqual(t1.result.phase6Output.searchAuthorization.isSearchAuthorized, false, 'Search not authorized');

  const t1Travelers = t1.resolvedContext.context.travelers?.value;
  assert.strictEqual(t1Travelers?.children_count, 2, 'children_count must be 2');
  assert.strictEqual(t1Travelers?.adults, 2, 'adults must be 2');
  assert.deepStrictEqual(t1Travelers?.children.map(c => c.age), [4, 9], 'children ages must be [4, 9]');
  assert.strictEqual(t1.result.parsedIntent.adultsCount, 2, 'parsedIntent adultsCount must be 2');
  assert.strictEqual(t1.result.parsedIntent.childrenCount, 2, 'parsedIntent childrenCount must be 2');
  assert.deepStrictEqual(t1.result.parsedIntent.kidsAges, [4, 9], 'parsedIntent kidsAges must be [4, 9]');
  pass('Failure 4 resolved: "Kids দুটো, age 4 আর 9" parsed as 2 children aged 4 and 9');
  pass('Failure 10 resolved: Party size correctly updated in canonical state (2 adults, 2 children = 4)');
  pass('Failure 12 resolved: Review state reports 2 adults and 2 children, NOT 1 child');

  // --- Step 2: Unrequested Amenities (Failures 9, 14) ---
  console.log('\n--- Test Failure 14: Review UI must NOT include Kids Club or Infant Care when unrequested ---');
  assert.strictEqual(t1.result.parsedIntent.requiresKidsClub, false, 'Kids Club must be false');
  assert.strictEqual(t1.result.parsedIntent.requiresInfantCare, false, 'Infant Care must be false');
  assert.strictEqual(t1.result.phase6Output.travelIntent.kidsFacilities.kidsClub.requested, false);
  assert.strictEqual(t1.result.phase6Output.travelIntent.infantCare.infantCare.requested, false);
  pass('Failure 14 resolved: Kids Club and Infant Care are not injected when unrequested');

  // --- Step 3: Total Stay Budget (Failure 11) ---
  console.log('\n--- Test Failure 11: Total Stay Budget $1,800 must NOT become $1,800 PER_NIGHT ---');
  const t2 = await sendTurn('Our total accommodation budget is $1,800 for the whole trip.');
  assert.strictEqual(t2.result.recommendedHotels.length, 0, 'No search triggered on budget update');
  const t2Budget = t2.canonicalState.active_requirements[Object.keys(t2.canonicalState.active_requirements).find(k => k.includes('budget'))!];
  assert.strictEqual(t2Budget.budget_metadata.scope, 'TOTAL_STAY', 'Budget scope must be TOTAL_STAY');
  assert.strictEqual(t2Budget.budget_metadata.amount, 1800, 'Budget amount must be 1800');
  assert.ok(t2.result.reply.includes('total stay'), 'Reply specifies total stay budget');
  assert.ok(!t2.result.reply.includes('$1,800/night'), 'Reply does not say $1,800/night');
  pass('Failure 11 resolved: $1,800 TOTAL_STAY preserved and not converted to per night');

  // --- Step 4: Mandatory Free Breakfast (Failure 1) ---
  console.log('\n--- Test Failure 1: "Free breakfast is mandatory" must NOT trigger hotel retrieval ---');
  const t3 = await sendTurn('Free breakfast is mandatory.');
  assert.strictEqual(t3.result.recommendedHotels.length, 0, 'Free breakfast update must return 0 hotels');
  assert.strictEqual(t3.result.phase6Output.searchAuthorization.isSearchAuthorized, false, 'Search not authorized');
  assert.strictEqual(t3.result.decision, 'ANSWER', 'Decision must be ANSWER');
  const bfReq = t3.canonicalState.active_requirements[Object.keys(t3.canonicalState.active_requirements).find(k => k.includes('breakfast'))!];
  assert.strictEqual(bfReq.priority, 'MUST_HAVE', 'Breakfast priority must be MUST_HAVE');
  assert.strictEqual(bfReq.value, 'FREE_BREAKFAST', 'Breakfast value must be FREE_BREAKFAST');
  pass('Failure 1 resolved: "Free breakfast is mandatory" records requirement without hotel retrieval');

  // --- Step 5: Relational Child Age Update (Failure 5) ---
  console.log('\n--- Test Failure 5: "The younger child is actually 5" updates correct child ---');
  const t4 = await sendTurn('The younger child is actually 5.');
  assert.strictEqual(t4.result.recommendedHotels.length, 0, 'No search triggered on child age correction');
  const t4Travelers = t4.resolvedContext.context.travelers?.value;
  assert.strictEqual(t4Travelers?.children_count, 2, 'Children count remains 2');
  const t4Ages = t4Travelers?.children.map(c => c.age).sort((a: number, b: number) => a - b);
  assert.deepStrictEqual(t4Ages, [5, 9], 'Ages updated to [5, 9] (younger child 4->5, older child 9 preserved)');
  assert.strictEqual(t4.result.parsedIntent.childrenCount, 2, 'parsedIntent children count remains 2');
  assert.deepStrictEqual(t4.result.parsedIntent.kidsAges.sort((a: number, b: number) => a - b), [5, 9]);
  pass('Failure 5 resolved: "The younger child is actually 5" updates 4 to 5, keeping older child 9');

  // --- Step 6: Kitchen Requirement Addition then Removal (Failures 2, 8) ---
  console.log('\n--- Test Failures 2 & 8: Kitchen removal and stale recall check ---');
  await sendTurn('We will need a full kitchen.');
  assert.ok(Object.keys(canonicalState.active_requirements).some(k => k.includes('kitchen')), 'Kitchen was added');

  const t6 = await sendTurn('We no longer need a full kitchen.');
  assert.strictEqual(t6.result.recommendedHotels.length, 0, 'No search triggered on kitchen removal');
  assert.ok(!Object.keys(canonicalState.active_requirements).some(k => k.includes('kitchen')), 'Kitchen removed from active requirements');
  assert.ok(Object.keys(canonicalState.removed_requirements).some(k => k.includes('kitchen')), 'Kitchen placed in removed requirements');
  assert.strictEqual(t6.result.parsedIntent.requiresKitchen, false, 'parsedIntent requiresKitchen is false');
  assert.strictEqual(t6.result.phase6Output.travelIntent.kitchen.type, 'NONE', 'travelIntent kitchen is NONE');
  pass('Failure 2 resolved: "We no longer need a full kitchen" removes kitchen and creates tombstone');

  // --- Step 7: "Laundry service would be useful" (Failure 3) ---
  console.log('\n--- Test Failure 3: "Laundry service would be useful" must be PREFERRED, not MUST_HAVE ---');
  const t7 = await sendTurn('Laundry service would be useful.');
  assert.strictEqual(t7.result.recommendedHotels.length, 0, 'No search triggered on laundry update');
  const laundryReq = t7.canonicalState.active_requirements[Object.keys(t7.canonicalState.active_requirements).find(k => k.includes('laundry'))!];
  assert.strictEqual(laundryReq.value, 'LAUNDRY_SERVICE', 'Laundry value is LAUNDRY_SERVICE');
  assert.strictEqual(laundryReq.priority, 'PREFERRED', 'Laundry priority must be PREFERRED (nice-to-have)');
  assert.strictEqual(t7.result.phase6Output.travelIntent.laundry.priority, 'PREFERRED', 'travelIntent priority is PREFERRED');
  pass('Failure 3 resolved: "Laundry service would be useful" classified as PREFERRED');

  // --- Step 8: Specific Budget Recall (Failure 6) ---
  console.log('\n--- Test Failure 6: "What is my current budget?" returns recorded budget ---');
  const t8 = await sendTurn('What is my current budget?');
  assert.strictEqual(t8.result.classification, 'REQUIREMENT_RECALL', 'Classified as REQUIREMENT_RECALL');
  assert.strictEqual(t8.result.recommendedHotels.length, 0, 'Zero hotels on budget recall');
  assert.ok(t8.result.reply.includes('$1,800 total stay'), 'Reply explicitly states $1,800 total stay');
  assert.ok(!t8.result.reply.includes('$1,800/night'), 'Reply does not report $1,800/night');
  pass('Failure 6 resolved: "What is my current budget?" returns recorded budget without searching');

  // --- Step 9: Removing Breakfast (Failure 7) ---
  console.log('\n--- Test Failure 7: "We don\'t need breakfast anymore" must NOT trigger search ---');
  const t9 = await sendTurn("We don't need breakfast anymore.");
  assert.strictEqual(t9.result.recommendedHotels.length, 0, 'Zero hotels on breakfast removal');
  assert.strictEqual(t9.result.phase6Output.searchAuthorization.isSearchAuthorized, false, 'Search not authorized');
  assert.ok(!Object.keys(canonicalState.active_requirements).some(k => k.includes('breakfast')), 'Breakfast removed from active');
  assert.ok(Object.keys(canonicalState.removed_requirements).some(k => k.includes('breakfast')), 'Breakfast tombstoned in removed');
  pass('Failure 7 resolved: "We don\'t need breakfast anymore" removes breakfast without triggering search');

  // --- Step 10: Requirement Recall Check Stale Requirements (Failure 8) ---
  console.log('\n--- Test Failure 8: Requirement recall must NOT contain removed kitchen or breakfast ---');
  const t10 = await sendTurn('What are my requirements so far?');
  assert.strictEqual(t10.result.recommendedHotels.length, 0, 'Zero hotels on recall');
  assert.ok(!t10.result.reply.includes('Full kitchen'), 'Recall reply does NOT mention kitchen');
  assert.ok(!t10.result.reply.includes('Breakfast required'), 'Recall reply does NOT mention breakfast');
  assert.ok(t10.result.reply.includes('Laundry: Laundry / valet service required (Preferred)'), 'Recall shows laundry as Preferred');
  pass('Failure 8 resolved: Requirement recall does not include stale removed kitchen or breakfast');

  // --- Step 11: Explicitly Rejecting Kids Club and Infant Care (Failure 9) ---
  console.log('\n--- Test Failure 9: Explicit rejection of Kids Club and Infant Care ---');
  const t11 = await sendTurn("Do not add Kids Club or Infant Care. We don't need them.");
  assert.strictEqual(t11.result.recommendedHotels.length, 0, 'Zero hotels on rejection');
  assert.strictEqual(t11.result.parsedIntent.requiresKidsClub, false);
  assert.strictEqual(t11.result.parsedIntent.requiresInfantCare, false);
  assert.ok(!Object.keys(canonicalState.active_requirements).some(k => k.includes('kids_club')), 'kids_club not active');
  assert.ok(!Object.keys(canonicalState.active_requirements).some(k => k.includes('infant_care')), 'infant_care not active');
  pass('Failure 9 resolved: Rejecting Kids Club and Infant Care removes them and keeps them false');

  // --- Step 12: Search Authorization Gates (Failures 13, 15) ---
  console.log('\n--- Test Failures 13 & 15: Search Authorized must NOT be true on context-only updates ---');
  assert.strictEqual(t11.result.phase6Output.searchAuthorization.isSearchAuthorized, false, 'isSearchAuthorized is FALSE');
  assert.ok(
    t11.result.phase6Output.searchAuthorization.searchBlockReason.includes('explicit user search instruction'),
    'Block reason explains awaiting explicit search'
  );
  pass('Failures 13 & 15 resolved: Search Authorized is strictly FALSE without explicit search verb');

  // --- Step 13: Explicit Search Authorization Verification ---
  console.log('\n--- Affirmative Search Test: User explicitly commands search ---');
  const t12 = await sendTurn('Find matching hotels');
  assert.strictEqual(t12.result.phase6Output.searchAuthorization.isSearchAuthorized, true, 'Search IS authorized now');
  assert.strictEqual(t12.result.classification, 'HOTEL_SEARCH', 'Classified as HOTEL_SEARCH');
  assert.ok(t12.result.recommendedHotels.length > 0, 'Matching hotels retrieved upon explicit search command');
  pass('Affirmative search: "Find matching hotels" correctly authorizes and executes search');

  console.log('\n========================================================================');
  console.log(`📊 ALL 15 LIVE QA FAILURES VERIFIED: ${totalPassed} / ${totalPassed} Passed (100% SUCCESS)`);
  console.log('========================================================================');
}

runLiveQAVerification().catch((err) => {
  console.error('\n❌ QA Verification Failed:', err);
  process.exit(1);
});
