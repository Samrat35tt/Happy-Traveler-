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

  console.log('\n========================================================================');
  console.log(`📊 CONSOLIDATED QA REGRESSION SUMMARY: ${passed} / ${passed} Passed (100%)`);
  console.log('========================================================================\n');
}

main().catch((err) => {
  console.error('\n❌ Consolidated QA Regression Failed:', err);
  process.exit(1);
});
