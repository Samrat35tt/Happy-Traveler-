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
import { evaluateMandatoryRequirements } from '../lib/engine/rag-engine';
import {
  resolveConversationTurn,
  ensureCanonicalContext,
  adaptContextToCanonicalState,
} from '../lib/conversation-intelligence';
import { validateMeaningAndCompleteness } from '../lib/engine/canonical-state/meaning-validator';
import { detectAmbiguityAndContradictions } from '../lib/engine/canonical-state/ambiguity-detector';
import { evaluateExecutionPermission } from '../lib/engine/canonical-state/execution-permission';
import { evaluateConversationProgress } from '../lib/engine/canonical-state/progress-intelligence';
import { detectConversationLoops, buildExecutionSignature } from '../lib/engine/canonical-state/loop-detector';
import { buildLoopRecoveryPlan } from '../lib/engine/canonical-state/recovery-manager';
import { evaluateOperationReadiness } from '../lib/engine/canonical-state/readiness-evaluator';
import { createEmptyCanonicalState } from '../lib/engine/canonical-state/lifecycle-engine';
import { buildSpecialistExecutionPlan } from '../lib/engine/canonical-state/execution-planner';
import { validateSpecialistResults } from '../lib/engine/canonical-state/result-validator';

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

  // Test 11: BUG-038 Multi-turn New-Trip Reset + Subsequent Search with Saved Profile
  {
    const h: any[] = [];
    let s: any = null;
    const savedProfile = {
      familyMembers: [
        { id: 'f1', name: 'Partner', relationship: 'partner', age: 34 },
        { id: 'f2', name: 'Kid1', relationship: 'child', age: 5 },
      ],
      userPreferences: {
        kitchenPreference: 'full_kitchen',
        laundryPreference: 'in_suite',
        prefLevels: { kitchen: 'MANDATORY', laundry: 'MANDATORY' },
      },
    };
    const r1 = await runTurn('qa-s11', 'Orlando for 4 nights with a full kitchen, pool, connecting rooms, and total budget $1,800', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s11', 'Start a completely new trip. Destination: New York. 2 adults only. No children. No previous accommodation preferences.', s, h);
    s = r2.canonicalState;
    assert.strictEqual(s.suppress_saved_profile, true, 'suppress_saved_profile must be persisted on canonical state');

    // Now simulate Turn 3: subsequent search with savedProfile still passed from DB/client
    const ctx3 = ensureCanonicalContext(s, 'qa-s11');
    const resolved3 = resolveConversationTurn({
      conversationId: 'qa-s11',
      turnId: 't-subseq-ny',
      userMessage: 'Find matching hotels in New York',
      existingContext: ctx3,
      conversationHistory: h,
    });
    const adapted3 = adaptContextToCanonicalState(resolved3);
    const r3 = await runHappyTravelerEngine(
      'Find matching hotels in New York',
      { ...savedProfile, canonicalState: adapted3, sessionId: 'qa-s11', conversationHistory: h },
      h
    );
    assert.strictEqual(r3.parsedIntent.destination, 'New York');
    assert.strictEqual(r3.parsedIntent.adultsCount, 2);
    assert.strictEqual(r3.parsedIntent.childrenCount, 0);
    assert.strictEqual(Boolean(r3.parsedIntent.requiresKitchen), false, 'Old/saved kitchen must NOT leak into subsequent search');
    assert.strictEqual(Boolean(r3.parsedIntent.requiresInSuiteLaundry), false, 'Old/saved laundry must NOT leak into subsequent search');
    assert.strictEqual(Boolean(r3.parsedIntent.requiresConnectingRooms), false, 'Old connecting rooms must NOT leak');
    pass('Test 11 (BUG-038): Subsequent search after new-trip reset keeps kitchen/laundry/connecting rooms cleared');
  }

  // Test 12: BUG-022, BUG-039, BUG-040 Accessibility + Crib Summary + No-Match Explanation
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s12', 'Orlando for 2 adults and 2 children. One adult uses a wheelchair. We need step-free access and an accessible bathroom. Make all accessibility requirements mandatory.', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s12', 'We need a crib.', s, h);
    s = r2.canonicalState;
    const r3 = await runTurn('qa-s12', 'Remove the crib requirement. What are my requirements so far?', s, h);
    s = r3.canonicalState;
    assert.ok(r3.res.reply.includes('Wheelchair Accessibility: Required (Mandatory)'), 'Summary must display wheelchair accessibility');
    assert.ok(r3.res.reply.includes('Step-Free Access: Required (Mandatory)'), 'Summary must display step-free access');
    assert.ok(r3.res.reply.includes('Accessible Bathroom: Required (Mandatory)'), 'Summary must display accessible bathroom');
    assert.ok(r3.res.reply.includes('Removed:') && /\bcrib\b/i.test(r3.res.reply), 'Summary must reflect removed crib');

    const r4 = await runTurn('qa-s12', 'Find matching hotels in Orlando', s, h);
    const blockers = r4.res.noMatchDetails?.unmetRequirements || [];
    assert.ok(
      blockers.some((b: string) => /wheelchair/i.test(b)) &&
      blockers.some((b: string) => /step-free/i.test(b)) &&
      blockers.some((b: string) => /accessible bathroom/i.test(b)),
      `No-match blockers must reflect all mandatory accessibility requirements: ${JSON.stringify(blockers)}`
    );
    assert.ok(
      !blockers.some((b: string) => /kitchen|washer|dryer/i.test(b)),
      'No-match blockers must NOT include unrequested kitchen or laundry'
    );
    pass('Test 12 (BUG-022/039/040): Requirement summary & no-match blockers accurately reflect mandatory accessibility after crib removal');
  }

  // Test 13: BUG-022 Plural "accessible bathrooms" + crib-only removal + no unrequested elevator/accessible_room
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s13', 'Find hotels in Orlando for 2 adults and 2 children. Wheelchair accessibility, step-free public access, and accessible bathrooms are mandatory requirements. Please do not treat unverified accessibility features as confirmed.', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s13', 'We also need a crib for our youngest child. Add that as a mandatory requirement.', s, h);
    s = r2.canonicalState;
    const r3 = await runTurn('qa-s13', 'Remove the crib requirement. Keep wheelchair accessibility, step-free public access, and accessible bathrooms mandatory. Show me the updated requirements summary.', s, h);
    s = r3.canonicalState;
    assert.ok(r3.res.reply.includes('Wheelchair Accessibility: Required (Mandatory)'), 'Wheelchair must persist in summary');
    assert.ok(r3.res.reply.includes('Step-Free Access: Required (Mandatory)'), 'Step-free must persist in summary');
    assert.ok(r3.res.reply.includes('Accessible Bathroom: Required (Mandatory)'), 'Plural accessible bathrooms must persist in summary');
    assert.ok(!r3.res.reply.includes('infant care'), 'Removing crib must not inject phantom removed infant care');
    assert.strictEqual(Boolean(r3.res.parsedIntent.requiresElevatorAccess), false, 'Unrequested elevator must remain false');
    assert.strictEqual(Boolean(r3.res.parsedIntent.requiresAccessibleRoom), false, 'Unrequested accessible room must remain false');
    pass('Test 13 (BUG-022): Plural accessible bathrooms persists after crib removal with zero phantom blockers');
  }

  // Test 14: BUG-039 Persistent explicit kitchen/laundry exclusion across next search turn + propertyBlockers
  {
    const h: any[] = [];
    const savedProfile = {
      userPreferences: {
        kitchenPreference: 'full_kitchen',
        laundryPreference: 'in_suite',
        prefLevels: { kitchen: 'MANDATORY', laundry: 'MANDATORY' },
      },
    };
    const ctx1 = ensureCanonicalContext(null, 'qa-s14');
    const msg1 = 'Find hotels in Orlando for 2 adults. Wheelchair-accessible routes, step-free public areas, and accessible bathrooms are mandatory. I have no kitchen, laundry, or other accommodation requirements.';
    const res1 = resolveConversationTurn({ conversationId: 'qa-s14', turnId: 't1', userMessage: msg1, existingContext: ctx1, conversationHistory: h });
    const ad1 = adaptContextToCanonicalState(res1);
    const out1 = await runHappyTravelerEngine(msg1, { ...savedProfile, canonicalState: ad1, sessionId: 'qa-s14', conversationHistory: h }, h);
    h.push({ sender: 'user', text: msg1 }, { sender: 'assistant', text: out1.reply });
    const s1 = out1.canonicalState || ad1;
    assert.strictEqual(s1.suppress_saved_profile, true, 'Explicit accommodation exclusion must persist suppress_saved_profile');

    // Subsequent search turn with savedProfile still passed in
    const msg2 = 'Search only hotels with verified evidence for all three mandatory accessibility requirements. Do not include properties with unknown or unverified accessibility features.';
    const ctx2 = ensureCanonicalContext(s1, 'qa-s14');
    const res2 = resolveConversationTurn({ conversationId: 'qa-s14', turnId: 't2', userMessage: msg2, existingContext: ctx2, conversationHistory: h });
    const ad2 = adaptContextToCanonicalState(res2);
    const out2 = await runHappyTravelerEngine(msg2, { ...savedProfile, canonicalState: ad2, sessionId: 'qa-s14', conversationHistory: h }, h);
    const blockers2 = out2.noMatchDetails?.unmetRequirements || [];
    assert.strictEqual(Boolean(out2.parsedIntent.requiresKitchen), false, 'Kitchen must stay false on subsequent turn');
    assert.strictEqual(Boolean(out2.parsedIntent.requiresInSuiteLaundry), false, 'Laundry must stay false on subsequent turn');
    assert.strictEqual(Boolean(out2.parsedIntent.requiresElevatorAccess), false, 'Unrequested elevator must stay false');
    assert.strictEqual(Boolean(out2.parsedIntent.requiresAccessibleRoom), false, 'Unrequested accessible room must stay false');
    assert.ok(!blockers2.some((b: string) => /kitchen|washer|dryer|elevator|accessible room/i.test(b)), `Blockers must not contain excluded/unrequested items: ${JSON.stringify(blockers2)}`);
    assert.ok(Array.isArray(out2.noMatchDetails?.propertyBlockers) && out2.noMatchDetails!.propertyBlockers!.length > 0, 'Property-specific blockers must be populated');
    pass('Test 14 (BUG-039): Explicit kitchen/laundry exclusion persists across next search turn with property-specific blockers');
  }

  // Test 15: Partial unknown accessibility evidence (1 verified, 2 unknown)
  {
    const partialHotel: any = {
      id: 'HT-ACC-PARTIAL',
      name: 'Partial Accessibility Hotel',
      destination: 'Orlando, FL',
      location: 'Orlando, FL',
      category: 'Hotel',
      status: 'Active',
      starting_price: 250,
      currency: 'USD',
      room_setup: 'Suite sleeps 4 guests',
      accessibility: 'Step-free public areas and level main entrance throughout lobby',
    };
    const accIntent: any = {
      destination: 'Orlando, FL',
      kidsAges: [],
      adultsCount: 2,
      childrenCount: 0,
      totalGuests: 2,
      minRoomCapacity: 2,
      hasMandatoryCapacity: true,
      requiresWheelchairRoutes: true,
      requiresStepFreeAreas: true,
      requiresStepFreeAccess: true,
      requiresAccessibleBathroom: true,
      mandatoryRequirements: ['occupancy', 'wheelchair_routes', 'step_free', 'accessible_bathroom'],
      keyAmenities: [],
      summaryOfIntent: 'Accessibility test',
    };
    const ev = evaluateMandatoryRequirements(partialHotel, accIntent);
    assert.strictEqual(ev.overallQualified, false, 'Hotel with 2 unknown mandatory accessibility features must be NOT ELIGIBLE');
    assert.strictEqual(ev.stepFreeStatus, 'PASS', 'Verified step-free access must PASS');
    assert.strictEqual(ev.accessibleBathroomStatus, 'UNKNOWN', 'Unverified accessible bathroom must be UNKNOWN');
    assert.ok(!ev.requirementsUnknown.some((u: string) => /step-free/i.test(u)), 'Verified step-free must NOT be listed as unknown');
    assert.ok(ev.requirementsUnknown.some((u: string) => /accessible bathroom/i.test(u)), 'Unknown accessible bathroom must be listed as unknown');
    pass('Test 15 (Test 4): Partial accessibility evidence marks hotel NOT ELIGIBLE and reports only unknown features');
  }

  // Test 16: BUG-014 & BUG-041 Independent recommendation narrative consistency (zero stale names / family of 3)
  {
    const h: any[] = [];
    const savedFamilyCtx = {
      familyMembers: [
        { id: 'f-rick', name: 'Rick', relationship: 'partner', age: 36 },
        { id: 'f-lulu', name: 'Lulu', relationship: 'child', age: 6 },
      ],
      personalizationContext: {
        personalizationActive: true,
        effectiveOccupancy: { totalGuests: 3, adultsCount: 2, childrenCount: 1, kidsAges: [6] },
        activePreferences: { travelStyle: 'Family Fun', foodPreferences: [] },
      },
    };
    const ctx1 = ensureCanonicalContext(null, 'qa-s16');
    const r1c = resolveConversationTurn({ conversationId: 'qa-s16', turnId: 't1', userMessage: 'Find hotels in Orlando for 2 adults and 2 children.', existingContext: ctx1, conversationHistory: h });
    const a1 = adaptContextToCanonicalState(r1c);
    const o1 = await runHappyTravelerEngine('Find hotels in Orlando for 2 adults and 2 children.', { ...savedFamilyCtx, canonicalState: a1, sessionId: 'qa-s16', conversationHistory: h }, h);
    h.push({ sender: 'user', text: 'Find hotels in Orlando for 2 adults and 2 children.' }, { sender: 'assistant', text: o1.reply });

    const msg2 = 'Correction: We are actually travelling with 4 adults only. No children at all. We need accommodation for 3 nights.';
    const r2c = resolveConversationTurn({ conversationId: 'qa-s16', turnId: 't2', userMessage: msg2, existingContext: ensureCanonicalContext(o1.canonicalState || a1, 'qa-s16'), conversationHistory: h });
    const a2 = adaptContextToCanonicalState(r2c);
    const o2 = await runHappyTravelerEngine(msg2, { ...savedFamilyCtx, canonicalState: a2, sessionId: 'qa-s16', conversationHistory: h }, h);
    h.push({ sender: 'user', text: msg2 }, { sender: 'assistant', text: o2.reply });

    const msg3 = 'Show me the updated requirements summary and find matching hotels.';
    const r3c = resolveConversationTurn({ conversationId: 'qa-s16', turnId: 't3', userMessage: msg3, existingContext: ensureCanonicalContext(o2.canonicalState || a2, 'qa-s16'), conversationHistory: h });
    const a3 = adaptContextToCanonicalState(r3c);
    const o3 = await runHappyTravelerEngine(msg3, { ...savedFamilyCtx, canonicalState: a3, sessionId: 'qa-s16', conversationHistory: h }, h);

    assert.strictEqual(o3.parsedIntent.adultsCount, 4);
    assert.strictEqual(o3.parsedIntent.childrenCount, 0);
    assert.strictEqual(o3.parsedIntent.minRoomCapacity, 4);
    assert.ok(!/\b(?:rick|lulu|family of three|family of 3)\b/i.test(o3.reply), `Narrative must never cite stale names or family of 3: ${o3.reply}`);
    assert.ok(/\b(?:4 adults|group of 4|party)\b/i.test(o3.reply), `Narrative must use active party wording: ${o3.reply}`);
    pass('Test 16 (BUG-014/041): Recommendation narrative reflects 4 adults / 0 children with zero stale family names');
  }

  // Test 17: Summary, Canonical State, Parsed Intent & No-Match Parity (Test 7)
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s17', 'Orlando for 2 adults. Wheelchair accessibility, step-free public areas, and accessible bathrooms are mandatory. I have no kitchen or laundry requirements.', s, h);
    s = r1.canonicalState;
    const activeFields = Object.values(s.active_requirements || {}).map((r: any) => r.field);
    assert.ok(activeFields.includes('wheelchair_access') && activeFields.includes('step_free_access') && activeFields.includes('accessible_bathroom'));
    assert.ok(!activeFields.includes('kitchen') && !activeFields.includes('laundry'));

    const r2 = await runTurn('qa-s17', 'What are my requirements so far?', s, h);
    assert.ok(r2.res.reply.includes('Wheelchair Accessibility: Required (Mandatory)'));
    assert.ok(r2.res.reply.includes('Step-Free Access: Required (Mandatory)'));
    assert.ok(r2.res.reply.includes('Accessible Bathroom: Required (Mandatory)'));
    assert.ok(!r2.res.reply.includes('Kitchen:'));
    assert.ok(!r2.res.reply.includes('Laundry:'));

    const r3 = await runTurn('qa-s17', 'Find matching hotels in Orlando', r2.canonicalState, h);
    assert.strictEqual(r3.res.parsedIntent.requiresWheelchairRoutes, true);
    assert.strictEqual(r3.res.parsedIntent.requiresStepFreeAreas, true);
    assert.strictEqual(r3.res.parsedIntent.requiresAccessibleBathroom, true);
    assert.strictEqual(Boolean(r3.res.parsedIntent.requiresKitchen), false);
    assert.strictEqual(Boolean(r3.res.parsedIntent.requiresLaundry), false);
    assert.strictEqual(Boolean(r3.res.parsedIntent.requiresElevatorAccess), false);
    assert.strictEqual(Boolean(r3.res.parsedIntent.requiresAccessibleRoom), false);
    const blockers = r3.res.noMatchDetails?.unmetRequirements || [];
    assert.ok(
      blockers.some((b: string) => /wheelchair/i.test(b)) &&
      blockers.some((b: string) => /step-free/i.test(b)) &&
      blockers.some((b: string) => /accessible bathroom/i.test(b)),
      `Blockers must include all 3 active mandatory accessibility requirements, got: ${JSON.stringify(blockers)}`
    );
    assert.ok(
      blockers.every((b: string) => /wheelchair|step-free|accessible bathroom|room capacity/i.test(b)),
      `Blockers must only reflect active mandatory requirements, got: ${JSON.stringify(blockers)}`
    );
    assert.ok(!blockers.some((b: string) => /kitchen|laundry|washer|elevator|accessible room/i.test(b)));
    assert.ok(Array.isArray(r3.res.noMatchDetails?.propertyBlockers) && r3.res.noMatchDetails!.propertyBlockers!.length > 0);
    pass('Test 17 (Test 7): Canonical state, summary, parsedIntent, and no-match blockers maintain 100% parity');
  }

  // Test 18: BUG-040 Party-size correction (2 children -> 1 child) & mandatory/preferred priority preservation
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s18', 'Orlando for 2 adults and 2 children. Swimming pool, connecting rooms, and full kitchen are mandatory.', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s18', 'Actually we are 2 adults and 1 child. Keep pool mandatory, keep connecting rooms mandatory, and make kitchen preferred.', s, h);
    s = r2.canonicalState;
    const r3 = await runTurn('qa-s18', 'What are my requirements so far?', s, h);

    assert.strictEqual(r3.res.parsedIntent.adultsCount, 2, 'Adults count must remain 2');
    assert.strictEqual(r3.res.parsedIntent.childrenCount, 1, 'Children count must update to 1 (not stay 2)');
    assert.strictEqual(r3.res.parsedIntent.totalGuests, 3, 'Total guests must update to 3');
    assert.ok(/2 adults,\s*1 child\b/i.test(r3.res.reply), `Summary must show 2 adults, 1 child: ${r3.res.reply}`);
    assert.ok(!/2 children/i.test(r3.res.reply), `Summary must NOT show stale 2 children: ${r3.res.reply}`);
    assert.ok(/Pool:\s*Swimming pool\s*\(Mandatory\)/i.test(r3.res.reply), `Pool must remain Mandatory in summary: ${r3.res.reply}`);
    assert.ok(/connecting rooms.*Mandatory/i.test(r3.res.reply), `Connecting rooms must remain Mandatory: ${r3.res.reply}`);
    assert.ok(/Kitchen:.*\(Preferred\)/i.test(r3.res.reply), `Kitchen must be Preferred in summary: ${r3.res.reply}`);
    assert.strictEqual(r3.res.parsedIntent.requiresPool, true);
    assert.ok(!(r3.res.parsedIntent.preferenceRequirements || []).includes('pool'), 'Mandatory pool must not be downgraded in preferenceRequirements');
    assert.ok((r3.res.parsedIntent.preferenceRequirements || []).includes('kitchen'), 'Preferred kitchen must appear in preferenceRequirements');
    pass('Test 18 (BUG-040): Exact 2 adults / 1 child preserved and mandatory pool not downgraded when kitchen is preferred');
  }

  // Test 19: BUG-042 Multi-property comparison across all candidates with requested accessibility dimensions & PASS/FAIL/UNKNOWN
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s19', 'Find hotels in Orlando for 2 adults. Wheelchair-accessible routes, step-free public areas, and accessible bathrooms are mandatory. I have no kitchen or laundry requirements.', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s19', 'Compare all candidate properties on wheelchair-accessible routes, step-free public areas, and accessible bathrooms.', s, h);

    assert.strictEqual(r2.res.responseType, 'HOTEL_COMPARISON', 'Candidate comparison must return HOTEL_COMPARISON');
    const compared = r2.res.comparison?.comparedHotels || [];
    const matrix = r2.res.comparison?.matrix || [];
    assert.ok(compared.length >= 2, `Must compare all candidate properties (>=2), got ${compared.length}`);
    const attrs = matrix.map((m: any) => m.attribute);
    assert.ok(attrs.includes('wheelchair_routes'), `Matrix must include wheelchair_routes, got ${JSON.stringify(attrs)}`);
    assert.ok(attrs.includes('step_free_access'), `Matrix must include step_free_access, got ${JSON.stringify(attrs)}`);
    assert.ok(attrs.includes('accessible_bathroom'), `Matrix must include accessible_bathroom, got ${JSON.stringify(attrs)}`);
    assert.ok(!attrs.some((a: string) => ['kitchen', 'laundry', 'pool', 'kids_club', 'infant_care', 'connecting_rooms'].includes(a)), `Matrix must NOT substitute unrelated amenities: ${JSON.stringify(attrs)}`);
    for (const row of matrix) {
      for (const val of Object.values(row.values || {}) as string[]) {
        assert.ok(/^(PASS|FAIL|UNKNOWN)\b/.test(val), `Every comparison cell must display PASS, FAIL, or UNKNOWN, got: ${val}`);
      }
    }
    pass('Test 19 (BUG-042): Full candidate comparison includes every requested accessibility dimension with PASS/FAIL/UNKNOWN and zero unrelated amenities');
  }

  // Test 20: BUG-043 Crib add & remove in fresh chat never leaks supervised infant care on subsequent search
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s20', 'Find hotels in Orlando for 2 adults. Wheelchair accessibility is mandatory.', s, h);
    s = r1.canonicalState;
    const r2 = await runTurn('qa-s20', 'Add a crib requirement.', s, h);
    s = r2.canonicalState;
    const r3 = await runTurn('qa-s20', 'Remove the crib requirement.', s, h);
    s = r3.canonicalState;
    const r4 = await runTurn('qa-s20', 'What are my requirements so far?', s, h);
    assert.ok(!r4.res.reply.includes('Crib / Baby Bed:'), `Summary must not show active crib after removal: ${r4.res.reply}`);
    assert.ok(!/infant\s*care/i.test(r4.res.reply), `Summary must never show infant care after crib removal: ${r4.res.reply}`);
    assert.ok(/Removed:.*crib/i.test(r4.res.reply), `Summary must show crib as removed: ${r4.res.reply}`);

    const r5 = await runTurn('qa-s20', 'Find matching hotels in Orlando', r4.canonicalState, h);
    assert.strictEqual(Boolean(r5.res.parsedIntent.requiresCrib), false, 'Crib must remain false after removal');
    assert.strictEqual(Boolean(r5.res.parsedIntent.requiresInfantCare), false, 'Infant care must NEVER leak from historical crib add/remove');
    assert.strictEqual(Boolean(r5.res.parsedIntent.requiresSupervisedInfantCare), false, 'Supervised infant care must NEVER leak');
    const blockers = r5.res.noMatchDetails?.unmetRequirements || [];
    assert.ok(!blockers.some((b: string) => /infant\s*care|crib/i.test(b)), `Blockers must not contain leaked infant care or crib: ${JSON.stringify(blockers)}`);
    pass('Test 20 (BUG-043): Adding and removing a crib never leaks supervised infant care on subsequent searches');
  }

  // Test 21: BUG-039 Isolated kitchen/laundry exclusion suppresses saved profile without affecting unrelated pool requirement
  {
    const h: any[] = [];
    const savedProfile = {
      userPreferences: {
        kitchenPreference: 'full_kitchen',
        laundryPreference: 'in_suite',
        prefLevels: { kitchen: 'MANDATORY', laundry: 'MANDATORY' },
      },
    };
    const ctx1 = ensureCanonicalContext(null, 'qa-s21');
    const msg1 = 'Find hotels in Orlando for 2 adults. Swimming pool is mandatory. I have no kitchen or laundry requirements.';
    const res1 = resolveConversationTurn({ conversationId: 'qa-s21', turnId: 't1', userMessage: msg1, existingContext: ctx1, conversationHistory: h });
    const ad1 = adaptContextToCanonicalState(res1);
    const out1 = await runHappyTravelerEngine(msg1, { ...savedProfile, canonicalState: ad1, sessionId: 'qa-s21', conversationHistory: h }, h);
    h.push({ sender: 'user', text: msg1 }, { sender: 'assistant', text: out1.reply });
    const s1 = out1.canonicalState || ad1;

    const msg2 = 'Show me matching hotels in Orlando';
    const ctx2 = ensureCanonicalContext(s1, 'qa-s21');
    const res2 = resolveConversationTurn({ conversationId: 'qa-s21', turnId: 't2', userMessage: msg2, existingContext: ctx2, conversationHistory: h });
    const ad2 = adaptContextToCanonicalState(res2);
    const out2 = await runHappyTravelerEngine(msg2, { ...savedProfile, canonicalState: ad2, sessionId: 'qa-s21', conversationHistory: h }, h);

    assert.strictEqual(Boolean(out2.parsedIntent.requiresKitchen), false, 'Kitchen must stay suppressed across follow-up turns');
    assert.strictEqual(Boolean(out2.parsedIntent.requiresFullKitchen), false, 'Full kitchen must stay suppressed');
    assert.strictEqual(Boolean(out2.parsedIntent.requiresLaundry), false, 'Laundry must stay suppressed');
    assert.strictEqual(Boolean(out2.parsedIntent.requiresInSuiteLaundry), false, 'In-suite laundry must stay suppressed');
    assert.strictEqual(Boolean(out2.parsedIntent.requiresInSuiteWasherDryer), false, 'In-suite washer/dryer must stay suppressed');
    assert.strictEqual(Boolean(out2.parsedIntent.requiresPool), true, 'Unrelated mandatory swimming pool must remain active');
    const blockers = out2.noMatchDetails?.unmetRequirements || [];
    assert.ok(!blockers.some((b: string) => /kitchen|laundry|washer|dryer/i.test(b)), `Excluded kitchen/laundry must never appear in blockers: ${JSON.stringify(blockers)}`);
    pass('Test 21 (BUG-039): Isolated kitchen/laundry exclusion persists, suppresses saved profile, and leaves pool untouched');
  }

  // Test 22: BUG-044 Fresh trip excluding kitchen, laundry & connecting rooms + summary before search + Caribe Royale Orlando eligibility
  {
    const h: any[] = [];
    const savedProfile = {
      familyMembers: [
        { id: 'f-1', name: 'Rick', relationship: 'partner', age: 36 },
        { id: 'f-2', name: 'Lulu', relationship: 'child', age: 6 },
      ],
      userPreferences: {
        kitchenPreference: 'full_kitchen',
        laundryPreference: 'in_suite',
        requiresConnectingRooms: true,
        prefLevels: { kitchen: 'MANDATORY', laundry: 'MANDATORY', connectingRooms: 'MANDATORY' },
      },
    };
    const msg =
      'Find hotels in Orlando for exactly 2 adults and no children. Do not carry over any previous party size, children, or accommodation requirements.\n\n' +
      'Swimming pool is mandatory. Kitchen, laundry, and connecting rooms are not requirements.\n\n' +
      'Show my complete trip summary before searching.';
    const ctx1 = ensureCanonicalContext(null, 'qa-s22');
    const res1 = resolveConversationTurn({ conversationId: 'qa-s22', turnId: 't1', userMessage: msg, existingContext: ctx1, conversationHistory: h });
    const ad1 = adaptContextToCanonicalState(res1);
    const out1 = await runHappyTravelerEngine(msg, { ...savedProfile, canonicalState: ad1, sessionId: 'qa-s22', conversationHistory: h }, h);

    assert.strictEqual(out1.parsedIntent.adultsCount, 2, 'Adults must be 2');
    assert.strictEqual(out1.parsedIntent.childrenCount, 0, 'Children must be 0');
    assert.strictEqual(out1.parsedIntent.totalGuests, 2, 'Total guests must be 2');
    assert.strictEqual(out1.parsedIntent.requiresPool, true, 'Pool must be mandatory');
    assert.strictEqual(Boolean(out1.parsedIntent.requiresKitchen), false, 'Kitchen must be excluded');
    assert.strictEqual(Boolean(out1.parsedIntent.requiresLaundry), false, 'Laundry must be excluded');
    assert.strictEqual(Boolean(out1.parsedIntent.requiresConnectingRooms), false, 'Connecting rooms must be excluded');
    assert.strictEqual(Boolean(out1.parsedIntent.requiresGuaranteedConnectingRooms), false, 'Guaranteed connecting rooms must be excluded');
    assert.strictEqual(out1.canonicalState?.suppress_saved_profile, true, 'Saved profile must be suppressed');
    const blockers = out1.noMatchDetails?.unmetRequirements || [];
    assert.ok(!blockers.some((b: string) => /connecting/i.test(b)), `Connecting rooms must never appear in blockers: ${JSON.stringify(blockers)}`);
    assert.strictEqual(out1.eligibilityStatus, 'MATCHES_FOUND', `Orlando pool search with 2 adults must find eligible matches, got ${out1.eligibilityStatus}`);

    // Validate Caribe Royale Orlando (capacity 5, verified pool, unknown connecting rooms) is NOT disqualified
    const caribeRoyale: any = {
      id: 'HT-1005',
      name: 'Caribe Royale Orlando',
      destination: 'Orlando, FL',
      location: 'Orlando, FL',
      category: 'Resort',
      status: 'Active',
      starting_price: 229,
      currency: 'USD',
      room_setup: 'One-bedroom suite sleeps up to 5 guests',
      pool_features: 'Heated lagoon swimming pool with 75-foot waterslide',
      connecting_rooms_status: null,
    };
    const ev = evaluateMandatoryRequirements(caribeRoyale, out1.parsedIntent);
    assert.strictEqual(ev.overallQualified, true, `Caribe Royale Orlando must qualify when connecting rooms are not required: ${JSON.stringify(ev)}`);
    assert.ok(!ev.requirementsUnknown.some((u: string) => /connecting/i.test(u)), 'Connecting rooms must not be evaluated as unknown blocker');
    assert.ok(!ev.requirementsNotMet.some((f: string) => /connecting/i.test(f)), 'Connecting rooms must not be evaluated as failed blocker');

    // Summary must display before search recommendations
    assert.ok(out1.reply.includes('• Destination: Orlando'), `Complete trip summary must appear before search: ${out1.reply}`);
    assert.ok(out1.reply.includes('• Pool: Swimming pool (Mandatory)'), `Pool mandatory must appear in summary: ${out1.reply}`);
    assert.ok(/Removed:.*connecting[\s_]rooms/i.test(out1.reply), `Excluded connecting rooms must appear in summary removed list: ${out1.reply}`);
    pass('Test 22 (BUG-044): Excluded connecting rooms removed from eligibility, Caribe Royale Orlando qualifies, and summary renders before search');
  }

  // Test 23: BUG-044 Explicitly excluding connecting rooms after previously requiring them
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s23', 'Orlando for 2 adults. Connecting rooms and swimming pool are mandatory.', s, h);
    s = r1.canonicalState;
    assert.strictEqual(r1.res.parsedIntent.requiresConnectingRooms, true);

    const r2 = await runTurn('qa-s23', 'Actually, connecting rooms are not required anymore. Keep swimming pool mandatory. Find matching hotels in Orlando.', s, h);
    assert.strictEqual(Boolean(r2.res.parsedIntent.requiresConnectingRooms), false, 'Connecting rooms must be false after explicit exclusion');
    assert.strictEqual(Boolean(r2.res.parsedIntent.requiresGuaranteedConnectingRooms), false, 'Guaranteed connecting rooms must be false after explicit exclusion');
    assert.strictEqual(r2.res.parsedIntent.requiresPool, true, 'Pool must remain mandatory');
    const blockers = r2.res.noMatchDetails?.unmetRequirements || [];
    assert.ok(!blockers.some((b: string) => /connecting/i.test(b)), `Connecting rooms must never appear in blockers after removal: ${JSON.stringify(blockers)}`);
    assert.strictEqual(r2.res.eligibilityStatus, 'MATCHES_FOUND', 'Search must find eligible matches after removing connecting rooms');
    pass('Test 23 (BUG-044): Explicitly excluding previously required connecting rooms clears eligibility blockers');
  }

  // Test 24: Phase 2 Completeness — Single source of truth for shuttle, breakfast, parking, bedroomCount & laundry subtypes
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn(
      'qa-s24',
      'Find hotels in Orlando for 2 adults and 1 child age 1. Two bedrooms, airport shuttle, free breakfast, free parking, and shared guest laundry are mandatory.',
      s,
      h
    );
    s = r1.canonicalState;
    assert.strictEqual(r1.res.parsedIntent.bedroomCount, 2, 'bedroomCount must project from canonical state');
    assert.strictEqual(r1.res.parsedIntent.requiresShuttle, true, 'requiresShuttle must project from canonical state');
    assert.strictEqual(r1.res.parsedIntent.requiresBreakfast, true, 'requiresBreakfast must project from canonical state');
    assert.strictEqual(r1.res.parsedIntent.requiresFreeParking, true, 'requiresFreeParking must project from canonical state');
    assert.strictEqual(r1.res.parsedIntent.requiresSharedGuestLaundry, true, 'requiresSharedGuestLaundry must project from canonical state');
    assert.strictEqual(r1.res.parsedIntent.requiresInSuiteLaundry, false, 'shared guest laundry must not become in-suite laundry');
    assert.strictEqual(r1.res.parsedIntent.infantsCount, 1, 'infantsCount must derive from canonical kidsAges <= 1');
    pass('Test 24 (Phase 2): Canonical state projects shuttle, breakfast, parking, bedroomCount, infantsCount & laundry subtypes');
  }

  // Test 25: Phase 2 Completeness — Zero legacy raw-history leakage when canonical state removes shuttle & kids club
  {
    const h: any[] = [];
    let s: any = null;
    const r1 = await runTurn('qa-s25', 'Orlando for 2 adults. Airport shuttle and kids club are mandatory.', s, h);
    s = r1.canonicalState;
    assert.strictEqual(r1.res.parsedIntent.requiresShuttle, true);
    assert.strictEqual(r1.res.parsedIntent.requiresKidsClub, true);

    const r2 = await runTurn('qa-s25', 'Remove the shuttle and remove kids club. Find matching hotels in Orlando.', s, h);
    assert.strictEqual(Boolean(r2.res.parsedIntent.requiresShuttle), false, 'Removed shuttle must not leak from history');
    assert.strictEqual(Boolean(r2.res.parsedIntent.requiresKidsClub), false, 'Removed kids club must not leak from history');
    pass('Test 25 (Phase 2): Canonical state blocks raw-history leakage for removed shuttle and kids club');
  }

  // Test 26: Phase 3 — Meaning & Completeness Validator (empty/gibberish vs context-resolved follow-up)
  {
    const emptyRes = validateMeaningAndCompleteness({
      userMessage: '???',
      category: 'EMPTY_OR_MEANINGLESS',
      intent: 'UNCLEAR_INTENT',
      canonicalState: null,
      hasContext: false,
    });
    assert.strictEqual(emptyRes.meaningful, false, 'Pure punctuation must fail meaning validation');
    assert.strictEqual(emptyRes.intent_clear, false);

    const searchMissingDest = validateMeaningAndCompleteness({
      userMessage: 'Find hotels with a pool',
      category: 'HOTEL_SEARCH',
      intent: 'NEW_TRAVEL_SEARCH',
      canonicalState: null,
      hasContext: false,
    });
    assert.strictEqual(searchMissingDest.meaningful, true);
    assert.ok(searchMissingDest.missing_information.includes('destination'), 'Search without destination must report missing destination');
    pass('Test 26 (Phase 3): Meaning & Completeness Validator catches empty/gibberish and missing destination');
  }

  // Test 27: Phase 3 — Ambiguity & Contradiction Detector ("somewhere nice", unspecified budget scope, contradictory scopes)
  {
    const vagueRes = detectAmbiguityAndContradictions({
      userMessage: 'I want somewhere nice for the kids in Orlando',
      parsedIntent: {
        destination: 'Orlando',
        maxBudgetPerNight: null,
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: 'somewhere nice',
        preferredCategory: null,
      },
      canonicalState: null,
    });
    assert.strictEqual(vagueRes.ambiguous, true, 'Vague "somewhere nice for the kids" without concrete amenities must be flagged ambiguous');

    const conflictScopeRes = detectAmbiguityAndContradictions({
      userMessage: 'My budget is $300 per night and $300 total stay',
      parsedIntent: {
        destination: 'Orlando',
        maxBudgetPerNight: 300,
        budgetAmount: 300,
        budgetScope: 'UNSPECIFIED',
        minRating: null,
        kidsAges: [],
        requiresInfantCare: false,
        requiresConnectingRooms: false,
        keyAmenities: [],
        summaryOfIntent: 'budget conflict',
        preferredCategory: null,
      },
      canonicalState: null,
    });
    assert.ok(conflictScopeRes.conflicts.length > 0, 'Same-turn per-night + total-stay conflict must be flagged');
    assert.strictEqual(conflictScopeRes.requires_confirmation, true);
    pass('Test 27 (Phase 3): Ambiguity & Contradiction Detector flags vague criteria and conflicting budget scopes');
  }

  // Test 28: Phase 3 — Execution Permission Gate covers all 12 Blueprint Decision Outcomes
  {
    const clearValid = { meaningful: true, intent_clear: true, context_can_resolve: true, missing_information: [], reason: 'ok' };
    const clearAmb = { ambiguous: false, ambiguity_reasons: [], conflicts: [], requires_confirmation: false };

    assert.strictEqual(evaluateExecutionPermission({ userMessage: '???', category: 'EMPTY_OR_MEANINGLESS', intent: 'UNCLEAR_INTENT', validation: { ...clearValid, meaningful: false, intent_clear: false }, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false }).action, 'ASK_CLARIFICATION');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Budget $500', category: 'HOTEL_SEARCH', intent: 'NEW_TRAVEL_SEARCH', validation: clearValid, ambiguity: { ambiguous: true, ambiguity_reasons: ['scope'], conflicts: [], requires_confirmation: true }, isExplicitSearchAuthorized: false, isSearchAuthorized: false }).action, 'CONFIRM_INTERPRETATION');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Orlando with pool', category: 'HOTEL_SEARCH', intent: 'NEW_TRAVEL_SEARCH', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false }).action, 'UPDATE_CONTEXT');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Change destination to Miami', category: 'CONTEXT_CORRECTION', intent: 'DESTINATION_CHANGE', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false }).action, 'HANDLE_CORRECTION');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Find hotels in Orlando', category: 'HOTEL_SEARCH', intent: 'NEW_TRAVEL_SEARCH', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: true, isSearchAuthorized: true }).action, 'SEARCH_DATABASE');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Does this hotel have parking?', category: 'HOTEL_INFORMATION', intent: 'HOTEL_INFORMATION_QUERY', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false }).action, 'RETRIEVE_INFORMATION');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Can my 3-year-old use the kids club?', category: 'HOTEL_INFORMATION', intent: 'HOTEL_POLICY_QUERY', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false }).action, 'VERIFY_REQUIREMENT');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Compare these two hotels', category: 'RESULT_COMPARISON', intent: 'RESULT_COMPARISON', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: true, isSearchAuthorized: true }).action, 'COMPARE_RESULTS');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Save this to my profile', category: 'FOLLOW_UP', intent: 'FOLLOW_UP_SEARCH', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false }).action, 'UPDATE_PROFILE');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'Hello!', category: 'GREETING', intent: 'GENERAL_CONVERSATION', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false }).action, 'ANSWER_DIRECTLY');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'hmm', category: 'FOLLOW_UP', intent: 'FOLLOW_UP_SEARCH', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false, consecutiveNoProgressTurns: 2 }).action, 'RECOVER_CONVERSATION');
    assert.strictEqual(evaluateExecutionPermission({ userMessage: 'still unsure', category: 'FOLLOW_UP', intent: 'FOLLOW_UP_SEARCH', validation: clearValid, ambiguity: clearAmb, isExplicitSearchAuthorized: false, isSearchAuthorized: false, clarificationAbandoned: true }).action, 'HANDOFF_OR_PAUSE');
    pass('Test 28 (Phase 3): Execution Permission Gate accurately routes all 12 Blueprint Decision Outcomes');
  }

  // Test 29: Phase 4 — Progress Intelligence (all 7 events) & separating conversation_progress from operation_readiness
  {
    const p1 = evaluateConversationProgress({ intent: 'NEW_TRAVEL_SEARCH', contextChanges: ['budget'], meaningful: true });
    assert.strictEqual(p1.event, 'INFORMATION_ADDED');
    assert.strictEqual(p1.status, 'PROGRESSING');

    // Separate progress from readiness: budget added = PROGRESSING, even when destination is missing = INSUFFICIENT_INPUT
    const emptyState = createEmptyCanonicalState('qa-p4-1');
    const readiness = evaluateOperationReadiness(emptyState, 'HOTEL_DISCOVERY');
    assert.strictEqual(readiness.status, 'INSUFFICIENT_INPUT', 'Readiness must remain blocked without destination');
    assert.strictEqual(p1.status, 'PROGRESSING', 'Conversation progress must remain PROGRESSING independently of readiness');

    assert.strictEqual(evaluateConversationProgress({ intent: 'BUDGET_CHANGE', meaningful: true }).event, 'INFORMATION_CORRECTED');
    assert.strictEqual(evaluateConversationProgress({ intent: 'CLARIFICATION_RESPONSE', meaningful: true }).event, 'INTENT_CLARIFIED');
    assert.strictEqual(evaluateConversationProgress({ intent: 'RETRACTION', meaningful: true }).event, 'REQUIREMENT_UPDATED');
    assert.strictEqual(evaluateConversationProgress({ intent: 'NEW_TRAVEL_SEARCH', operationCompleted: true, meaningful: true }).event, 'OPERATION_COMPLETED');
    assert.strictEqual(evaluateConversationProgress({ intent: 'DESTINATION_CHANGE', meaningful: true }).event, 'DIRECTION_CHANGED');

    const stall1 = evaluateConversationProgress({ intent: 'UNCLEAR_INTENT', meaningful: false });
    assert.strictEqual(stall1.event, 'NO_MEANINGFUL_PROGRESS');
    assert.strictEqual(stall1.consecutive_no_progress_turns, 1);
    pass('Test 29 (Phase 4): Progress Intelligence emits all 7 events and keeps progress separate from readiness');
  }

  // Test 30: Phase 4 — 3-Attempt Recovery Escalation Policy (Rephrase -> Examples/Skip -> Pause/Alternative)
  {
    const r1 = buildLoopRecoveryPlan({ attemptCount: 1, consecutiveNoProgressTurns: 1, unresolvedField: 'destination' });
    assert.strictEqual(r1.strategy, 'REPHRASE');
    assert.strictEqual(r1.recommended_action, 'ASK_CLARIFICATION');

    const r2 = buildLoopRecoveryPlan({ attemptCount: 2, consecutiveNoProgressTurns: 2, unresolvedField: 'destination' });
    assert.strictEqual(r2.strategy, 'EXAMPLES_OR_SKIP');
    assert.strictEqual(r2.recommended_action, 'RECOVER_CONVERSATION');
    assert.ok(/example|skip/i.test(r2.message));

    const r3 = buildLoopRecoveryPlan({ attemptCount: 3, consecutiveNoProgressTurns: 3, unresolvedField: 'destination' });
    assert.strictEqual(r3.strategy, 'STOP_AND_ALTERNATIVE');
    assert.strictEqual(r3.recommended_action, 'HANDOFF_OR_PAUSE');
    assert.ok(/pausing|won't keep repeating/i.test(r3.message));
    pass('Test 30 (Phase 4): 3-attempt recovery policy escalates cleanly from rephrase to examples/skip to pause');
  }

  // Test 31: Phase 4 — Loop Detector (duplicate question, duplicate execution, orchestration depth & tool limits)
  {
    const sig = buildExecutionSignature({ operation: 'NEW_TRAVEL_SEARCH', destination: 'Orlando', criteriaKey: 'pool' });
    const stateWithLoop: any = {
      ...createEmptyCanonicalState('qa-p4-loop'),
      loop_control: {
        last_question_asked: 'Which destination city are you planning to visit?',
        recent_questions: ['Which destination city are you planning to visit?'],
        last_execution_signature: sig,
      },
    };
    const loopRes = detectConversationLoops({
      canonicalState: stateWithLoop,
      candidateQuestion: 'Which destination city are you planning to visit?',
      executionSignature: sig,
      orchestrationDepth: 5,
      toolCallsThisTurn: 9,
      contextChangedThisTurn: false,
    });
    assert.strictEqual(loopRes.loop_detected, true);
    assert.strictEqual(loopRes.duplicate_question_detected, true);
    assert.strictEqual(loopRes.duplicate_execution_detected, true);
    assert.strictEqual(loopRes.depth_limit_exceeded, true);
    assert.strictEqual(loopRes.tool_limit_exceeded, true);
    pass('Test 31 (Phase 4): Loop Detector catches duplicate questions, duplicate executions, depth and tool limits');
  }

  // Test 32: Phase 5 — Specialist Execution Planner invokes only required engines per decision action
  {
    const searchPlan = buildSpecialistExecutionPlan({ action: 'SEARCH_DATABASE', authorized: true, reason: 'ok' });
    assert.strictEqual(searchPlan.engines_to_invoke.length, 5);

    const retrievePlan = buildSpecialistExecutionPlan({ action: 'RETRIEVE_INFORMATION', authorized: true, reason: 'ok' });
    assert.deepStrictEqual(retrievePlan.engines_to_invoke, ['HotelIntelligenceEngine']);

    const verifyPlan = buildSpecialistExecutionPlan({ action: 'VERIFY_REQUIREMENT', authorized: true, reason: 'ok' });
    assert.deepStrictEqual(verifyPlan.engines_to_invoke, [
      'TravelerUnderstandingEngine',
      'HotelIntelligenceEngine',
      'DeterministicEligibilityEngine',
    ]);

    const comparePlan = buildSpecialistExecutionPlan({ action: 'COMPARE_RESULTS', authorized: true, reason: 'ok' });
    assert.deepStrictEqual(comparePlan.engines_to_invoke, [
      'HotelIntelligenceEngine',
      'DeterministicEligibilityEngine',
      'RecommendationMatchingEngine',
    ]);

    const clarPlan = buildSpecialistExecutionPlan({ action: 'ASK_CLARIFICATION', authorized: false, reason: 'missing dest' });
    assert.deepStrictEqual(clarPlan.engines_to_invoke, []);
    pass('Test 32 (Phase 5): Execution Planner invokes only the exact specialist engines needed per action');
  }

  // Test 33: Phase 6 — Result Validator drops synthetic & unqualified hotels and preserves unknown disclosures
  {
    const validationReport = validateSpecialistResults({
      hasMandatoryConstraints: true,
      hotels: [
        { id: 'syn-1', name: 'Synthetic Hotel', isSynthetic: true } as any,
        {
          id: 'fail-1',
          name: 'Unqualified Hotel',
          evaluationDetail: { overallQualified: false, overallEligibilityStatus: 'FAIL', requirementsNotMet: ['Pool'], requirementsUnknown: [] },
        } as any,
        {
          id: 'pass-1',
          name: 'Verified Resort',
          evaluationDetail: { overallQualified: true, overallEligibilityStatus: 'PASS', requirementsNotMet: [], requirementsUnknown: ['Kids club age limit'] },
        } as any,
      ],
    });
    assert.strictEqual(validationReport.valid, false);
    assert.strictEqual(validationReport.sanitizedHotels.length, 1);
    assert.strictEqual(validationReport.sanitizedHotels[0].id, 'pass-1');
    assert.strictEqual(validationReport.unknownDisclosures.length, 1);
    pass('Test 33 (Phase 6): Result Validator filters synthetic/unqualified hotels and retains unknown disclosures');
  }

  // Test 34: Phase 6 — Internal Decision Record emitted with complete Blueprint Section 8 contract
  {
    const h: any[] = [];
    const r1 = await runTurn('qa-p6-rec', 'Find hotels in Orlando for 2 adults with a swimming pool.', null, h);
    const rec = r1.res.decisionRecord;
    assert.ok(rec, 'decisionRecord must be attached to EngineDecisionResult');
    assert.strictEqual(rec!.context.destination, 'Orlando');
    assert.strictEqual(rec!.validation.meaningful, true);
    assert.strictEqual(rec!.decision.action, 'SEARCH_DATABASE');
    assert.strictEqual(rec!.execution.authorized, true);
    assert.strictEqual(rec!.execution.engines_invoked.length, 5);
    assert.ok(rec!.progress && rec!.readiness && rec!.understanding, 'decisionRecord must include understanding, readiness, and progress');
    pass('Test 34 (Phase 6): Internal Decision Record emits complete traceable Section 8 structure');
  }

  // Test 35: Phase 7 (Section 10) — Cross-customer context isolation (zero leakage across sessions)
  {
    const hA: any[] = [];
    const rA = await runTurn('qa-customer-A', 'Orlando for 2 adults and 2 children. Full kitchen and crib are mandatory.', null, hA);
    assert.strictEqual(rA.res.parsedIntent.requiresKitchen, true);
    assert.strictEqual(rA.res.parsedIntent.requiresCrib, true);

    const hB: any[] = [];
    const rB = await runTurn('qa-customer-B', 'Find hotels in Miami for 1 adult only, no children.', null, hB);
    assert.strictEqual(rB.res.parsedIntent.destination, 'Miami');
    assert.strictEqual(rB.res.parsedIntent.adultsCount, 1);
    assert.strictEqual(rB.res.parsedIntent.childrenCount, 0);
    assert.strictEqual(Boolean(rB.res.parsedIntent.requiresKitchen), false, 'Customer A kitchen must never leak to Customer B');
    assert.strictEqual(Boolean(rB.res.parsedIntent.requiresCrib), false, 'Customer A crib must never leak to Customer B');
    pass('Test 35 (Phase 7): Cross-customer context isolation prevents any leakage between sessions');
  }

  // Test 36: Phase 7 (Section 10) — General question answered directly without invoking hotel search
  {
    const h: any[] = [];
    const r1 = await runTurn('qa-p7-general', 'What is the weather like in Orlando in December?', null, h);
    assert.strictEqual(r1.res.recommendedHotels.length, 0, 'General travel weather question must not trigger hotel search');
    assert.strictEqual(r1.res.decisionRecord?.decision.database_search_allowed, false);
    assert.strictEqual(r1.res.decisionRecord?.decision.action, 'ANSWER_DIRECTLY');
    pass('Test 36 (Phase 7): General travel question answered directly without invoking hotel search');
  }

  // Test 37: Phase 7 (Section 10) — Conversation resumes after a break restoring valid canonical context
  {
    const h1: any[] = [];
    const r1 = await runTurn('qa-p7-resume', 'San Diego for 2 adults and 1 child age 5. Swimming pool is mandatory.', null, h1);
    const savedState = JSON.parse(JSON.stringify(r1.canonicalState));

    // Simulate resuming later from persisted canonicalState with fresh turn history
    const r2 = await runTurn('qa-p7-resume', 'Find matching hotels', savedState, []);
    assert.strictEqual(r2.res.parsedIntent.destination, 'San Diego');
    assert.strictEqual(r2.res.parsedIntent.adultsCount, 2);
    assert.strictEqual(r2.res.parsedIntent.childrenCount, 1);
    assert.strictEqual(r2.res.parsedIntent.requiresPool, true);
    pass('Test 37 (Phase 7): Resuming conversation restores valid canonical context accurately');
  }

  console.log('\n========================================================================');
  console.log(`📊 CONSOLIDATED QA REGRESSION SUMMARY: ${passed} / ${passed} Passed (100%)`);
  console.log('========================================================================\n');
}

main().catch((err) => {
  console.error('\n❌ Consolidated QA Regression Failed:', err);
  process.exit(1);
});
