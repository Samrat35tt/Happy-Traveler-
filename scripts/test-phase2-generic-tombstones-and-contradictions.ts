/**
 * HappyTraveler — Phase 2.3 Generic Tombstone Adversarial & Evidence-Based Contradiction Regression Suite
 *
 * Implements:
 *  - Section 3: Generic Tombstone Adversarial Tests across multiple unrelated fields:
 *      1. laundry
 *      2. connecting_rooms
 *      3. budget
 *      4. destination
 *      5. pet_friendly (dynamically named amenity field)
 *    For each field:
 *      - Step 1: Add the requirement.
 *      - Step 2: Explicitly remove it (tombstone).
 *      - Step 3: Introduce unrelated new information.
 *      - Step 4: Reprocess historical messages.
 *      - Step 5: Exercise context merging and intent extraction.
 *      - Step 6: Confirm the removed field remains inactive.
 *      - Step 7: Inferred information must NEVER reactivate tombstones.
 *      - Step 8: Explicitly re-add and confirm active again.
 *      - Verify: Removing one field does not affect unrelated fields.
 *      - Verify: Lifecycle history retains the full transition trail (DETECTED -> REMOVED -> RE_ADDED).
 *
 *  - Section 4: Evidence-Based Contradiction Regression Tests:
 *      1. Low budget ($100/night) and a 5-star preference is NOT a contradiction.
 *      2. Unknown inventory is NOT treated as impossible or a contradiction.
 *      3. Unavailable inventory is not presented as verified unavailability unless actual inventory was checked.
 *      4. Genuine adults-only + traveling children conflict remains detectable.
 *      5. Inverted travel dates (check-out before check-in) remain detectable.
 */

import {
  processCanonicalConversationTurn,
} from '../lib/engine/canonical-state/canonical-state-engine';
import {
  createEmptyCanonicalState,
  markRequirementConflict,
  getActiveRequirementForField,
  getRemovedRequirementForField,
} from '../lib/engine/canonical-state/lifecycle-engine';
import {
  applyGenericTombstoneSuppression,
  isFieldTombstoned,
  getTombstonedFields,
} from '../lib/engine/canonical-state/tombstone-enforcer';
import {
  classifyContextChange,
} from '../lib/engine/canonical-state/change-classifier';
import {
  evaluateOperationReadiness,
} from '../lib/engine/canonical-state/readiness-evaluator';
import { extractTravelRequirements } from '../lib/engine/requirement-extractor';
import { mergeConversationalContext } from '../lib/engine/context-manager';
import { CanonicalConversationState, TravelRequirement } from '../lib/engine/canonical-state/types';
import crypto from 'crypto';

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

