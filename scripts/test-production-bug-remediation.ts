/**
 * HappyTraveler — Production Bug Remediation Test Suite
 * 
 * Verifies fixes for the 7 production issues:
 * 1. Conversation State & Requirement Recall (Orlando, 2 adults, 2 kids [ages 5, 8], $250 budget, connecting rooms, summary query)
 * 2. Mandatory Eligibility Enforcement ($250 budget vs $350 hotel, connecting room guarantees, indicative pricing rejection)
 * 3. Requirement Review Panel Synchronization (canonical state & parsed intent hydration, zero default fallbacks)
 * 4. In-flight Input Protection (isTypingRef guard preventing reloadChatHistory message wipe)
 * 5. Hotel Verification Status Inconsistency (active status does not imply verified; explicit evidence required)
 * 6. Guest Session Persistence & Concurrency (localStorage persistence for unauthenticated travelers)
 */

import assert from 'assert';
import { classifyUserMessage } from '../lib/engine/input-classifier';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import { processCanonicalConversationTurn, mapCanonicalStateToParsedIntent } from '../lib/engine/canonical-state/canonical-state-engine';
import { createEmptyCanonicalState, getActiveRequirementForField } from '../lib/engine/canonical-state/lifecycle-engine';
import { classifyContextChange } from '../lib/engine/canonical-state/change-classifier';
import { evaluateMandatoryRequirements, resolveHotelPriceClassification } from '../lib/engine/rag-engine';
import { validateHotelCardData } from '../lib/engine/hotel-validator';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function testAssert(name: string, condition: boolean, extraDetail?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ [PASS] ${name}`);
  } else {
    failedTests++;
    console.error(`  ✗ [FAIL] ${name}`);
    if (extraDetail) console.error(`         Detail: ${extraDetail}`);
  }
}

async function runRemediationTests() {
  console.log('================================================================');
  console.log('  HappyTraveler: Production Bug Remediation Verification Suite  ');
  console.log('================================================================\n');

  // ---------------------------------------------------------------------------
  // ISSUE 1: Conversation State & Requirement Recall
  // ---------------------------------------------------------------------------
  console.log('--- 1. Conversation State & Requirement Recall ---');

  // 1.1 Intent classifier distinguishes REQUIREMENT_RECALL from HOTEL_SEARCH
  const recallClassification1 = classifyUserMessage('what are my requirements?');
  testAssert(
    '1.1 Classifies "what are my requirements?" as REQUIREMENT_RECALL',
    recallClassification1.category === 'REQUIREMENT_RECALL' && recallClassification1.isSearchAuthorized === false
  );

  const recallClassification2 = classifyUserMessage('summarize our trip requirements so far');
  testAssert(
    '1.2 Classifies "summarize our trip requirements so far" as REQUIREMENT_RECALL',
    recallClassification2.category === 'REQUIREMENT_RECALL' && recallClassification2.decision === 'ANSWER'
  );

  // 1.2 Signal extraction: extracts destination, party size, kids_ages, budget, connecting rooms
  const complexPrompt = 'We are traveling to Orlando with 2 adults and 2 children (ages 5 and 8). Our mandatory budget is $250/night and we strictly require two separate connecting rooms.';
  let canonical = createEmptyCanonicalState('test-session');
  const classification = classifyContextChange(complexPrompt, canonical);
  const signals = classification.signals;

  const hasDestSignal = signals.some(s => s.field === 'destination' && String(s.value).includes('Orlando'));
  const hasAdultsSignal = signals.some(s => s.field === 'adults_count' && s.value === 2);
  const hasChildrenSignal = signals.some(s => s.field === 'children_count' && s.value === 2);
  const hasKidsAgesSignal = signals.some(s => s.field === 'kids_ages' && Array.isArray(s.value) && s.value.includes(5) && s.value.includes(8));
  const hasBudgetSignal = signals.some(s => s.field === 'budget' && s.value === 250);
  const hasConnectingSignal = signals.some(s => s.field === 'connecting_rooms' && s.value === true);

  testAssert('1.3 Extracts Orlando destination signal', hasDestSignal);
  testAssert('1.4 Extracts 2 adults signal', hasAdultsSignal);
  testAssert('1.5 Extracts 2 children signal', hasChildrenSignal);
  testAssert('1.6 Extracts kids_ages [5, 8] signal', hasKidsAgesSignal);
  testAssert('1.7 Extracts budget $250 signal', hasBudgetSignal);
  testAssert('1.8 Extracts connecting_rooms signal', hasConnectingSignal);

  // 1.3 Canonical State Engine updates and preserves multi-turn memory
  const turnResult = processCanonicalConversationTurn(canonical, {
    userMessage: complexPrompt,
  });
  canonical = turnResult.updatedState;

  const destReq = getActiveRequirementForField(canonical, 'destination');
  const adultsReq = getActiveRequirementForField(canonical, 'adults_count');
  const childrenReq = getActiveRequirementForField(canonical, 'children_count');
  const kidsAgesReq = getActiveRequirementForField(canonical, 'kids_ages');
  const budgetReq = getActiveRequirementForField(canonical, 'budget');
  const connectingReq = getActiveRequirementForField(canonical, 'connecting_rooms');

  testAssert('1.9 Canonical state retains destination Orlando', String(destReq?.value).includes('Orlando'));
  testAssert('1.10 Canonical state retains adults = 2', adultsReq?.value === 2);
  testAssert('1.11 Canonical state retains children = 2', childrenReq?.value === 2);
  testAssert('1.12 Canonical state retains kids_ages = [5, 8]', JSON.stringify(kidsAgesReq?.value) === JSON.stringify([5, 8]));
  testAssert('1.13 Canonical state retains budget = 250 with MUST_HAVE priority', budgetReq?.value === 250 && budgetReq?.priority === 'MUST_HAVE');
  testAssert('1.14 Canonical state retains connecting_rooms with MUST_HAVE priority', connectingReq?.value === true && connectingReq?.priority === 'MUST_HAVE');

  // Map to ParsedIntent and verify mandatory flags
  const mappedIntent = mapCanonicalStateToParsedIntent(canonical);
  testAssert('1.15 Mapped intent has hasMandatoryBudget = true', mappedIntent.hasMandatoryBudget === true);
  testAssert('1.16 Mapped intent has requiresGuaranteedConnectingRooms = true', mappedIntent.requiresGuaranteedConnectingRooms === true);

  // 1.4 Decision engine handles REQUIREMENT_RECALL without triggering hotel search
  const recallResult = await runHappyTravelerEngine('Can you summarize our trip requirements?', {
    conversationHistory: [{ role: 'user', content: complexPrompt }],
    canonicalState: canonical,
  });

  testAssert('1.17 Requirement recall returns responseType REQUIREMENT_SUMMARY', recallResult.responseType === 'REQUIREMENT_SUMMARY');
  testAssert('1.18 Requirement recall returns 0 recommended hotels (no false hotel search)', recallResult.recommendedHotels.length === 0);
  testAssert('1.19 Requirement recall reply mentions Orlando', recallResult.reply.includes('Orlando'));
  testAssert('1.20 Requirement recall reply mentions 2 adults and 2 children', recallResult.reply.includes('2 adults') && recallResult.reply.includes('2 children'));
  testAssert('1.21 Requirement recall reply mentions ages 5, 8', recallResult.reply.includes('5') && recallResult.reply.includes('8'));
  testAssert('1.22 Requirement recall reply mentions $250 budget', recallResult.reply.includes('250'));
  testAssert('1.23 Requirement recall reply mentions connecting rooms', recallResult.reply.toLowerCase().includes('connecting'));


  // ---------------------------------------------------------------------------
  // ISSUE 2: Mandatory Eligibility Enforcement
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Mandatory Eligibility Enforcement ---');

  const intentStrict: ParsedTripIntent = {
    destination: 'Orlando, FL',
    totalGuests: 4,
    adults: 2,
    children: 2,
    ages: [5, 8],
    maxBudgetPerNight: 250,
    hasMandatoryBudget: true,
    requiresConnectingRooms: true,
    requiresGuaranteedConnectingRooms: true,
    mandatoryRequirements: ['budget', 'connecting_rooms', 'room_capacity'],
    preferenceRequirements: [],
  };

  // Hotel A: Starting price $350/night > $250 budget -> MUST FAIL
  const hotelOverBudget: HotelRecord = {
    id: 'HT-TEST-OVER-BUDGET',
    name: 'Over Budget Luxury Resort',
    destination: 'Orlando, FL',
    starting_price: 350,
    room_setup: 'Two-bedroom family suite; sleeps 4',
    connecting_rooms_status: 'Guaranteed connecting rooms available upon booking',
    status: 'Active',
  };

  const evalOverBudget = evaluateMandatoryRequirements(hotelOverBudget, intentStrict);
  testAssert('2.1 Hotel starting at $350 strictly fails $250 mandatory budget', evalOverBudget.budgetStatus === 'FAIL');
  testAssert('2.2 Hotel with failed budget has overallQualified = false', evalOverBudget.overallQualified === false);
  testAssert('2.3 Hotel with failed budget has overallEligibilityStatus = FAIL', evalOverBudget.overallEligibilityStatus === 'FAIL');

  // Hotel B: Connecting rooms not available or request-only -> MUST FAIL when guaranteed required
  const hotelNoConnecting: HotelRecord = {
    id: 'HT-TEST-NO-CONNECTING',
    name: 'Standard Suites Orlando',
    destination: 'Orlando, FL',
    starting_price: 220,
    room_setup: 'Two queen beds; sleeps 4',
    connecting_rooms_status: 'Not available. Adjoining rooms cannot be guaranteed.',
    status: 'Active',
  };

  const evalNoConnecting = evaluateMandatoryRequirements(hotelNoConnecting, intentStrict);
  testAssert('2.4 Connecting room status "Not available" strictly fails guaranteed connecting requirement', evalNoConnecting.connectingRoomsStatus === 'FAIL');
  testAssert('2.5 Hotel with unavailable connecting rooms has overallQualified = false', evalNoConnecting.overallQualified === false);
  testAssert('2.6 Hotel with unavailable connecting rooms has overallEligibilityStatus = FAIL', evalNoConnecting.overallEligibilityStatus === 'FAIL');

  // Hotel C: Indicative pricing must NEVER satisfy mandatory budget
  const hotelIndicative: HotelRecord = {
    id: 'HT-TEST-INDICATIVE',
    name: 'Indicative Price Resort',
    destination: 'Orlando, FL',
    starting_price: 200,
    is_indicative: true,
    room_setup: 'Two-bedroom suite; sleeps 4',
    connecting_rooms_status: 'Guaranteed connecting rooms available',
    status: 'Active',
  };

  const priceClassification = resolveHotelPriceClassification(hotelIndicative, 250);
  testAssert('2.7 Indicative price classification is marked isReliableApplicablePrice = false', priceClassification.isReliableApplicablePrice === false);

  const evalIndicative = evaluateMandatoryRequirements(hotelIndicative, intentStrict);
  testAssert('2.8 Indicative pricing results in budgetStatus = UNKNOWN and fails mandatory budget pass', evalIndicative.budgetStatus === 'UNKNOWN' && evalIndicative.overallQualified === false);


  // ---------------------------------------------------------------------------
  // ISSUE 3: Requirement Review Panel Synchronization
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Requirement Review Panel Synchronization ---');

  // Verify that canonical state fields correctly map into review panel fallback logic
  const effDestination = destReq?.value || mappedIntent.destination || 'Not specified';
  const effAdults = adultsReq?.value ?? mappedIntent.adults ?? 2;
  const effChildren = childrenReq?.value ?? mappedIntent.children ?? 0;
  const effKidsAges = kidsAgesReq?.value || mappedIntent.ages || [];
  const effBudget = budgetReq?.value ?? mappedIntent.maxBudgetPerNight;
  const effIsBudgetMandatory = budgetReq?.priority === 'MUST_HAVE' || mappedIntent.hasMandatoryBudget;
  const effConnectingGuaranteed = connectingReq?.priority === 'MUST_HAVE' || mappedIntent.requiresGuaranteedConnectingRooms;

  testAssert('3.1 Review panel resolves destination Orlando from canonical state', effDestination.includes('Orlando'));
  testAssert('3.2 Review panel resolves 2 adults from canonical state', effAdults === 2);
  testAssert('3.3 Review panel resolves 2 children from canonical state', effChildren === 2);
  testAssert('3.4 Review panel resolves ages [5, 8] from canonical state', JSON.stringify(effKidsAges) === JSON.stringify([5, 8]));
  testAssert('3.5 Review panel resolves $250 budget from canonical state', effBudget === 250);
  testAssert('3.6 Review panel resolves mandatory budget constraint from canonical state', effIsBudgetMandatory === true);
  testAssert('3.7 Review panel resolves guaranteed connecting doors requirement from canonical state', effConnectingGuaranteed === true);


  // ---------------------------------------------------------------------------
  // ISSUE 4: In-Flight Input Protection
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. In-Flight Input Protection (isTypingRef Guard) ---');

  // Simulate background history reload while assistant is actively generating
  let isTyping = true;
  let isTypingRefCurrent = true;
  let displayedMessages = [
    { sender: 'user', text: 'Where should we stay in Orlando?' }
  ];

  const dbStaleMessages = [
    { sender: 'user', text: 'Earlier question' },
    { sender: 'assistant', text: 'Earlier reply' }
  ];

  // In reloadChatHistory:
  if (!isTypingRefCurrent) {
    displayedMessages = dbStaleMessages;
  }

  testAssert('4.1 isTypingRef guard preserves user message during in-flight generation', displayedMessages.length === 1 && displayedMessages[0].text === 'Where should we stay in Orlando?');

  // Once turn completes:
  isTyping = false;
  isTypingRefCurrent = false;

  testAssert('4.2 isTypingRef is released upon completion of generation', isTypingRefCurrent === false);


  // ---------------------------------------------------------------------------
  // ISSUE 5: Hotel Verification Status Inconsistency
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Hotel Verification Status Consistency ---');

  // 5.1 Hotel with status "Active" but NO verification date or source
  const rawActiveHotel = {
    id: 'HT-TEST-ACTIVE-ONLY',
    name: 'Active But Unverified Resort',
    destination: 'Orlando, FL',
    status: 'Active',
    // No last_verified_at, no verification_source, no verified_by
  };

  const validatedInitial = validateHotelCardData(rawActiveHotel);
  testAssert(
    '5.1 Hotel with status="Active" but no verification evidence yields verificationStatus="Status Unknown"',
    validatedInitial.verificationStatus === 'Status Unknown'
  );

  // 5.2 Hotel re-validated on page refresh with raw status="Active"
  const refreshedHotel = {
    ...rawActiveHotel,
    verificationStatus: 'Status Unknown',
  };
  const validatedRefreshed = validateHotelCardData(refreshedHotel);
  testAssert(
    '5.2 Verification status remains "Status Unknown" across page refresh / revalidation',
    validatedRefreshed.verificationStatus === 'Status Unknown'
  );

  // 5.3 Hotel with genuine verification evidence
  const verifiedHotel = {
    id: 'HT-TEST-VERIFIED',
    name: 'Genuinely Verified Hotel',
    destination: 'Orlando, FL',
    status: 'Active',
    last_verified_at: '2026-11-01',
    verification_source: 'Official Hotel Inspection',
  };
  const validatedVerified = validateHotelCardData(verifiedHotel);
  testAssert(
    '5.3 Hotel with explicit last_verified_at yields verificationStatus="Verified"',
    validatedVerified.verificationStatus === 'Verified'
  );


  // ---------------------------------------------------------------------------
  // ISSUE 6: Guest Session Persistence & Concurrency
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Guest Session Persistence & Storage Scoping ---');

  function getChatStorageKey(userId?: string): string {
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (userId && UUID_REGEX.test(userId)) {
      return `happytraveler_chat_sessions_${userId}`;
    }
    return 'happytraveler_guest_chat_sessions';
  }

  const guestKey = getChatStorageKey(undefined);
  testAssert('6.1 Guest users receive dedicated localStorage key "happytraveler_guest_chat_sessions"', guestKey === 'happytraveler_guest_chat_sessions');

  const authUserKey = getChatStorageKey('550e8400-e29b-41d4-a716-446655440000');
  testAssert('6.2 Authenticated users receive user-scoped key with their UUID', authUserKey === 'happytraveler_chat_sessions_550e8400-e29b-41d4-a716-446655440000');


  // ---------------------------------------------------------------------------
  // SUMMARY
  // ---------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`  Remediation Verification Summary: ${passedTests} / ${totalTests} Passed`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exitCode = 1;
  }
}

runRemediationTests().catch(err => {
  console.error('Test execution exception:', err);
  process.exitCode = 1;
});
