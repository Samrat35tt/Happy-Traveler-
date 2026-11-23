/**
 * HappyTraveler — Phase 2: Complete Remediation Verification Suite
 * 
 * Comprehensive regression tests verifying fixes for all 15 confirmed QA failures
 * and the mandatory test groups specified in the Master Engineering Prompt.
 */

import {
  resolveConversationTurn,
  ensureCanonicalContext,
  adaptContextToCanonicalState,
} from '../lib/conversation-intelligence';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import {
  isRequirementRecallRequest,
  hasExplicitSearchIntent,
  classifyUserMessage,
} from '../lib/engine/input-classifier';
import { extractRequirementsFromMessage } from '../lib/conversation-intelligence/extraction/requirement-extractor';
import {
  extractTripEntities,
  normalizeBengaliDigitsAndWords,
} from '../lib/conversation-intelligence/extraction/entity-extractor';
import { mergeContextEntities } from '../lib/conversation-intelligence/context/context-merger';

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

async function runComprehensiveVerification() {
  console.log('========================================================================');
  console.log('🧪 HAPPYTRAVELER PHASE 2: 15 QA FAILURES & REGRESSION SUITE');
  console.log('========================================================================\n');

  const sessionId = 'test-remediation-session-' + Date.now();

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 1: Adding children or children's ages triggers hotel retrieval
  // ────────────────────────────────────────────────────────────────────────────
  console.log('--- QA Failure 1: Adding children must not trigger hotel retrieval ---');
  {
    const classification = classifyUserMessage('We have two adults and two children, ages 4 and 9', {
      history: [{ role: 'user', content: 'We want to visit Orlando' }, { role: 'assistant', content: 'Noted!' }],
    });
    assert(classification.isSearchAuthorized === false, 'isSearchAuthorized is false when providing children and ages');

    const turn1 = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_1',
      userMessage: 'We are planning a trip to Orlando for Dec 15 to 22.',
    });
    const state1 = adaptContextToCanonicalState(turn1);

    const result = await runHappyTravelerEngine('There will be two adults and two children, ages 4 and 9.', {
      canonicalState: state1,
      conversationHistory: [{ role: 'user', content: 'We are planning a trip to Orlando for Dec 15 to 22.' }],
    });
    assert(result.recommendedHotels.length === 0, 'Zero hotel recommendations returned on adding children/ages');
    assert(result.responseType === 'REQUIREMENT_SUMMARY', 'Response type is REQUIREMENT_SUMMARY');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 2: Requirement-recall requests trigger hotel retrieval
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 2: Requirement-recall must not trigger hotel retrieval ---');
  {
    const queries = [
      'What are my confirmed trip requirements so far?',
      'Summarize our trip requirements',
      'What are my requirements so far?',
      'Review requirements',
      'What are our current parameters?',
    ];
    for (const q of queries) {
      assert(isRequirementRecallRequest(q), `Matches recall detector: "${q}"`);
      const classification = classifyUserMessage(q, {
        history: [{ role: 'user', content: 'Trip to Orlando' }],
      });
      assert(classification.isSearchAuthorized === false, `isSearchAuthorized is false for recall: "${q}"`);
    }
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 3: Free breakfast preference updates trigger hotel retrieval
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 3: Breakfast updates must not trigger hotel retrieval ---');
  {
    const classification = classifyUserMessage('Free breakfast is mandatory for our family.', {
      history: [{ role: 'user', content: 'Trip to Orlando' }],
    });
    assert(classification.isSearchAuthorized === false, 'isSearchAuthorized is false on breakfast update');

    const result = await runHappyTravelerEngine('Free breakfast is mandatory for our family.', {
      canonicalState: {
        session_id: sessionId,
        version: 1,
        active_requirements: {
          req_dest: {
            requirement_id: 'req_dest',
            field: 'destination',
            value: 'Orlando',
            priority: 'MUST_HAVE',
            status: 'ACTIVE',
            provenance: 'EXPLICIT',
            confidence: 1.0,
            source_message_id: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            confirmed_at: null,
            removed_at: null,
            supersedes_requirement_id: null,
          },
        },
        removed_requirements: {},
        history: [],
      },
      conversationHistory: [{ role: 'user', content: 'Trip to Orlando' }],
    });
    assert(result.recommendedHotels.length === 0, 'Zero hotel recommendations on breakfast update');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 4: Removing swimming pool triggers hotel retrieval
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 4: Removing swimming pool must not trigger hotel retrieval ---');
  {
    const classification = classifyUserMessage('We no longer need a swimming pool.', {
      history: [{ role: 'user', content: 'Trip to Orlando' }],
    });
    assert(classification.isSearchAuthorized === false, 'isSearchAuthorized is false on pool removal');

    const result = await runHappyTravelerEngine('We no longer need a swimming pool.', {
      canonicalState: {
        session_id: sessionId,
        version: 1,
        active_requirements: {
          req_dest: {
            requirement_id: 'req_dest',
            field: 'destination',
            value: 'Orlando',
            priority: 'MUST_HAVE',
            status: 'ACTIVE',
            provenance: 'EXPLICIT',
            confidence: 1.0,
            source_message_id: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            confirmed_at: null,
            removed_at: null,
            supersedes_requirement_id: null,
          },
          req_pool: {
            requirement_id: 'req_pool',
            field: 'pool',
            value: true,
            priority: 'MUST_HAVE',
            status: 'ACTIVE',
            provenance: 'EXPLICIT',
            confidence: 1.0,
            source_message_id: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            confirmed_at: null,
            removed_at: null,
            supersedes_requirement_id: null,
          },
        },
        removed_requirements: {},
        history: [],
      },
      conversationHistory: [{ role: 'user', content: 'Trip to Orlando' }],
    });
    assert(result.recommendedHotels.length === 0, 'Zero hotel recommendations on pool removal');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 5: Bengali destination and budget updates trigger hotel retrieval
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 5: Bengali context updates must not trigger hotel retrieval ---');
  {
    const bengaliInputs = [
      'আমরা কক্সবাজার যাব।',
      'আমাদের বাজেট ১,৮০০ ডলার।',
      'আমাদের দুটো বাচ্চা আছে, বয়স ৪ এবং ৯।',
      'আমাদের আর কিচেন লাগবে না।',
    ];
    for (const bMsg of bengaliInputs) {
      const classification = classifyUserMessage(bMsg, {
        history: [{ role: 'user', content: 'ভ্রমণ' }],
      });
      assert(classification.isSearchAuthorized === false, `Bengali input isSearchAuthorized is false: "${bMsg}"`);
    }
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 6: "The younger child is actually 5" fails to update child age
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 6: Updating younger child age preserves older child ---');
  {
    // Initial state: 2 kids, ages 4 and 9
    const initialTurn = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_kids_init',
      userMessage: 'We have two children, ages 4 and 9.',
    });
    assert(initialTurn.context.travelers?.value.children_count === 2, 'Initial children count is 2');
    const initAges = initialTurn.context.travelers?.value.children.map((c) => c.age);
    assert(JSON.stringify(initAges) === JSON.stringify([4, 9]), 'Initial children ages are [4, 9]');

    // Follow-up: "The younger child is actually 5"
    const updateTurn = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_kids_update',
      userMessage: 'The younger child is actually 5.',
      existingContext: initialTurn,
    });

    const updatedChildren = updateTurn.context.travelers?.value.children || [];
    assert(updatedChildren.length === 2, 'Still exactly 2 children after younger child update');
    assert(updateTurn.context.travelers?.value.children_count === 2, 'Children count remains 2');

    const ages = updatedChildren.map((c) => c.age).sort((a, b) => (a ?? 0) - (b ?? 0));
    assert(JSON.stringify(ages) === JSON.stringify([5, 9]), 'Children ages updated to [5, 9] (older child preserved!)');

    // Follow-up 2: "The older child is 10."
    const updateTurn2 = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_kids_update2',
      userMessage: 'The older child is 10.',
      existingContext: updateTurn,
    });
    const updatedChildren2 = updateTurn2.context.travelers?.value.children || [];
    const ages2 = updatedChildren2.map((c) => c.age).sort((a, b) => (a ?? 0) - (b ?? 0));
    assert(JSON.stringify(ages2) === JSON.stringify([5, 10]), 'Older child updated to 10; younger child (5) preserved!');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 7 & 13: "Kids দুটো, age 4 আর 9" becomes 1 child
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 7 & 13: Bengali mixed child count & age extraction ---');
  {
    const turnBengali = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_bengali_kids',
      userMessage: 'Kids দুটো, age 4 আর 9.',
    });
    const travelers = turnBengali.context.travelers?.value;
    assert(travelers?.children_count === 2, 'Bengali "Kids দুটো" parsed as children_count = 2');
    assert(travelers?.children.length === 2, 'Children array has exactly 2 elements');
    const ages = (travelers?.children || []).map((c) => c.age);
    assert(JSON.stringify(ages) === JSON.stringify([4, 9]), 'Ages parsed as [4, 9] with Bengali " আর " conjunction');

    // Pure Bengali: "আমাদের দুইটি সন্তান, বয়স ৪ এবং ৯"
    const turnBengali2 = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_bengali_pure',
      userMessage: 'আমাদের দুইটি সন্তান, বয়স ৪ এবং ৯।',
    });
    const travelers2 = turnBengali2.context.travelers?.value;
    assert(travelers2?.children_count === 2, 'Pure Bengali "দুইটি সন্তান" parsed as count = 2');
    const ages2 = (travelers2?.children || []).map((c) => c.age);
    assert(JSON.stringify(ages2) === JSON.stringify([4, 9]), 'Pure Bengali digits "৪ এবং ৯" normalized and parsed as [4, 9]');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 8: "We no longer need a full kitchen" does not remove kitchen
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 8: Kitchen removal with "a full kitchen" ---');
  {
    // Step 1: Add mandatory full kitchen
    const addKitchenTurn = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_kitchen_add',
      userMessage: 'We need a full kitchen for cooking.',
    });
    const activeKitchen = addKitchenTurn.requirements.find((r) => r.field === 'kitchen' && r.status !== 'REMOVED');
    assert(Boolean(activeKitchen), 'Active kitchen requirement exists');
    assert(activeKitchen?.classification === 'MUST_HAVE', 'Kitchen classified as MUST_HAVE');

    // Step 2: "We no longer need a full kitchen"
    const removeKitchenTurn = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_kitchen_remove',
      userMessage: 'We no longer need a full kitchen.',
      existingContext: addKitchenTurn,
    });

    const activeAfterRemove = removeKitchenTurn.requirements.find((r) => r.field === 'kitchen' && r.status !== 'REMOVED');
    assert(!activeAfterRemove, 'Kitchen is no longer in active requirements');

    const tombstone = removeKitchenTurn.requirements.find((r) => r.field === 'kitchen' && r.status === 'REMOVED');
    assert(Boolean(tombstone), 'Kitchen has been tombstoned with status REMOVED');

    // Negative statements should NOT extract affirmative requirements
    const extractedFromNegation = extractRequirementsFromMessage('We no longer need a full kitchen.');
    const falseKitchen = extractedFromNegation.find((r) => r.field === 'kitchen');
    assert(!falseKitchen, 'Negation does not extract an affirmative kitchen requirement');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 9: "Free breakfast is mandatory" is not retained
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 9: Free breakfast extraction and canonical retention ---');
  {
    const bfReqs = extractRequirementsFromMessage('Free breakfast is mandatory for our stay.');
    const bf = bfReqs.find((r) => r.field === 'breakfast');
    assert(Boolean(bf), 'Breakfast extracted as first-class requirement');
    assert(bf?.classification === 'MUST_HAVE', 'Breakfast classified as MUST_HAVE when user states mandatory');
    assert(bf?.value === 'FREE_BREAKFAST', 'Breakfast value is FREE_BREAKFAST');

    // Add to conversation context
    const bfTurn = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_bf',
      userMessage: 'Free breakfast is mandatory.',
    });
    const canonBf = bfTurn.requirements.find((r) => r.field === 'breakfast');
    assert(Boolean(canonBf), 'Breakfast retained in CanonicalConversationContext');
    assert(canonBf?.status === 'CONFIRMED', `Breakfast status is CONFIRMED (actual: ${canonBf?.status ?? 'missing'})`);

    // Adapts cleanly to CanonicalConversationState
    const state = adaptContextToCanonicalState(bfTurn);
    const activeStateReqs = Object.values(state.active_requirements);
    const activeBf = activeStateReqs.find((r) => r.field === 'breakfast');
    assert(Boolean(activeBf), 'Breakfast retained in active_requirements of CanonicalConversationState');
    assert(activeBf?.priority === 'MUST_HAVE', 'Breakfast priority preserved in CanonicalConversationState');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 10: "Laundry service would be useful" becomes mandatory
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 10: "would be useful" modality classification ---');
  {
    const reqsUseful = extractRequirementsFromMessage('Laundry service would be useful.');
    const laundryUseful = reqsUseful.find((r) => r.field === 'laundry');
    assert(laundryUseful?.classification === 'PREFERRED', '"Laundry service would be useful" classified as PREFERRED (not MUST_HAVE)');

    const reqsNice = extractRequirementsFromMessage('Shared guest laundry would be nice.');
    const laundryNice = reqsNice.find((r) => r.field === 'laundry');
    assert(laundryNice?.classification === 'PREFERRED', '"Shared guest laundry would be nice" classified as PREFERRED');

    const reqsOptional = extractRequirementsFromMessage('Laundry is optional.');
    const laundryOpt = reqsOptional.find((r) => r.field === 'laundry');
    assert(laundryOpt?.classification === 'PREFERRED', '"Laundry is optional" classified as PREFERRED');

    const reqsMandatory = extractRequirementsFromMessage('In-suite washer and dryer is mandatory.');
    const laundryMand = reqsMandatory.find((r) => r.field === 'laundry');
    assert(laundryMand?.classification === 'MUST_HAVE', '"In-suite washer and dryer is mandatory" classified as MUST_HAVE');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 11: "What is my current budget?" does not return recorded budget
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 11: Specific budget recall returns budget without searching ---');
  {
    assert(isRequirementRecallRequest('What is my current budget?'), 'Detector matches "What is my current budget?"');
    assert(isRequirementRecallRequest('What was our total budget?'), 'Detector matches "What was our total budget?"');
    assert(isRequirementRecallRequest('আমাদের বাজেট কত?'), 'Detector matches Bengali "আমাদের বাজেট কত?"');
    assert(isRequirementRecallRequest('আমাদের বাজেট কত বলেছিলাম?'), 'Detector matches Bengali "আমাদের বাজেট কত বলেছিলাম?"');

    const budgetState = {
      session_id: sessionId,
      version: 2,
      active_requirements: {
        req_dest: {
          requirement_id: 'req_dest',
          field: 'destination',
          value: 'Orlando',
          priority: 'MUST_HAVE' as any,
          status: 'ACTIVE' as any,
          provenance: 'EXPLICIT' as any,
          confidence: 1.0,
          source_message_id: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          confirmed_at: null,
          removed_at: null,
          supersedes_requirement_id: null,
        },
        req_budget: {
          requirement_id: 'req_budget',
          field: 'budget',
          value: 1800,
          priority: 'MUST_HAVE' as any,
          status: 'ACTIVE' as any,
          provenance: 'EXPLICIT' as any,
          confidence: 1.0,
          source_message_id: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          confirmed_at: null,
          removed_at: null,
          supersedes_requirement_id: null,
          budget_metadata: {
            amount: 1800,
            currency: 'USD',
            scope: 'TOTAL_STAY' as any,
            calculated_per_night: 257,
          },
        },
      },
      removed_requirements: {},
      history: [],
    };

    const res = await runHappyTravelerEngine('What is my current budget?', {
      canonicalState: budgetState,
      conversationHistory: [{ role: 'user', content: 'Our budget is $1,800' }],
    });
    assert(res.recommendedHotels.length === 0, 'Zero hotel recommendations on budget recall');
    assert(res.reply.includes('$1,800 total stay'), 'Reply explicitly states $1,800 total stay');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 12: Review UI changes $1,800 TOTAL_STAY into $1,800 PER_NIGHT
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failure 12: Budget scope preservation ---');
  {
    const entities = extractTripEntities('Our total accommodation budget is $1,800.');
    assert(entities.budget?.value.amount === 1800, 'Budget amount is 1800');
    assert(entities.budget?.value.scope === 'total_stay', 'Budget scope is total_stay');

    const turn = resolveConversationTurn({
      conversationId: sessionId,
      turnId: 'turn_budget_scope',
      userMessage: 'Our total accommodation budget is $1,800.',
    });
    assert(turn.context.budget?.value.scope === 'total_stay', 'Turn context preserves total_stay');

    const state = adaptContextToCanonicalState(turn);
    const activeReqs = Object.values(state.active_requirements);
    const bReq = activeReqs.find((r) => r.field === 'budget');
    assert(bReq?.budget_metadata?.scope === 'TOTAL_STAY', 'Canonical state stores scope as TOTAL_STAY');
    assert(typeof bReq?.value === 'object' && bReq.value !== null && bReq.value.amount === 1800, 'Original budget amount 1800 is preserved in structured budget value');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // QA FAILURE 14 & 15: Unrequested Kids Club and Infant Care Purge
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- QA Failures 14 & 15: Purge hardcoded and unrequested amenities ---');
  {
    // Turn without amenities
    const result = await runHappyTravelerEngine("I'm planning a vacation to Orlando for 2 adults and 2 kids ages 4 and 9.", {
      conversationHistory: [],
    });

    const amenities = result.parsedIntent.keyAmenities || [];
    assert(!amenities.includes('Kids Club'), 'Kids Club is NOT injected into keyAmenities when unrequested');
    assert(result.parsedIntent.requiresKidsClub === false, 'requiresKidsClub is false');
    assert(result.parsedIntent.requiresInfantCare === false, 'requiresInfantCare is false (not inferred from kids presence)');
    assert(result.parsedIntent.requiresCrib === false, 'requiresCrib is false');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // AFFIRMATIVE SEARCH: Explicit hotel search still executes
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Affirmative Search Verification: Explicit search is authorized ---');
  {
    assert(hasExplicitSearchIntent('Find matching hotels'), 'Matches explicit search: "Find matching hotels"');
    assert(hasExplicitSearchIntent('Search hotels in Orlando'), 'Matches explicit search: "Search hotels in Orlando"');
    assert(hasExplicitSearchIntent('Show me available accommodations'), 'Matches explicit search: "Show me available accommodations"');
    assert(hasExplicitSearchIntent('হোটেল খুঁজুন'), 'Matches Bengali explicit search: "হোটেল খুঁজুন"');

    const classification = classifyUserMessage('Find matching hotels', {
      currentIntent: { destination: 'Orlando' } as any,
      history: [{ role: 'user', content: 'Trip to Orlando' }],
    });
    assert(classification.category === 'HOTEL_SEARCH', 'Classified as HOTEL_SEARCH');
    assert(classification.decision === 'SEARCH', 'Decision is SEARCH');
    assert(classification.isSearchAuthorized === true, 'isSearchAuthorized is TRUE for explicit search');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // CANONICAL STATE INTEGRITY: Stable IDs & Adapter Roundtrips
  // ────────────────────────────────────────────────────────────────────────────
  console.log('\n--- Canonical State Integrity: Stable IDs & Roundtrip ---');
  {
    const turn = resolveConversationTurn({
      conversationId: 'stable-sess-1',
      turnId: 'turn_stable',
      userMessage: 'We need a full kitchen and free parking.',
    });
    const state1 = adaptContextToCanonicalState(turn);
    const state2 = adaptContextToCanonicalState(turn);

    const ids1 = Object.keys(state1.active_requirements).sort();
    const ids2 = Object.keys(state2.active_requirements).sort();
    assert(JSON.stringify(ids1) === JSON.stringify(ids2), 'Requirement IDs are deterministic and stable across calls (no Date.now() drift)');

    // Ensure reconstructed context preserves fields
    const reconstructed = ensureCanonicalContext(state1, 'stable-sess-1');
    assert(reconstructed.requirements.length === turn.requirements.length, 'All requirements survive roundtrip');
    const reconstructedKitchen = reconstructed.requirements.find((r) => r.field === 'kitchen');
    assert(reconstructedKitchen?.value === 'FULL_KITCHEN', 'Full kitchen survives roundtrip');
  }

  console.log('\n========================================================================');
  console.log(`📊 PHASE 2 REGRESSION SUMMARY: ${passedTests} / ${totalTests} Passed (${Math.round((passedTests / totalTests) * 100)}% SUCCESS)`);
  console.log('========================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runComprehensiveVerification().catch((err) => {
  console.error('Fatal Verification Failure:', err);
  process.exit(1);
});