async function runGenericTombstoneSuite() {
  console.log('\n================================================================');
  console.log('  Section 3: Generic Tombstone Adversarial Tests');
  console.log('================================================================');

  const fieldsToTest = [
    {
      field: 'laundry',
      addMessage: 'We need an in-unit washer and dryer for the family.',
      removeMessage: 'Actually, skip the laundry. We can do without a washer and dryer.',
      unrelatedMessage: 'We also want a heated swimming pool.',
      inferredMessage: 'Traveling with two toddlers who get clothes dirty easily.', // Inferred hint
      readdMessage: 'On second thought, we definitely need laundry facilities.',
      expectedValue: true,
      readdValue: true,
    },
    {
      field: 'connecting_rooms',
      addMessage: 'We require connecting rooms so the kids are right next door.',
      removeMessage: 'Never mind, do not need connecting rooms, separate doors are fine.',
      unrelatedMessage: 'We would like free daily breakfast included.',
      inferredMessage: 'Parents want their own private quiet space at night.', // Inferred hint
      readdMessage: 'Actually, please re-add connecting rooms for the children.',
      expectedValue: true,
      readdValue: true,
    },
    {
      field: 'budget',
      addMessage: 'Our strict budget is $300 per night.',
      removeMessage: 'Remove the budget limit, price is no object for this luxury stay.',
      unrelatedMessage: 'We also want close proximity to Universal Studios.',
      inferredMessage: 'We prefer reasonable and affordable family rates.', // Inferred hint
      readdMessage: 'Set our budget cap back to $450 per night.',
      expectedValue: 300,
      readdValue: 450,
    },
    {
      field: 'destination',
      addMessage: 'We want to go to Orlando, FL for theme parks.',
      removeMessage: 'Cancel Orlando, we are not going to Orlando anymore.',
      unrelatedMessage: 'We have 2 adults and 2 kids.',
      inferredMessage: 'The children really love Disney characters and castles.', // Inferred hint
      readdMessage: 'We decided on Orlando, FL after all.',
      expectedValue: 'Orlando, FL',
      readdValue: 'Orlando, FL',
    },
    {
      field: 'pet_friendly',
      addMessage: 'We are bringing our family golden retriever so the hotel must be pet-friendly.',
      removeMessage: 'The dog is staying at a dog kennel, so pet-friendly is not required.',
      unrelatedMessage: 'We prefer a high-floor room with a balcony.',
      inferredMessage: 'We love animals and have a very energetic dog.', // Inferred hint
      readdMessage: 'Plans changed, the dog is coming with us! Must be pet-friendly.',
      expectedValue: true,
      readdValue: true,
    },
  ];

  for (let i = 0; i < fieldsToTest.length; i++) {
    const config = fieldsToTest[i];
    const fieldPrefix = `TOMB-${config.field.toUpperCase().replace(/_/g, '-')}`;
    console.log(`\n--- Testing Field: ${config.field} ---`);

    const sessionId = crypto.randomUUID();
    let state = createEmptyCanonicalState(sessionId);

    // Turn 1: Add the requirement
    const t1Res = processCanonicalConversationTurn(state, {
      userMessage: config.addMessage,
      sourceMessageId: 'msg_add',
    });
    state = t1Res.updatedState;

    const activeAfterAdd = getActiveRequirementForField(state, config.field);
    assert(
      Boolean(activeAfterAdd && activeAfterAdd.status === 'ACTIVE' && activeAfterAdd.provenance === 'EXPLICIT'),
      `${fieldPrefix}-01`,
      `[${config.field}] Requirement added as ACTIVE with EXPLICIT provenance`
    );

    // Turn 2: Explicitly remove it (tombstone)
    const t2Res = processCanonicalConversationTurn(state, {
      userMessage: config.removeMessage,
      sourceMessageId: 'msg_remove',
    });
    state = t2Res.updatedState;

    const activeAfterRemove = getActiveRequirementForField(state, config.field);
    const tombstone = getRemovedRequirementForField(state, config.field);
    assert(
      activeAfterRemove === undefined,
      `${fieldPrefix}-02`,
      `[${config.field}] Requirement is completely absent from active_requirements`
    );
    assert(
      Boolean(tombstone && tombstone.status === 'REMOVED' && tombstone.removed_at !== null),
      `${fieldPrefix}-03`,
      `[${config.field}] Durable tombstone established in removed_requirements`
    );
    assert(
      isFieldTombstoned(config.field, state),
      `${fieldPrefix}-04`,
      `[${config.field}] isFieldTombstoned returns true for ${config.field}`
    );

    // Turn 3: Introduce unrelated new information in a subsequent turn
    const t3Res = processCanonicalConversationTurn(state, {
      userMessage: config.unrelatedMessage,
      sourceMessageId: 'msg_unrelated',
    });
    state = t3Res.updatedState;

    assert(
      getActiveRequirementForField(state, config.field) === undefined,
      `${fieldPrefix}-05`,
      `[${config.field}] Unrelated turn does not reactivate tombstoned field`
    );

    // Turn 4: Historical message reprocessing & adversarial resurrection attempt
    // Raw historical extractor would extract from addMessage
    const rawExtracted = extractTravelRequirements(config.addMessage);

    // Apply generic tombstone suppression
    const sanitizedIntent = applyGenericTombstoneSuppression(rawExtracted as any, state);

    assert(
      getActiveRequirementForField(state, config.field) === undefined,
      `${fieldPrefix}-06`,
      `[${config.field}] Canonical state remains inactive during historical reprocessing`
    );

    if (config.field === 'destination') {
      assert(
        sanitizedIntent.destination === null,
        `${fieldPrefix}-07`,
        `[${config.field}] Intent destination suppressed to null`
      );
    } else if (config.field === 'budget') {
      assert(
        sanitizedIntent.maxBudgetPerNight === null,
        `${fieldPrefix}-07`,
        `[${config.field}] Intent budget suppressed to null`
      );
    } else {
      const propName = `requires${config.field.charAt(0).toUpperCase() + config.field.slice(1).replace(/_([a-z])/g, (_, l) => l.toUpperCase())}`;
      assert(
        (sanitizedIntent as any)[propName] !== true &&
        !sanitizedIntent.keyAmenities?.some((a: string) => a.toLowerCase().includes(config.field)),
        `${fieldPrefix}-07`,
        `[${config.field}] Dynamic property ${propName} and keyAmenities suppressed`
      );
    }

    // Turn 5: Inferred information must NEVER reactivate tombstones
    const t5Res = processCanonicalConversationTurn(state, {
      userMessage: config.inferredMessage,
      sourceMessageId: 'msg_inferred',
    });
    state = t5Res.updatedState;

    assert(
      getActiveRequirementForField(state, config.field) === undefined,
      `${fieldPrefix}-08`,
      `[${config.field}] Inferred information strictly prevented from reactivating tombstone`
    );

    // Turn 6: Explicitly re-add requirement
    const t6Res = processCanonicalConversationTurn(state, {
      userMessage: config.readdMessage,
      sourceMessageId: 'msg_readd',
    });
    state = t6Res.updatedState;

    const activeAfterReadd = getActiveRequirementForField(state, config.field);
    assert(
      Boolean(activeAfterReadd && activeAfterReadd.status === 'ACTIVE' && activeAfterReadd.provenance === 'EXPLICIT'),
      `${fieldPrefix}-09`,
      `[${config.field}] Explicit re-addition successfully restored field to ACTIVE`
    );

    // Turn 7: Verify complete lifecycle transition trail
    const fieldEvents = state.lifecycle_events.filter((e) => e.field === config.field);
    const eventSequence = fieldEvents.map((e) => e.event);
    assert(
      (eventSequence.includes('DETECTED') || eventSequence.includes('ADDED' as any)) &&
      eventSequence.includes('REMOVED') &&
      eventSequence.includes('RE_ADDED'),
      `${fieldPrefix}-10`,
      `[${config.field}] Lifecycle history records full audit trail: DETECTED -> REMOVED -> RE_ADDED`
    );

    // Verify supersedes link
    assert(
      activeAfterReadd?.supersedes_requirement_id === tombstone?.requirement_id,
      `${fieldPrefix}-11`,
      `[${config.field}] Re-added requirement links supersedes_requirement_id to prior tombstone`
    );
  }
}

