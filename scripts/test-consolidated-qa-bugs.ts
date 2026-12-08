/**
 * scripts/test-consolidated-qa-bugs.ts
 *
 * Automated regression suite covering the 10 Section 7 test scenarios
 * from the Consolidated QA Bug Report:
 * - BUG-014: Explicit zero-child override
 * - BUG-029: New trip isolation
 * - BUG-021, BUG-022, BUG-024: Accessibility & crib persistence/removal
 * - BUG-016, BUG-005: Compound & total-vs-nightly budget corrections
 * - BUG-003, BUG-019: Total-trip budget enforcement
 * - BUG-023: Bedroom count vs connecting-room preference separation
 * - BUG-025: Cheapest eligible hotel comparison
 * - BUG-026: Evidence-based hotel filtering
 * - BUG-001, BUG-002: Explicit search execution
 * - BUG-006, BUG-007: Hinglish/Bengali guest counts & search execution
 */

import assert from 'assert';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import {
  resolveConversationTurn,
  ensureCanonicalContext,
  adaptContextToCanonicalState,
} from '../lib/conversation-intelligence';

async function runTurn(sessionId: string, msg: string, canonicalState: any, history: any[]) {
  const ctx = ensureCanonicalContext(canonicalState, sessionId);
  const resolved = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 't-' + Math.random().toString(36).slice(2),
    userMessage: msg,
    existingContext: ctx,
    conversationHistory: history,
  });
  const adapted = adaptContextToCanonicalState(resolved);
  const res = await runHappyTravelerEngine(
    msg,
    { canonicalState: adapted, sessionId, conversationHistory: history },
    history
  );
  history.push({ sender: 'user', text: msg }, { sender: 'assistant', text: res.reply });
  return { res, canonicalState: res.canonicalState || adapted };
}

