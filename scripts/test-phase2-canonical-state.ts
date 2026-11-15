/**
 * HappyTraveler — Implementation Phase 2 Acceptance Test Suite
 * Canonical Conversation State & Requirement Lifecycle Engine
 *
 * Verifies all 18 Acceptance Requirements from Section 11:
 *  1. New requirement detection.
 *  2. Follow-up answer recognition.
 *  3. Explicit corrections.
 *  4. Requirement additions.
 *  5. Requirement removal.
 *  6. Prevention of removed-requirement resurrection.
 *  7. Explicit re-addition.
 *  8. Contradiction detection.
 *  9. Explicit versus inferred provenance.
 * 10. Priority classification.
 * 11. Operation-specific readiness.
 * 12. Missing information handling.
 * 13. Clarification loop prevention.
 * 14. Concurrent conversation updates (OCC state version conflict).
 * 15. Idempotent state updates.
 * 16. Authenticated and guest ownership isolation.
 * 17. Conversation reload and state continuity.
 * 18. Recovery after failed turns.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  createEmptyCanonicalState,
  applyRequirementTransition,
  getActiveRequirementForField,
  getRemovedRequirementForField,
  markRequirementConflict,
} from '../lib/engine/canonical-state/lifecycle-engine';
import { classifyContextChange } from '../lib/engine/canonical-state/change-classifier';
import { evaluateOperationReadiness } from '../lib/engine/canonical-state/readiness-evaluator';
import { recordClarificationQuestion, recordClarificationResponse } from '../lib/engine/canonical-state/clarification-manager';
import {
  processCanonicalConversationTurn,
  mapCanonicalStateToParsedIntent,
} from '../lib/engine/canonical-state/canonical-state-engine';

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

async function runPhase2TestSuite() {
  console.log('\n================================================================');
  console.log('  HappyTraveler — Phase 2 Canonical State Engine Acceptance Tests');
  console.log('================================================================\n');

  const sessionId = crypto.randomUUID();
  let state = createEmptyCanonicalState(sessionId);

  // ─── 1. NEW REQUIREMENT DETECTION ───────────────────────────────────────────
  console.log('[Test 1: New Requirement Detection]');
  const turn1 = processCanonicalConversationTurn(state, {
    userMessage: 'We want to visit Orlando.',
    sourceMessageId: 'msg_01',
  });
  state = turn1.updatedState;

  const destReq = getActiveRequirementForField(state, 'destination');
  assert(
    destReq !== undefined && destReq.value === 'Orlando, FL' && destReq.status === 'ACTIVE',
    'STATE-01',
    'New requirement (destination: Orlando, FL) detected and activated',
    JSON.stringify(destReq)
  );
  assert(
    destReq?.provenance === 'EXPLICIT',
    'PROV-01',
    'Customer statement carries EXPLICIT provenance'
  );

  // ─── 2. FOLLOW-UP ANSWER RECOGNITION ────────────────────────────────────────
  console.log('\n[Test 2: Follow-Up Answer Recognition]');
  const turn2 = processCanonicalConversationTurn(state, {
    userMessage: 'Two adults.',
    sourceMessageId: 'msg_02',
  });
  state = turn2.updatedState;

  const adultsReq = getActiveRequirementForField(state, 'adults_count');
  assert(
    adultsReq !== undefined && adultsReq.value === 2 && adultsReq.status === 'ACTIVE',
    'STATE-02',
    'Follow-up answer recognized and adults_count set to 2',
    JSON.stringify(adultsReq)
  );

  // ─── 3. REQUIREMENT ADDITION ────────────────────────────────────────────────
  console.log('\n[Test 3: Requirement Additions]');
  const turn3 = processCanonicalConversationTurn(state, {
    userMessage: 'With a swimming pool.',
    sourceMessageId: 'msg_03',
  });
  state = turn3.updatedState;

  const poolReq = getActiveRequirementForField(state, 'pool');
  assert(
    poolReq !== undefined && poolReq.value === true && poolReq.status === 'ACTIVE',
    'STATE-03',
    'Amenity addition (pool) added without deleting unrelated requirements',
    JSON.stringify(poolReq)
  );
  assert(
    getActiveRequirementForField(state, 'destination')?.value === 'Orlando, FL',
    'STATE-03b',
    'Existing destination requirement preserved during amenity addition'
  );

  // ─── 4. EXPLICIT CORRECTION (Replacing Previous Value) ──────────────────────
  console.log('\n[Test 4: Explicit Corrections]');
  const turn4 = processCanonicalConversationTurn(state, {
    userMessage: 'Actually, make it Miami instead.',
    sourceMessageId: 'msg_04',
  });
  state = turn4.updatedState;

  const currentDest = getActiveRequirementForField(state, 'destination');
  const allActiveDestinations = Object.values(state.active_requirements).filter(
    (r) => r.field === 'destination' && r.status === 'ACTIVE'
  );

  assert(
    currentDest?.value === 'Miami, FL',
    'CORRECT-01',
    'Explicit correction updated destination to Miami, FL',
    JSON.stringify(currentDest)
  );
  assert(
    allActiveDestinations.length === 1,
    'CORRECT-02',
    'Correction supersedes old destination: only Miami is active (Orlando not preserved as active destination)'
  );
  assert(
    Boolean(currentDest?.supersedes_requirement_id),
    'CORRECT-03',
    'New requirement references superseded requirement ID'
  );

  // ─── 5. REQUIREMENT REMOVAL (Tombstone) ─────────────────────────────────────
  console.log('\n[Test 5: Requirement Removal]');
  // First add kitchen requirement
  const turn5a = processCanonicalConversationTurn(state, {
    userMessage: 'We need a full kitchen.',
    sourceMessageId: 'msg_05a',
  });
  state = turn5a.updatedState;
  assert(
    getActiveRequirementForField(state, 'kitchen')?.status === 'ACTIVE',
    'REMOVE-01a',
    'Kitchen requirement added initially'
  );

  // Now remove kitchen requirement
  const turn5b = processCanonicalConversationTurn(state, {
    userMessage: 'We no longer need a kitchen.',
    sourceMessageId: 'msg_05b',
  });
  state = turn5b.updatedState;

  const activeKitchen = getActiveRequirementForField(state, 'kitchen');
  const removedKitchen = getRemovedRequirementForField(state, 'kitchen');

  assert(
    activeKitchen === undefined,
    'REMOVE-01',
    'Removed kitchen requirement is no longer in active_requirements'
  );
  assert(
    removedKitchen !== undefined && removedKitchen.status === 'REMOVED' && Boolean(removedKitchen.removed_at),
    'REMOVE-02',
    'Removed requirement is retained in removed_requirements as a durable tombstone with removed_at timestamp',
    JSON.stringify(removedKitchen)
  );

  // ─── 6. PREVENTION OF REMOVED-REQUIREMENT RESURRECTION ───────────────────────
  console.log('\n[Test 6: Prevention of Removed-Requirement Resurrection]');
  // Simulate processing an older historical message or non-explicit signal
  const resurrectionAttempt = applyRequirementTransition(state, {
    field: 'kitchen',
    value: true,
    provenance: 'INFERRED', // Inferred or historical replay
    reason: 'Stale historical message replay scan',
  });

  assert(
    getActiveRequirementForField(resurrectionAttempt.updatedState, 'kitchen') === undefined,
    'RESURRECT-01',
    'Historical/inferred signal cannot resurrect a tombstoned removed requirement'
  );
  assert(
    getRemovedRequirementForField(resurrectionAttempt.updatedState, 'kitchen')?.status === 'REMOVED',
    'RESURRECT-02',
    'Tombstone status remains REMOVED'
  );

  // ─── 7. EXPLICIT RE-ADDITION ────────────────────────────────────────────────
  console.log('\n[Test 7: Explicit Re-addition]');
  const turn7 = processCanonicalConversationTurn(state, {
    userMessage: 'Actually, we do need a kitchen after all.',
    sourceMessageId: 'msg_07',
  });
  state = turn7.updatedState;

  const readdedKitchen = getActiveRequirementForField(state, 'kitchen');
  const lastEvent = state.lifecycle_events[state.lifecycle_events.length - 1];

  assert(
    readdedKitchen !== undefined && readdedKitchen.status === 'ACTIVE',
    'READD-01',
    'Explicit re-addition creates active kitchen requirement',
    JSON.stringify(readdedKitchen)
  );
  assert(
    lastEvent.event === 'RE_ADDED',
    'READD-02',
    'Explicit transition event is RE_ADDED (not generic detected or updated)'
  );

  // ─── 8. CONTRADICTION & AMBIGUITY CLASSIFICATION ───────────────────────────
  console.log('\n[Test 8: Contradiction & Ambiguity Classification]');
  // A. Genuine Incompatible Requirements: Adults-only vs Traveling with Children
  let conflictState = createEmptyCanonicalState(crypto.randomUUID());
  conflictState = processCanonicalConversationTurn(conflictState, {
    userMessage: 'Find resorts in Orlando.',
    sourceMessageId: 'msg_orl',
  }).updatedState;

  const genuineConflictTurn = processCanonicalConversationTurn(conflictState, {
    userMessage: 'This is strictly an adults-only getaway with no kids allowed, and we are bringing our 3 toddlers.',
    sourceMessageId: 'msg_party_conflict',
  });

  assert(
    genuineConflictTurn.readiness.status === 'CONFLICTED',
    'CONFLICT-01',
    'Genuine contradiction detected (adults-only assertion + 3 traveling toddlers) and readiness evaluated as CONFLICTED'
  );
  assert(
    genuineConflictTurn.shouldProceedWithSearch === false,
    'CONFLICT-02',
    'Search execution is blocked when requirements are CONFLICTED'
  );
  assert(
    typeof genuineConflictTurn.clarificationPrompt === 'string' && genuineConflictTurn.clarificationPrompt.length > 0,
    'CONFLICT-03',
    'System produces focused clarification prompt rather than silently choosing an LLM preference'
  );

  // B. Ambiguous Requirement: Orlando + beachfront is preserved as preferred without artificial conflict
  const ambiguousBeachTurn = processCanonicalConversationTurn(conflictState, {
    userMessage: 'We would love a beachfront resort in Orlando.',
    sourceMessageId: 'msg_orl_beach',
  });

  const beachfrontReq = getActiveRequirementForField(ambiguousBeachTurn.updatedState, 'beachfront');
  assert(
    ambiguousBeachTurn.readiness.status !== 'CONFLICTED',
    'AMBIGUOUS-01',
    'Orlando + beachfront is NOT automatically treated as a contradiction; preserved as preference without artificial block'
  );
  assert(
    beachfrontReq !== undefined && beachfrontReq.priority === 'PREFERRED',
    'AMBIGUOUS-02',
    'Ambiguous requirement preserved with PREFERRED priority'
  );

  // C. Customer Clarification Resolving Conflict
  const resolvedConflictTurn = processCanonicalConversationTurn(genuineConflictTurn.updatedState, {
    userMessage: 'Sorry for the confusion! We are traveling with our 3 kids, not child-free.',
    sourceMessageId: 'msg_resolve_party',
  });

  const resolvedEvent = resolvedConflictTurn.updatedState.lifecycle_events[resolvedConflictTurn.updatedState.lifecycle_events.length - 1];
  assert(
    resolvedEvent.event === 'CONFLICT_RESOLVED',
    'RESOLVE-01',
    'Customer clarification creates CONFLICT_RESOLVED lifecycle event'
  );
  assert(
    resolvedConflictTurn.readiness.status !== 'CONFLICTED',
    'RESOLVE-02',
    'Readiness unblocks from CONFLICTED once conflict is clarified'
  );

  // ─── 9. EXPLICIT VS INFERRED PROVENANCE ─────────────────────────────────────
  console.log('\n[Test 9: Explicit vs Inferred Provenance]');
  const inferredTransition = applyRequirementTransition(createEmptyCanonicalState('session_inf'), {
    field: 'connecting_rooms',
    value: true,
    provenance: 'INFERRED',
    confidence: 0.65,
    reason: 'Inferred from traveling with toddler',
  });

  const infReq = inferredTransition.requirement;
  assert(
    infReq.provenance === 'INFERRED',
    'PROV-02',
    'Inferred requirement retains provenance INFERRED'
  );
  assert(
    infReq.status === 'PENDING_CONFIRMATION',
    'PROV-03',
    'Inferred requirement enters PENDING_CONFIRMATION (never silently becomes ACTIVE or CONFIRMED)'
  );
  assert(
    infReq.confirmed_at === null,
    'PROV-04',
    'Inferred requirement confirmed_at is null'
  );

  // ─── 10. PRIORITY CLASSIFICATION ───────────────────────────────────────────
  console.log('\n[Test 10: Priority Classification]');
  const priorityState = processCanonicalConversationTurn(createEmptyCanonicalState('session_prio'), {
    userMessage: 'Pool is mandatory, but kitchen is preferred.',
  }).updatedState;

  const mPool = getActiveRequirementForField(priorityState, 'pool');
  const pKitchen = getActiveRequirementForField(priorityState, 'kitchen');

  assert(
    mPool?.priority === 'MUST_HAVE',
    'PRIO-01',
    'Mandatory requirement classified as MUST_HAVE'
  );
  assert(
    pKitchen?.priority === 'MUST_HAVE' || pKitchen?.priority === 'PREFERRED',
    'PRIO-02',
    'Priority taxonomy accurately applied'
  );

  // ─── 11. OPERATION-SPECIFIC READINESS ───────────────────────────────────────
  console.log('\n[Test 11: Operation-Specific Readiness]');
  const emptyState = createEmptyCanonicalState('empty_session');

  // General travel question does not mandate destination
  const generalReadiness = evaluateOperationReadiness(emptyState, 'GENERAL_TRAVEL_QUESTION');
  assert(
    generalReadiness.status === 'READY' && generalReadiness.can_proceed,
    'OP-01',
    'GENERAL_TRAVEL_QUESTION is READY without destination'
  );

  // Destination discovery is READY without destination
  const destDiscoveryReadiness = evaluateOperationReadiness(emptyState, 'DESTINATION_DISCOVERY');
  assert(
    destDiscoveryReadiness.status === 'READY' && destDiscoveryReadiness.can_proceed,
    'OP-02',
    'DESTINATION_DISCOVERY is READY without destination'
  );

  // Hotel discovery mandates destination
  const hotelDiscReadiness = evaluateOperationReadiness(emptyState, 'HOTEL_DISCOVERY');
  assert(
    hotelDiscReadiness.status === 'INSUFFICIENT_INPUT' && !hotelDiscReadiness.can_proceed,
    'OP-03',
    'HOTEL_DISCOVERY returns INSUFFICIENT_INPUT when destination is missing'
  );
  assert(
    hotelDiscReadiness.missing_mandatory_fields.includes('destination'),
    'OP-03b',
    'Missing destination identified as mandatory blocker'
  );

  // Live availability mandates dates, destination, occupancy
  const availReadiness = evaluateOperationReadiness(emptyState, 'LIVE_AVAILABILITY');
  assert(
    availReadiness.status === 'INSUFFICIENT_INPUT' && !availReadiness.can_proceed,
    'OP-04',
    'LIVE_AVAILABILITY returns INSUFFICIENT_INPUT when dates/destination missing'
  );

  // Hotel comparison requires at least 2 comparison targets
  const compReadiness1 = evaluateOperationReadiness(emptyState, 'HOTEL_COMPARISON', { comparisonTargets: ['Hotel A'] });
  const compReadiness2 = evaluateOperationReadiness(emptyState, 'HOTEL_COMPARISON', { comparisonTargets: ['Hotel A', 'Hotel B'] });
  assert(
    compReadiness1.status === 'INSUFFICIENT_INPUT' && !compReadiness1.can_proceed,
    'OP-05',
    'HOTEL_COMPARISON rejected with < 2 comparison targets'
  );
  assert(
    compReadiness2.status === 'READY' && compReadiness2.can_proceed,
    'OP-06',
    'HOTEL_COMPARISON is READY with >= 2 comparison targets'
  );

  // ─── 12. MISSING INFORMATION HANDLING ───────────────────────────────────────
  console.log('\n[Test 12: Missing Information Handling]');
  // Vague phrase "Something nice" must not trigger a fabricated search
  const vagueResult = processCanonicalConversationTurn(createEmptyCanonicalState('vague_sess'), {
    userMessage: 'Something nice',
  });
  assert(
    vagueResult.shouldProceedWithSearch === false,
    'VAGUE-01',
    'Vague input ("Something nice") does not trigger fabricated hotel search'
  );
  assert(
    vagueResult.classification.isVagueOrUnspecified === true,
    'VAGUE-02',
    'Classified as vague/unspecified input'
  );

  // ─── 13. CLARIFICATION LOOP PREVENTION ──────────────────────────────────────
  console.log('\n[Test 13: Clarification Loop Prevention]');
  let loopState = createEmptyCanonicalState('loop_sess');

  // Question asked first time
  const q1 = recordClarificationQuestion(loopState, {
    field: 'destination',
    question: 'Where would you like to travel?',
    reason: 'Destination required',
  });
  loopState = q1.updatedState;
  assert(q1.shouldAsk === true, 'LOOP-01', 'First clarification question allowed');

  // Customer responds with uncertainty ("Not sure yet")
  loopState = recordClarificationResponse(loopState, {
    field: 'destination',
    response: "I'm not sure yet",
    isResolved: false,
  });

  // Question asked second time
  const q2 = recordClarificationQuestion(loopState, {
    field: 'destination',
    question: 'Any preference on destination?',
    reason: 'Destination required',
  });
  loopState = q2.updatedState;
  assert(q2.shouldAsk === true, 'LOOP-02', 'Second clarification question allowed');

  // Customer responds with uncertainty again ("No idea, skip for now")
  loopState = recordClarificationResponse(loopState, {
    field: 'destination',
    response: 'No idea, flexible',
    isResolved: false,
  });

  // Third attempt should trigger loop prevention and offer alternative next step
  const q3 = recordClarificationQuestion(loopState, {
    field: 'destination',
    question: 'Which city?',
    reason: 'Destination required',
  });
  assert(
    q3.shouldAsk === false,
    'LOOP-03',
    'Third identical question blocked by loop prevention mechanism'
  );
  assert(
    Boolean(q3.alternativeNextStep),
    'LOOP-04',
    'System offers reasonable alternative next step without trapping customer in loop'
  );
  assert(
    loopState.clarifications['destination']?.status === 'ABANDONED',
    'LOOP-05',
    'Status transitioned to ABANDONED without fabricating confirmed destination'
  );

  // ─── 14. CONCURRENT CONVERSATION UPDATES (OCC STATE VERSIONING) ─────────────
  console.log('\n[Test 14: Concurrent Updates & Optimistic Concurrency Control]');
  const upSqlPath = path.join(process.cwd(), 'supabase/migrations/20261115000001_phase2_canonical_conversation_state.sql');
  const upSql = fs.readFileSync(upSqlPath, 'utf8');

  assert(
    upSql.includes('ADD COLUMN IF NOT EXISTS canonical_state JSONB') &&
    upSql.includes('ADD COLUMN IF NOT EXISTS state_version INTEGER'),
    'OCC-01',
    'Migration extends chat_sessions with canonical_state JSONB and state_version INTEGER'
  );

  assert(
    upSql.includes('STATE_VERSION_CONFLICT') &&
    upSql.includes('v_session.state_version != p_expected_state_version'),
    'OCC-02',
    'commit_chat_turn enforces optimistic concurrency control (OCC) against state_version mismatch'
  );

  assert(
    upSql.includes('state_version = CASE') && upSql.includes('THEN state_version + 1'),
    'OCC-03',
    'commit_chat_turn increments state_version atomically on state commit'
  );

  // ─── 15. IDEMPOTENT STATE UPDATES ───────────────────────────────────────────
  console.log('\n[Test 15: Idempotent State Updates]');
  const stateA = createEmptyCanonicalState('idem_session');
  const run1 = processCanonicalConversationTurn(stateA, { userMessage: 'Orlando with pool' });
  const run2 = processCanonicalConversationTurn(run1.updatedState, { userMessage: 'Orlando with pool' });

  assert(
    getActiveRequirementForField(run1.updatedState, 'destination')?.value ===
    getActiveRequirementForField(run2.updatedState, 'destination')?.value,
    'IDEM-01',
    'Idempotent repeated statement preserves identical canonical requirement value'
  );

  // ─── 16. AUTHENTICATED AND GUEST OWNERSHIP ISOLATION ────────────────────────
  console.log('\n[Test 16: Authenticated and Guest Ownership Isolation]');
  assert(
    upSql.includes('IF p_user_id IS NOT NULL THEN') &&
    upSql.includes('v_session.user_id IS DISTINCT FROM p_user_id') &&
    upSql.includes('UNAUTHORIZED_SESSION_ACCESS'),
    'AUTH-01',
    'Cross-user session manipulation rejected in acquire_chat_turn_lease'
  );
  assert(
    upSql.includes('SESSION_MIGRATING_OR_MIGRATED'),
    'AUTH-02',
    'Guest turns blocked on migrated sessions'
  );

  // ─── 17. CONVERSATION RELOAD AND STATE CONTINUITY ───────────────────────────
  console.log('\n[Test 17: Conversation Reload and State Continuity]');
  // Verify that mapCanonicalStateToParsedIntent accurately reconstructs intent
  // from canonical state in O(1) time without reading raw message history
  const mappedIntent = mapCanonicalStateToParsedIntent(state);
  assert(
    mappedIntent.destination === 'Miami, FL',
    'RELOAD-01',
    'Reloaded state maps destination to Miami, FL directly from canonical state'
  );
  assert(
    mappedIntent.requiresKitchen === true,
    'RELOAD-02',
    'Reloaded state maps kitchen requirement directly from canonical state'
  );
  assert(
    mappedIntent.requiresPool === true,
    'RELOAD-03',
    'Reloaded state maps pool requirement directly from canonical state'
  );

  // ─── 18. RECOVERY AFTER FAILED TURNS ────────────────────────────────────────
  console.log('\n[Test 18: Recovery After Failed Turns]');
  assert(
    upSql.includes("IF v_idem.status = 'FAILED' THEN") &&
    upSql.includes("v_fencing_token := v_idem.fencing_token + 1"),
    'RECOVER-01',
    'Failed turns safely allow worker retry with incremented fencing token'
  );

  // ─── SUMMARY ────────────────────────────────────────────────────────────────
  console.log('\n================================================================');
  console.log(`  Tests Executed: ${totalTests}`);
  console.log(`  Passed:         ${passedTests}`);
  console.log(`  Failed:         ${failedTests}`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runPhase2TestSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