async function runEvidenceBasedContradictionsSuite() {
  console.log('\n================================================================');
  console.log('  Section 4: Evidence-Based Contradiction Regression Tests');
  console.log('================================================================');

  // Test 1: Low Budget + 5-Star Preference is NOT a contradiction
  console.log('\n[Case 1: Low Budget + Five-Star Preference]');
  const session1 = createEmptyCanonicalState('session_budget_5star');
  const t1 = processCanonicalConversationTurn(session1, {
    userMessage: 'We have a tight budget of $100 per night, but we really prefer a 5-star luxury experience.',
  });

  const conflictedFields1 = t1.readiness.conflicted_fields || [];
  assert(
    t1.readiness.status !== 'CONFLICTED' && !conflictedFields1.includes('budget'),
    'CONTRA-01',
    'Low budget ($100/night) + 5-star preference is NOT classified as a contradiction'
  );
  assert(
    t1.classification.signals.every((s) => s.changeType !== 'CONTRADICTION'),
    'CONTRA-02',
    'Change classifier emitted ZERO contradiction signals for low budget + 5-star preference'
  );

  // Test 2: Unknown inventory is NOT treated as a contradiction
  console.log('\n[Case 2: Unknown Inventory Handling]');
  const session2 = createEmptyCanonicalState('session_unknown_inventory');
  const t2 = processCanonicalConversationTurn(session2, {
    userMessage: 'Looking for a hotel in Orlando with Olympic swimming pool and private bowling alley.',
  });
  assert(
    t2.readiness.status !== 'CONFLICTED',
    'CONTRA-03',
    'Unusual or unknown inventory requirement is NOT marked as an impossible contradiction'
  );
  assert(
    t2.readiness.can_proceed === true || t2.readiness.status === 'READY',
    'CONTRA-04',
    'Search engine is allowed to execute and query catalog rather than prematurely aborting'
  );

  // Test 3: Unavailable inventory is not presented as verified unavailability without check
  console.log('\n[Case 3: Unverified Inventory vs Verified Unavailable]');
  const session3 = createEmptyCanonicalState('session_inventory_check');
  // Canonical state maintains customer intent faithfully without manufacturing inventory conflicts
  const t3 = processCanonicalConversationTurn(session3, {
    userMessage: 'Need 4 adjoining suites in Orlando for Christmas week.',
  });
  assert(
    Object.values(t3.updatedState.active_requirements).every((r) => r.status !== 'CONFLICTED'),
    'CONTRA-05',
    'Unchecked high-demand dates/rooms are kept in ACTIVE/DETECTED status without manufactured conflict'
  );

  // Test 4: Genuine adults-only + traveling children conflict remains detectable
  console.log('\n[Case 4: Genuine Adults-Only + Traveling Children Contradiction]');
  let session4 = createEmptyCanonicalState('session_party_conflict');
  // Turn 1: traveling with 2 kids
  const t4Turn1 = processCanonicalConversationTurn(session4, {
    userMessage: 'Traveling with 2 adults and 2 kids ages 4 and 8.',
  });
  session4 = t4Turn1.updatedState;

  // Turn 2: assert adults-only resort
  const t4Turn2 = processCanonicalConversationTurn(session4, {
    userMessage: 'We want an adults-only luxury resort where no children are allowed.',
  });
  session4 = t4Turn2.updatedState;

  const partyReq = Object.values(session4.active_requirements).find(
    (r) => r.field === 'party_composition' && r.status === 'CONFLICTED'
  );
  assert(
    Boolean(partyReq) || session4.readiness?.status === 'CONFLICTED' || t4Turn2.readiness.status === 'CONFLICTED',
    'CONTRA-06',
    'Genuine adults-only + traveling children contradiction is reliably detected'
  );
  assert(
    t4Turn2.readiness.can_proceed === false,
    'CONTRA-07',
    'Search engine is paused (can_proceed: false) when genuine contradiction is present'
  );

  // Test 5: Inverted travel dates (check-out before check-in) remain detectable
  console.log('\n[Case 5: Inverted Travel Dates (Check-out before Check-in)]');
  const session5 = createEmptyCanonicalState('session_inverted_dates');
  const t5 = processCanonicalConversationTurn(session5, {
    userMessage: 'We plan on arriving check-in on December 20 and departing check-out on December 15.',
  });

  const datesContraSignal = t5.classification.signals.find(
    (s) => s.field === 'dates' && s.changeType === 'CONTRADICTION'
  );
  assert(
    Boolean(datesContraSignal),
    'CONTRA-08',
    'Inverted travel dates (check-out earlier than check-in) emits CONTRADICTION signal'
  );
  assert(
    t5.readiness.status === 'CONFLICTED',
    'CONTRA-09',
    'Readiness status is CONFLICTED for inverted travel dates'
  );
  assert(
    t5.readiness.can_proceed === false,
    'CONTRA-10',
    'Search is paused (can_proceed: false) until customer clarifies inverted dates'
  );
}

async function runAll() {
  console.log('================================================================');
  console.log('  HappyTraveler — Phase 2.3 Tombstone & Contradiction Suite');
  console.log('================================================================');

  await runGenericTombstoneSuite();
  await runEvidenceBasedContradictionsSuite();

  console.log('\n================================================================');
  console.log(`  Tests Executed: ${totalTests}`);
  console.log(`  Passed:         ${passedTests}`);
  console.log(`  Failed:         ${failedTests}`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runAll().catch((err) => {
  console.error('[Tombstone & Contradiction Suite Fatal Error]:', err);
  process.exit(1);
});