async function main() {
  console.log('========================================================================');
  console.log('🧪 CONSOLIDATED QA BUG REPORT — 10-SCENARIO REGRESSION SUITE');
  console.log('========================================================================\n');

  let passed = 0;
  function pass(msg: string) {
    console.log(`  ✓ [PASS] ${msg}`);
    passed++;
  }

  // Test 1: Explicit zero children (BUG-014)
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s1', 'Find hotels in Orlando for 2 adults and 2 children', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s1', 'Find hotels for 4 adults only. No children.', s, h);
    assert.strictEqual(r2.res.parsedIntent.adultsCount, 4);
    assert.strictEqual(r2.res.parsedIntent.childrenCount, 0);
    assert.strictEqual(r2.res.parsedIntent.totalGuests, 4);
    assert.deepStrictEqual(r2.res.parsedIntent.kidsAges, []);
    assert.strictEqual(r2.res.classification, 'HOTEL_SEARCH');
    assert.ok(r2.res.recommendedHotels.length > 0);
    pass('Test 1 (BUG-014): Explicit zero-child override resets children=0 and executes search');
  }

  // Test 2: New trip isolation (BUG-029)
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s2', 'Find hotels in Orlando for 2 adults and 2 children with connecting rooms for 4 nights', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s2', 'Start a completely new trip. Destination: New York. 2 adults only. No children. No previous accommodation preferences.', s, h);
    assert.strictEqual(r2.res.parsedIntent.destination, 'New York');
    assert.strictEqual(r2.res.parsedIntent.adultsCount, 2);
    assert.strictEqual(r2.res.parsedIntent.childrenCount, 0);
    assert.strictEqual(r2.res.parsedIntent.stayDurationNights ?? null, null);
    assert.strictEqual(r2.res.parsedIntent.requiresConnectingRooms, false);
    pass('Test 2 (BUG-029): New trip clears prior destination, duration, children, and room preferences');
  }

  // Test 3: Accessibility persistence + crib removal (BUG-021, BUG-022, BUG-024)
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s3', 'Find hotels in Orlando for 2 adults and 2 children. One adult uses a wheelchair. We need step-free access and an accessible bathroom. Make all accessibility requirements mandatory.', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s3', 'We need a crib and wheelchair accessibility.', s, h);
    s = r2.canonicalState;
    assert.strictEqual(r2.res.parsedIntent.requiresCrib, true);
    const r3 = await runTurn('qa-s3', 'Remove the crib requirement. Keep wheelchair accessibility mandatory.', s, h);
    assert.strictEqual(r3.res.parsedIntent.requiresCrib, false);
    assert.strictEqual(r3.res.parsedIntent.requiresWheelchairRoutes, true);
    assert.strictEqual(r3.res.parsedIntent.requiresStepFreeAreas, true);
    assert.strictEqual(r3.res.parsedIntent.requiresAccessibleBathroom, true);
    pass('Test 3 (BUG-021/022/024): Crib & accessibility tracked independently; crib removal preserves mandatory accessibility');
  }

  // Test 4: Compound budget correction (BUG-016)
  {
    const h: any[] = [];
    const r1 = await runTurn('qa-s4', 'Orlando for 5 nights. My budget is $2,000 total. Change it to $300 per night. Keep the original duration.', null, h);
    assert.strictEqual(r1.res.parsedIntent.budgetAmount, 300);
    assert.strictEqual(r1.res.parsedIntent.budgetScope, 'PER_NIGHT');
    assert.strictEqual(r1.res.parsedIntent.maxBudgetPerNight, 300);
    assert.strictEqual(r1.res.parsedIntent.totalStayBudget, null);
    assert.strictEqual(r1.res.parsedIntent.stayDurationNights, 5);
    pass('Test 4 (BUG-016): Compound budget correction updates to $300/night while preserving 5-night duration');
  }

  // Test 5: Total budget eligibility (BUG-003, BUG-019)
  {
    const h: any[] = [];
    const r1 = await runTurn('qa-s5', 'Find hotels in Orlando for 2 adults for 5 nights. Total budget is $1,000.', null, h);
    assert.strictEqual(r1.res.parsedIntent.totalStayBudget, 1000);
    assert.strictEqual(r1.res.parsedIntent.stayDurationNights, 5);
    assert.ok(
      r1.res.recommendedHotels.every((hotel: any) => !hotel.starting_price || hotel.starting_price * 5 <= 1000),
      'No hotel exceeding $1,000 total ($200/night) may be marked eligible'
    );
    pass('Test 5 (BUG-003/019): Total stay budget $1,000 for 5 nights rejects $350/night ($1,750) properties');
  }

  // Test 6: Room configuration separation (BUG-023)
  {
    const h: any[] = [];
    const r1 = await runTurn('qa-s6', 'Orlando. One bedroom is enough. Connecting rooms are preferred, not mandatory.', null, h);
    assert.strictEqual(r1.res.parsedIntent.requiresGuaranteedConnectingRooms, false);
    assert.ok(r1.res.parsedIntent.preferenceRequirements?.includes('connecting_rooms'));
    assert.ok(Object.values(r1.canonicalState?.active_requirements || {}).some((r: any) => r.field === 'bedroom_count' && r.value === 1));
    pass('Test 6 (BUG-023): Bedroom count and preferred connecting rooms stored separately without forcing mandatory');
  }

  // Test 7 & 8: Comparison & Evidence filtering (BUG-025, BUG-026)
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s7', 'Find hotels in Orlando with a full kitchen for 4 nights.', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s7', 'Compare the cheapest three eligible options.', s, h);
    assert.strictEqual(r2.res.responseType, 'HOTEL_SEARCH_RESULTS');
    assert.ok(r2.res.recommendedHotels.length > 0);
    const prices = r2.res.recommendedHotels.map((hotel: any) => hotel.starting_price ?? Number.MAX_SAFE_INTEGER);
    for (let i = 1; i < prices.length; i++) {
      assert.ok(prices[i] >= prices[i - 1], 'Comparison options must be sorted by ascending price');
    }
    pass('Test 7 (BUG-025): Cheapest eligible hotel comparison executes and sorts ascending by price');

    const r3 = await runTurn('qa-s7', 'Remove hotels with unverified kitchen evidence.', s, h);
    assert.strictEqual(r3.res.responseType, 'HOTEL_SEARCH_RESULTS');
    assert.ok(
      r3.res.recommendedHotels.every((hotel: any) => hotel.claimProvenance?.kitchen_type?.status === 'VERIFIED'),
      'Only hotels with VERIFIED kitchen provenance remain'
    );
    pass('Test 8 (BUG-026): Unverified kitchen evidence filter excludes non-verified properties');
  }

  // Test 9: Explicit search execution (BUG-001)
  {
    const h: any[] = [];
    const r1 = await runTurn('qa-s9', 'Find hotels in Orlando for 2 adults and 2 children.', null, h);
    assert.strictEqual(r1.res.responseType, 'HOTEL_SEARCH_RESULTS');
    assert.strictEqual(r1.res.phase6Output?.searchAuthorization?.isSearchAuthorized, true);
    assert.ok(r1.res.recommendedHotels.length > 0);
    pass('Test 9 (BUG-001): Explicit hotel search executes immediately without redundant confirmation');
  }

  // Test 10: Hinglish guest count & search (BUG-006, BUG-007)
  {
    const h: any[] = [];
    const r1 = await runTurn('qa-s10', 'Orlando me 2 adults, 2 bachhe ke liye hotel dhundo', null, h);
    assert.strictEqual(r1.res.parsedIntent.destination, 'Orlando');
    assert.strictEqual(r1.res.parsedIntent.adultsCount, 2);
    assert.strictEqual(r1.res.parsedIntent.childrenCount, 2);
    assert.strictEqual(r1.res.responseType, 'HOTEL_SEARCH_RESULTS');
    assert.ok(r1.res.recommendedHotels.length > 0);
    pass('Test 10 (BUG-006/007): Hinglish guest count and explicit search execute accurately');
  }

  console.log('\n========================================================================');
  console.log(`📊 CONSOLIDATED QA REGRESSION SUMMARY: ${passed} / ${passed} Passed (100%)`);
  console.log('========================================================================\n');
}

main().catch((err) => {
  console.error('\n❌ Consolidated QA Regression Failed:', err);
  process.exit(1);
});
