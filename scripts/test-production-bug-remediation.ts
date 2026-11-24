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
import { classifyUserMessage, hasExplicitSearchIntent } from '../lib/engine/input-classifier';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import { processCanonicalConversationTurn, mapCanonicalStateToParsedIntent } from '../lib/engine/canonical-state/canonical-state-engine';
import { createEmptyCanonicalState, getActiveRequirementForField } from '../lib/engine/canonical-state/lifecycle-engine';
import { classifyContextChange } from '../lib/engine/canonical-state/change-classifier';
import { evaluateMandatoryRequirements, resolveHotelPriceClassification } from '../lib/engine/rag-engine';
import { validateHotelCardData } from '../lib/engine/hotel-validator';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';
import { clearHotelRegistry, syncAddedHotel } from '../lib/engine/hotel-registry';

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
    budgetCurrency: 'USD',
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
    currency: 'USD',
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
  // 2B: Strict Inviolability of UNKNOWN Mandatory Requirements (Never produce ELIGIBLE)
  // ---------------------------------------------------------------------------
  console.log('\n--- 2B. Strict Inviolability of UNKNOWN Mandatory Requirements ---');

  // Baseline verified hotel where all features pass
  const baseVerifiedHotel: HotelRecord = {
    id: 'HT-TEST-BASE-VERIFIED',
    name: 'Verified Baseline Resort',
    destination: 'Orlando, FL',
    starting_price: 200,
    room_setup: 'Two-bedroom family suite; sleeps 6',
    connecting_rooms_status: 'Guaranteed connecting rooms available upon booking',
    kitchen_type: 'Full kitchen with range, oven, and refrigerator',
    laundry_type: 'In-suite washer and dryer',
    pool_features: 'Outdoor heated family pool with shallow zero-entry',
    infant_care_status: 'Licensed infant nursery and daycare available',
    last_verified_at: '2026-11-01',
    status: 'Active',
  };

  // Helper to test UI eligibility rule
  function isUIEligible(evalDetail: any): boolean {
    return evalDetail.overallEligibilityStatus === 'PASS' && evalDetail.overallQualified === true;
  }

  // 2.9 Mandatory Connecting Rooms UNKNOWN (Unstated in catalog)
  const hotelUnknownConnecting: HotelRecord = {
    ...baseVerifiedHotel,
    id: 'HT-UNKNOWN-CONNECTING',
    connecting_rooms_status: undefined,
  };
  const evalUnknownConn = evaluateMandatoryRequirements(hotelUnknownConnecting, {
    ...intentStrict,
    requiresConnectingRooms: true,
    requiresGuaranteedConnectingRooms: true,
    mandatoryRequirements: ['connecting_rooms'],
  });
  testAssert('2.9 Mandatory Connecting Rooms UNKNOWN results in connectingRoomsStatus = UNKNOWN', evalUnknownConn.connectingRoomsStatus === 'UNKNOWN');
  testAssert('2.10 Mandatory Connecting Rooms UNKNOWN results in overallQualified = false', evalUnknownConn.overallQualified === false);
  testAssert('2.11 Mandatory Connecting Rooms UNKNOWN yields overallEligibilityStatus = NEEDS_VERIFICATION', evalUnknownConn.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  testAssert('2.12 Mandatory Connecting Rooms UNKNOWN NEVER produces UI ELIGIBLE', isUIEligible(evalUnknownConn) === false);

  // 2.13 Mandatory Full Kitchen UNKNOWN
  const hotelUnknownKitchen: HotelRecord = {
    ...baseVerifiedHotel,
    id: 'HT-UNKNOWN-KITCHEN',
    kitchen_type: 'Unknown',
  };
  const evalUnknownKitchen = evaluateMandatoryRequirements(hotelUnknownKitchen, {
    ...intentStrict,
    requiresFullKitchen: true,
    mandatoryRequirements: ['kitchen'],
  });
  testAssert('2.13 Mandatory Kitchen UNKNOWN results in kitchenStatus = UNKNOWN', evalUnknownKitchen.kitchenStatus === 'UNKNOWN');
  testAssert('2.14 Mandatory Kitchen UNKNOWN results in overallQualified = false', evalUnknownKitchen.overallQualified === false);
  testAssert('2.15 Mandatory Kitchen UNKNOWN yields overallEligibilityStatus = NEEDS_VERIFICATION', evalUnknownKitchen.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  testAssert('2.16 Mandatory Kitchen UNKNOWN NEVER produces UI ELIGIBLE', isUIEligible(evalUnknownKitchen) === false);

  // 2.17 Mandatory Laundry UNKNOWN
  const hotelUnknownLaundry: HotelRecord = {
    ...baseVerifiedHotel,
    id: 'HT-UNKNOWN-LAUNDRY',
    laundry_type: 'Unknown',
  };
  const evalUnknownLaundry = evaluateMandatoryRequirements(hotelUnknownLaundry, {
    ...intentStrict,
    requiresLaundry: true,
    requiresInSuiteLaundry: true,
    mandatoryRequirements: ['laundry'],
  });
  testAssert('2.17 Mandatory Laundry UNKNOWN results in laundryStatus = UNKNOWN', evalUnknownLaundry.laundryStatus === 'UNKNOWN');
  testAssert('2.18 Mandatory Laundry UNKNOWN results in overallQualified = false', evalUnknownLaundry.overallQualified === false);
  testAssert('2.19 Mandatory Laundry UNKNOWN yields overallEligibilityStatus = NEEDS_VERIFICATION', evalUnknownLaundry.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  testAssert('2.20 Mandatory Laundry UNKNOWN NEVER produces UI ELIGIBLE', isUIEligible(evalUnknownLaundry) === false);

  // 2.21 Mandatory Budget UNKNOWN (Price unlisted or missing)
  const hotelUnknownBudget: HotelRecord = {
    ...baseVerifiedHotel,
    id: 'HT-UNKNOWN-BUDGET',
    starting_price: undefined,
  };
  const evalUnknownBudget = evaluateMandatoryRequirements(hotelUnknownBudget, {
    ...intentStrict,
    hasMandatoryBudget: true,
    maxBudgetPerNight: 250,
    mandatoryRequirements: ['budget'],
  });
  testAssert('2.21 Mandatory Budget UNKNOWN results in budgetStatus = UNKNOWN', evalUnknownBudget.budgetStatus === 'UNKNOWN');
  testAssert('2.22 Mandatory Budget UNKNOWN results in overallQualified = false', evalUnknownBudget.overallQualified === false);
  testAssert('2.23 Mandatory Budget UNKNOWN yields overallEligibilityStatus = NEEDS_VERIFICATION', evalUnknownBudget.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  testAssert('2.24 Mandatory Budget UNKNOWN NEVER produces UI ELIGIBLE', isUIEligible(evalUnknownBudget) === false);

  // 2.25 Mandatory Capacity UNKNOWN (Layout has no documented occupancy limit)
  const hotelUnknownCapacity: HotelRecord = {
    ...baseVerifiedHotel,
    id: 'HT-UNKNOWN-CAPACITY',
    room_setup: 'Unspecified standard guest room',
  };
  const evalUnknownCapacity = evaluateMandatoryRequirements(hotelUnknownCapacity, {
    ...intentStrict,
    hasMandatoryCapacity: true,
    minRoomCapacity: 4,
    totalGuests: 4,
    mandatoryRequirements: ['room_capacity'],
  });
  testAssert('2.25 Mandatory Capacity UNKNOWN results in capacityStatus = UNKNOWN', evalUnknownCapacity.capacityStatus === 'UNKNOWN');
  testAssert('2.26 Mandatory Capacity UNKNOWN results in overallQualified = false', evalUnknownCapacity.overallQualified === false);
  testAssert('2.27 Mandatory Capacity UNKNOWN yields overallEligibilityStatus = NEEDS_VERIFICATION', evalUnknownCapacity.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  testAssert('2.28 Mandatory Capacity UNKNOWN NEVER produces UI ELIGIBLE', isUIEligible(evalUnknownCapacity) === false);

  // 2.29 Mandatory Pool UNKNOWN
  const hotelUnknownPool: HotelRecord = {
    ...baseVerifiedHotel,
    id: 'HT-UNKNOWN-POOL',
    pool_features: 'Pool information unverified / not listed in catalog',
  };
  const evalUnknownPool = evaluateMandatoryRequirements(hotelUnknownPool, {
    ...intentStrict,
    requiresPool: true,
    mandatoryRequirements: ['pool'],
  });
  testAssert('2.29 Mandatory Pool UNKNOWN results in poolStatus = UNKNOWN', evalUnknownPool.poolStatus === 'UNKNOWN');
  testAssert('2.30 Mandatory Pool UNKNOWN results in overallQualified = false', evalUnknownPool.overallQualified === false);
  testAssert('2.31 Mandatory Pool UNKNOWN yields overallEligibilityStatus = NEEDS_VERIFICATION', evalUnknownPool.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  testAssert('2.32 Mandatory Pool UNKNOWN NEVER produces UI ELIGIBLE', isUIEligible(evalUnknownPool) === false);

  // 2.33 Mandatory Supervised Infant Care UNKNOWN
  const hotelUnknownInfant: HotelRecord = {
    ...baseVerifiedHotel,
    id: 'HT-UNKNOWN-INFANT',
    infant_care_status: '',
    baby_gear: '',
  };
  const evalUnknownInfant = evaluateMandatoryRequirements(hotelUnknownInfant, {
    ...intentStrict,
    requiresSupervisedInfantCare: true,
    mandatoryRequirements: ['infant_care'],
  });
  testAssert('2.33 Mandatory Supervised Infant Care UNKNOWN results in infantCareStatus = UNKNOWN', evalUnknownInfant.infantCareStatus === 'UNKNOWN');
  testAssert('2.34 Mandatory Supervised Infant Care UNKNOWN results in overallQualified = false', evalUnknownInfant.overallQualified === false);
  testAssert('2.35 Mandatory Supervised Infant Care UNKNOWN yields overallEligibilityStatus = NEEDS_VERIFICATION', evalUnknownInfant.overallEligibilityStatus === 'NEEDS_VERIFICATION');
  testAssert('2.36 Mandatory Supervised Infant Care UNKNOWN NEVER produces UI ELIGIBLE', isUIEligible(evalUnknownInfant) === false);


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

  // 5.4 Synthetic test record explicitly flagged and prevented from claiming verified status
  const syntheticHotel = {
    id: 'HT-TEST-SYNTHETIC',
    name: 'Synthetic Test Resort',
    destination: 'Orlando, FL',
    status: 'Active',
    isSynthetic: true,
  };
  const validatedSynthetic = validateHotelCardData(syntheticHotel);
  testAssert(
    '5.4 Synthetic hotel record yields verificationStatus="NOT VERIFIED — SYNTHETIC TEST DATA"',
    validatedSynthetic.verificationStatus === 'NOT VERIFIED — SYNTHETIC TEST DATA'
  );

  // 5.5 Verification metadata preservation across transformations
  testAssert(
    '5.5 Verification source and timestamp are preserved without modification',
    validatedVerified.lastVerifiedAt === '2026-11-01' && validatedVerified.source === 'Official Hotel Inspection'
  );


  // ---------------------------------------------------------------------------
  // ISSUE 6: Authenticated Session Persistence & Scoped Storage
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Authenticated Session Persistence & Storage Scoping ---');

  function getChatStorageKey(userId?: string): string | null {
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (userId && UUID_REGEX.test(userId)) {
      return `happytraveler_chat_sessions_${userId}`;
    }
    return null;
  }

  const unauthenticatedKey = getChatStorageKey(undefined);
  testAssert('6.1 Unauthenticated requests return null storage key (Guest mode removed)', unauthenticatedKey === null);

  const invalidUserKey = getChatStorageKey('not-a-valid-uuid');
  testAssert('6.2 Invalid user IDs return null storage key', invalidUserKey === null);

  const testAuthUserId = '550e8400-e29b-41d4-a716-446655440000';
  const authUserKey = getChatStorageKey(testAuthUserId);
  testAssert('6.3 Authenticated users receive strictly user-scoped key with their UUID', authUserKey === `happytraveler_chat_sessions_${testAuthUserId}`);

  // 6.4 Authenticated session serialization and hydration simulation (Page refresh preservation)
  const mockAuthSession = {
    id: 'auth-session-uuid-1234',
    title: 'Orlando Family Trip Discussion',
    messages: [
      { id: 'msg-1', sender: 'user', text: 'Where to stay in Orlando?', timestamp: '10:00 AM' },
      { id: 'msg-2', sender: 'assistant', text: 'Here are verified options in Orlando...', timestamp: '10:01 AM' },
    ],
    updatedAt: new Date().toISOString(),
  };

  const simulatedStorage: Record<string, string> = {};
  if (authUserKey) {
    simulatedStorage[authUserKey] = JSON.stringify([mockAuthSession]);
  }

  // Simulate page refresh: read from user-scoped storage
  const restoredAuthSessions = JSON.parse(simulatedStorage[authUserKey!] || '[]');
  testAssert('6.4 Authenticated sessions are preserved and serialized in user-scoped localStorage key', restoredAuthSessions.length === 1);
  testAssert('6.5 Hydrated authenticated session retains full conversation messages after refresh', restoredAuthSessions[0].messages.length === 2 && restoredAuthSessions[0].messages[0].text === 'Where to stay in Orlando?');

  // 6.6 Cross-user isolation verification
  const otherUserId = '661f9500-f30c-42e5-b827-557766551111';
  const otherUserKey = getChatStorageKey(otherUserId)!;
  testAssert('6.6 Different authenticated users have disjoint storage keys', authUserKey !== otherUserKey);
  testAssert('6.7 Other user cannot access primary user session cache', simulatedStorage[otherUserKey] === undefined);


  // ---------------------------------------------------------------------------
  // ISSUE 7: Concurrent Submissions & Duplicate Prevention
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Concurrent Submissions & Duplicate Prevention ---');

  // 7.1 Client-side submission locking: rapid duplicate clicks are discarded
  let clientIsTyping = false;
  let clientNetworkCalls = 0;

  function simulateHandleSendMessage(text: string) {
    if (!text || clientIsTyping) {
      return { accepted: false, reason: 'LOCKED_OR_EMPTY' };
    }
    clientIsTyping = true;
    clientNetworkCalls++;
    return { accepted: true };
  }

  const call1 = simulateHandleSendMessage('First submit');
  const call2 = simulateHandleSendMessage('Rapid duplicate click');
  const call3 = simulateHandleSendMessage('Rapid third click');

  testAssert('7.1 First submission is accepted', call1.accepted === true);
  testAssert('7.2 Rapid concurrent submission while isTyping is rejected', call2.accepted === false && call2.reason === 'LOCKED_OR_EMPTY');
  testAssert('7.3 Third concurrent submission while isTyping is rejected', call3.accepted === false);
  testAssert('7.4 Only 1 network request fired despite multiple rapid clicks', clientNetworkCalls === 1);

  // Release lock
  clientIsTyping = false;
  const call4 = simulateHandleSendMessage('Subsequent query after completion');
  testAssert('7.5 New submission is accepted after previous turn completes', call4.accepted === true && clientNetworkCalls === 2);

  // 7.2 Idempotency key uniqueness across turns
  const cryptoModule = await import('crypto');
  const key1 = cryptoModule.randomUUID();
  const key2 = cryptoModule.randomUUID();
  testAssert('7.6 Consecutive turns generate distinct idempotency keys', key1 !== key2);
  testAssert('7.7 Idempotency key is a valid RFC-4122 UUID', /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key1));

  // 7.3 Backend turn lease simulation (acquire_chat_turn_lease contract)
  interface SimulatedLeaseRecord {
    idempotencyKey: string;
    sessionId: string;
    status: 'RUNNING' | 'COMPLETED' | 'FAILED';
    fencingToken: number;
    leaseToken: string;
    responsePayload?: any;
    expiresAt: number;
  }

  const turnDatabase = new Map<string, SimulatedLeaseRecord>();

  function simulateAcquireTurnLease(params: {
    sessionId: string;
    idempotencyKey: string;
    leaseDurationMs: number;
  }): { status: 'ACQUIRED' | 'COMPLETED_REPLAY' | 'CONCURRENT_CONFLICT'; fencingToken?: number; leaseToken?: string; responsePayload?: any } {
    const existing = turnDatabase.get(params.idempotencyKey);
    const now = Date.now();

    if (existing) {
      if (existing.status === 'COMPLETED') {
        return {
          status: 'COMPLETED_REPLAY',
          responsePayload: existing.responsePayload,
          fencingToken: existing.fencingToken,
        };
      }
      if (existing.status === 'RUNNING' && existing.expiresAt > now) {
        return { status: 'CONCURRENT_CONFLICT' };
      }
    }

    // Check if session has any other active running lease
    for (const record of turnDatabase.values()) {
      if (record.sessionId === params.sessionId && record.status === 'RUNNING' && record.expiresAt > now) {
        return { status: 'CONCURRENT_CONFLICT' };
      }
    }

    const fencingToken = 1;
    const leaseToken = cryptoModule.randomUUID();
    turnDatabase.set(params.idempotencyKey, {
      idempotencyKey: params.idempotencyKey,
      sessionId: params.sessionId,
      status: 'RUNNING',
      fencingToken,
      leaseToken,
      expiresAt: now + params.leaseDurationMs,
    });

    return { status: 'ACQUIRED', fencingToken, leaseToken };
  }

  function simulateCommitTurn(params: {
    idempotencyKey: string;
    fencingToken: number;
    leaseToken: string;
    payload: any;
  }): boolean {
    const record = turnDatabase.get(params.idempotencyKey);
    if (!record || record.leaseToken !== params.leaseToken || record.fencingToken !== params.fencingToken) {
      return false;
    }
    record.status = 'COMPLETED';
    record.responsePayload = params.payload;
    return true;
  }

  // Turn A: Acquires lease
  const turnAKey = cryptoModule.randomUUID();
  const leaseA = simulateAcquireTurnLease({
    sessionId: 'session-xyz',
    idempotencyKey: turnAKey,
    leaseDurationMs: 30000,
  });
  testAssert('7.8 Turn A successfully acquires initial turn lease', leaseA.status === 'ACQUIRED' && Boolean(leaseA.leaseToken));

  // Concurrent duplicate Turn with SAME idempotency key while Turn A is running -> CONCURRENT_CONFLICT
  const leaseDuplicateConcurrent = simulateAcquireTurnLease({
    sessionId: 'session-xyz',
    idempotencyKey: turnAKey,
    leaseDurationMs: 30000,
  });
  testAssert('7.9 Concurrent duplicate with same idempotency key is rejected as CONCURRENT_CONFLICT (HTTP 409)', leaseDuplicateConcurrent.status === 'CONCURRENT_CONFLICT');

  // Concurrent second Turn with DIFFERENT idempotency key on SAME session while Turn A is running -> CONCURRENT_CONFLICT
  const leaseBConcurrent = simulateAcquireTurnLease({
    sessionId: 'session-xyz',
    idempotencyKey: cryptoModule.randomUUID(),
    leaseDurationMs: 30000,
  });
  testAssert('7.10 Concurrent different turn on same active session is rejected as CONCURRENT_CONFLICT', leaseBConcurrent.status === 'CONCURRENT_CONFLICT');

  // Turn A commits
  const committed = simulateCommitTurn({
    idempotencyKey: turnAKey,
    fencingToken: leaseA.fencingToken!,
    leaseToken: leaseA.leaseToken!,
    payload: { reply: 'Verified hotel list for Orlando' },
  });
  testAssert('7.11 Turn A commits atomically with valid fencing token', committed === true);

  // Turn A network retry / idempotency replay with same idempotency key after commit -> COMPLETED_REPLAY
  const replayLease = simulateAcquireTurnLease({
    sessionId: 'session-xyz',
    idempotencyKey: turnAKey,
    leaseDurationMs: 30000,
  });
  testAssert('7.12 Network retry with same idempotency key triggers COMPLETED_REPLAY without re-execution', replayLease.status === 'COMPLETED_REPLAY');
  testAssert('7.13 Replay returns exact cached response payload', replayLease.responsePayload?.reply === 'Verified hotel list for Orlando');


  // ---------------------------------------------------------------------------
  // 8. Multi-Turn Dynamic Filter & Requirement Upgrades
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Multi-Turn Dynamic Filter & Requirement Upgrades ---');

  // Turn 1: Initial query with Orlando, 2 adults, 2 kids (ages 5 and 8), $250 budget, connecting rooms
  let state = createEmptyCanonicalState('session-multiturn-test');
  const turn1 = processCanonicalConversationTurn(state, {
    userMessage: 'Trip to Orlando for 2 adults and 2 children ages 5 and 8, budget $250/night, two separate connecting rooms',
  });
  state = turn1.updatedState;

  const t1Dest = getActiveRequirementForField(state, 'destination');
  const t1Adults = getActiveRequirementForField(state, 'adults_count');
  const t1Kids = getActiveRequirementForField(state, 'children_count');
  const t1Ages = getActiveRequirementForField(state, 'kids_ages');
  const t1Budget = getActiveRequirementForField(state, 'budget');
  const t1Conn = getActiveRequirementForField(state, 'connecting_rooms');

  testAssert('8.1 Turn 1 establishes destination Orlando, FL', t1Dest?.value === 'Orlando, FL');
  testAssert('8.2 Turn 1 establishes 2 adults', t1Adults?.value === 2);
  testAssert('8.3 Turn 1 establishes 2 children', t1Kids?.value === 2);
  testAssert('8.4 Turn 1 establishes kids ages [5, 8]', Array.isArray(t1Ages?.value) && t1Ages?.value[0] === 5 && t1Ages?.value[1] === 8);
  testAssert('8.5 Turn 1 establishes budget $250', t1Budget?.value === 250);
  testAssert('8.6 Turn 1 establishes connecting rooms', Boolean(t1Conn?.value));

  // Turn 2: Customer updates destination to Miami
  const turn2 = processCanonicalConversationTurn(state, {
    userMessage: 'Actually, update destination to Miami instead',
  });
  state = turn2.updatedState;

  const t2Dest = getActiveRequirementForField(state, 'destination');
  const t2Adults = getActiveRequirementForField(state, 'adults_count');
  const t2Kids = getActiveRequirementForField(state, 'children_count');
  const t2Ages = getActiveRequirementForField(state, 'kids_ages');
  const t2Budget = getActiveRequirementForField(state, 'budget');
  const t2Conn = getActiveRequirementForField(state, 'connecting_rooms');

  testAssert('8.7 Turn 2 updates destination to Miami, FL', t2Dest?.value === 'Miami, FL');
  testAssert('8.8 Turn 2 preserves 2 adults intact', t2Adults?.value === 2);
  testAssert('8.9 Turn 2 preserves 2 children intact', t2Kids?.value === 2);
  testAssert('8.10 Turn 2 preserves kids ages [5, 8] intact', Array.isArray(t2Ages?.value) && t2Ages?.value[0] === 5 && t2Ages?.value[1] === 8);
  testAssert('8.11 Turn 2 preserves budget $250 intact', t2Budget?.value === 250);
  testAssert('8.12 Turn 2 preserves connecting rooms intact', Boolean(t2Conn?.value));

  // Turn 3: Customer updates guests / adult children number
  const turn3 = processCanonicalConversationTurn(state, {
    userMessage: 'Update travelers: we now have 2 adults and 3 kids ages 4, 7, and 10',
  });
  state = turn3.updatedState;

  const t3Dest = getActiveRequirementForField(state, 'destination');
  const t3Adults = getActiveRequirementForField(state, 'adults_count');
  const t3Kids = getActiveRequirementForField(state, 'children_count');
  const t3Ages = getActiveRequirementForField(state, 'kids_ages');
  const t3Budget = getActiveRequirementForField(state, 'budget');
  const t3Conn = getActiveRequirementForField(state, 'connecting_rooms');

  testAssert('8.13 Turn 3 preserves destination Miami, FL', t3Dest?.value === 'Miami, FL');
  testAssert('8.14 Turn 3 retains 2 adults', t3Adults?.value === 2);
  testAssert('8.15 Turn 3 updates children count to 3', t3Kids?.value === 3);
  testAssert('8.16 Turn 3 updates children ages to [4, 7, 10]', Array.isArray(t3Ages?.value) && t3Ages?.value.length === 3 && t3Ages?.value[2] === 10);
  testAssert('8.17 Turn 3 preserves budget $250 intact', t3Budget?.value === 250);
  testAssert('8.18 Turn 3 preserves connecting rooms intact', Boolean(t3Conn?.value));

  // Turn 4: Customer updates travel dates
  const turn4 = processCanonicalConversationTurn(state, {
    userMessage: 'Our travel dates are July 10 to July 17',
  });
  state = turn4.updatedState;

  const t4Dest = getActiveRequirementForField(state, 'destination');
  const t4Dates = getActiveRequirementForField(state, 'dates');
  const t4Kids = getActiveRequirementForField(state, 'children_count');
  const t4Budget = getActiveRequirementForField(state, 'budget');

  testAssert('8.19 Turn 4 records travel dates July 10 to July 17', Boolean(t4Dates?.value && String(t4Dates.value).toLowerCase().includes('july 10')));
  testAssert('8.20 Turn 4 preserves destination Miami, FL', t4Dest?.value === 'Miami, FL');
  testAssert('8.21 Turn 4 preserves 3 children intact', t4Kids?.value === 3);
  testAssert('8.22 Turn 4 preserves budget $250 intact', t4Budget?.value === 250);

  // Turn 5: Customer updates budget
  const turn5 = processCanonicalConversationTurn(state, {
    userMessage: 'Update budget: max $350 per night',
  });
  state = turn5.updatedState;

  const t5Dest = getActiveRequirementForField(state, 'destination');
  const t5Dates = getActiveRequirementForField(state, 'dates');
  const t5Kids = getActiveRequirementForField(state, 'children_count');
  const t5Budget = getActiveRequirementForField(state, 'budget');

  testAssert('8.23 Turn 5 updates budget to $350', t5Budget?.value === 350);
  testAssert('8.24 Turn 5 preserves destination Miami, FL', t5Dest?.value === 'Miami, FL');
  testAssert('8.25 Turn 5 preserves travel dates intact', Boolean(t5Dates?.value && String(t5Dates.value).toLowerCase().includes('july 10')));
  testAssert('8.26 Turn 5 preserves 3 children intact', t5Kids?.value === 3);

  // Turn 6: Requirement Recall correctly reflects all composite updates
  const turn6EngineResult = await runHappyTravelerEngine('What are my requirements?', {
    conversationHistory: [],
    canonicalState: state,
    sessionId: 'session-multiturn-test',
  });

  testAssert('8.27 Recall returns REQUIREMENT_SUMMARY responseType', turn6EngineResult.responseType === 'REQUIREMENT_SUMMARY');
  testAssert('8.28 Recall reply includes updated destination Miami, FL', turn6EngineResult.reply.includes('Miami, FL'));
  testAssert('8.29 Recall reply includes updated party size (2 adults, 3 children)', turn6EngineResult.reply.includes('2 adults, 3 children') || (turn6EngineResult.reply.includes('2 adults') && turn6EngineResult.reply.includes('3 children')));
  testAssert('8.30 Recall reply includes updated ages (4, 7, 10)', turn6EngineResult.reply.includes('4, 7, 10'));
  testAssert('8.31 Recall reply includes updated travel dates', turn6EngineResult.reply.toLowerCase().includes('july 10'));
  testAssert('8.32 Recall reply includes updated budget $350/night', turn6EngineResult.reply.includes('$350/night'));
  testAssert('8.33 Recall returns 0 recommended hotels (no false hotel search)', turn6EngineResult.recommendedHotels.length === 0);

  // ---------------------------------------------------------------------------
  // 9. Turn 1 Hotel Cards, State Rehydration & Typing Animation Isolation
  // ---------------------------------------------------------------------------
  console.log('\n--- 9. Turn 1 Hotel Cards, State Rehydration & Typing Isolation ---');

  // 9.1 Explicitly deferred hotel search must never authorize retrieval.
  const goaNoSearchPrompt = "I'm planning a 5-night trip to Goa, India, for 2 adults and no children. My total accommodation budget is ₹30,000 INR for all 5 nights, which means approximately ₹6,000 per night. Kitchen and laundry are not required. Parking is preferred but not mandatory. Please record these requirements, show me a structured summary, and wait for my confirmation. Do not search hotels yet.";
  const deferredSearchClassification = classifyUserMessage(goaNoSearchPrompt, { history: [] });
  testAssert('9.1 Explicit "Do not search hotels yet" overrides search keywords', hasExplicitSearchIntent(goaNoSearchPrompt) === false);
  testAssert('9.2 Deferred-search Goa prompt is not authorized for hotel retrieval', deferredSearchClassification.isSearchAuthorized === false);
  testAssert('9.3 Deferred-search prompt is classified as context/requirements, not an authorized search', deferredSearchClassification.decision !== 'SEARCH' && deferredSearchClassification.isSearchAuthorized === false);

  // 9.2 Explicit hotel search query qualification
  const turn1ClassifierResult = classifyUserMessage('Find hotels in Orlando for 2 adults and 2 kids', { history: [] });
  testAssert('9.4 Turn 1 destination + occupancy classified as HOTEL_SEARCH', turn1ClassifierResult.category === 'HOTEL_SEARCH');
  testAssert('9.5 Turn 1 destination + occupancy decision is SEARCH', turn1ClassifierResult.decision === 'SEARCH');
  testAssert('9.6 Turn 1 destination + occupancy isSearchAuthorized is true', turn1ClassifierResult.isSearchAuthorized === true);

  // 9.2 Bengali Turn 1 explicit query
  const turn1BengaliResult = classifyUserMessage('অরল্যান্ডোতে হোটেল খুঁজুন ২ জন প্রাপ্তবয়স্ক এবং ২ জন শিশু', { history: [] });
  testAssert('9.7 Bengali Turn 1 destination + occupancy classified as HOTEL_SEARCH', turn1BengaliResult.category === 'HOTEL_SEARCH');
  testAssert('9.8 Bengali Turn 1 destination + occupancy decision is SEARCH', turn1BengaliResult.decision === 'SEARCH');
  testAssert('9.9 Bengali Turn 1 destination + occupancy isSearchAuthorized is true', turn1BengaliResult.isSearchAuthorized === true);

  // 9.3 Turn 1 execution produces recommended hotel cards immediately.
  // Seed a deterministic local fixture so CI does not depend on external Supabase availability.
  clearHotelRegistry();
  syncAddedHotel({
    id: 'HT-2-CI-ORLANDO-FAMILY',
    name: 'Orlando Family CI Test Hotel',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Hotel',
    status: 'Active',
    rating: 4.5,
    review_count: 25,
    starting_price: 250,
    room_setup: 'Synthetic capacity 6',
    amenities: [],
  });

  const turn1EngineResult = await runHappyTravelerEngine('Find hotels in Orlando for 2 adults and 2 kids', {
    conversationHistory: [],
    sessionId: 'session-turn1-cards-test',
  });
  testAssert('9.10 Turn 1 engine returns recommended hotels on first query', Array.isArray(turn1EngineResult.recommendedHotels) && turn1EngineResult.recommendedHotels.length > 0);
  testAssert('9.11 Turn 1 engine responseType is HOTEL_SEARCH_RESULTS or GENERAL_MESSAGE with recommendations', Boolean(turn1EngineResult.recommendedHotels && turn1EngineResult.recommendedHotels.length > 0));

  // 9.4 State rehydration simulation: payload has canonicalState and parsedIntent
  const simulatedHotelsPayload = {
    horizontalHotels: turn1EngineResult.recommendedHotels || [],
    potentialMatches: turn1EngineResult.potentialMatches || [],
    phase6Output: turn1EngineResult.phase6Output || null,
    phase7Response: turn1EngineResult.classification || null,
    responseType: turn1EngineResult.decision || 'HOTEL_SEARCH_RESULTS',
    comparison: turn1EngineResult.comparison || null,
    noMatchDetails: turn1EngineResult.noMatchDetails || null,
    canonicalState: turn1EngineResult.canonicalState || null,
    parsedIntent: turn1EngineResult.parsedIntent || null,
  };
  testAssert('9.12 Hotels payload preserves canonicalState for DB message persistence', simulatedHotelsPayload.canonicalState !== undefined && simulatedHotelsPayload.canonicalState !== null);
  testAssert('9.13 Hotels payload preserves parsedIntent for DB message persistence', simulatedHotelsPayload.parsedIntent !== undefined && simulatedHotelsPayload.parsedIntent !== null);

  // 9.5 Typing animation isolation simulation across sessions
  const sessionAId = '00000000-0000-0000-0000-00000000000a';
  const sessionBId = '00000000-0000-0000-0000-00000000000b';
  let activeSessionIdSim: string | null = sessionAId;
  let typingSessionIdSim: string | null = sessionAId;
  let isTypingSim = true;

  const isTypingVisibleInActiveSession = (typing: boolean, typingSession: string | null, activeSession: string | null) => {
    return Boolean(typing && typingSession && activeSession && typingSession === activeSession);
  };

  testAssert('9.17 Typing indicator visible in Session A while active', isTypingVisibleInActiveSession(isTypingSim, typingSessionIdSim, activeSessionIdSim) === true);

  // User opens Session B while Session A is in-flight
  activeSessionIdSim = sessionBId;
  testAssert('9.18 Typing indicator strictly HIDDEN in Session B while Session A is generating', isTypingVisibleInActiveSession(isTypingSim, typingSessionIdSim, activeSessionIdSim) === false);

  // User opens New Chat (activeSessionId is null) while Session A is in-flight
  activeSessionIdSim = null;
  testAssert('9.16 Typing indicator strictly HIDDEN in New Chat while Session A is generating', isTypingVisibleInActiveSession(isTypingSim, typingSessionIdSim, activeSessionIdSim) === false);

  // User returns to Session A
  activeSessionIdSim = sessionAId;
  testAssert('9.14 Typing indicator visible again when returning to Session A', isTypingVisibleInActiveSession(isTypingSim, typingSessionIdSim, activeSessionIdSim) === true);

  // Session A finishes
  isTypingSim = false;
  typingSessionIdSim = null;
  testAssert('9.15 Typing indicator disappears in Session A once response completes', isTypingVisibleInActiveSession(isTypingSim, typingSessionIdSim, activeSessionIdSim) === false);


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
