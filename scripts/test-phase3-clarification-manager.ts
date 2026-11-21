import assert from 'node:assert/strict';
import {
  createEmptyCanonicalState,
  applyRequirementTransition,
  markRequirementConflict,
} from '../lib/engine/canonical-state/lifecycle-engine';
import { evaluateOperationReadiness } from '../lib/engine/canonical-state/readiness-evaluator';
import { processCanonicalConversationTurn } from '../lib/engine/canonical-state/canonical-state-engine';
import {
  classifyClarificationResponse,
  manageClarificationForReadiness,
  recordClarificationQuestion,
  recordClarificationResponse,
} from '../lib/engine/canonical-state/clarification-manager';
import { classifyContextChange } from '../lib/engine/canonical-state/change-classifier';
import { ensureCanonicalContext, adaptContextToCanonicalState } from '../lib/conversation-intelligence';

let passed = 0;
function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function withRequirement(
  field: string,
  value: unknown,
  confidence = 1,
  provenance: 'EXPLICIT' | 'INFERRED' = 'EXPLICIT'
) {
  const state = createEmptyCanonicalState(`clarification-${field}`);
  return applyRequirementTransition(state, {
    field,
    value,
    priority: 'MUST_HAVE',
    provenance,
    confidence,
    reason: 'Test requirement',
  }).updatedState;
}

test('first clarification stores a question ID, operation and turn version', () => {
  const state = { ...createEmptyCanonicalState('first-question'), turn_count: 4 };
  const result = recordClarificationQuestion(state, {
    field: 'destination',
    question: 'Which city are you visiting?',
    reason: 'Destination is required',
    operation: 'HOTEL_DISCOVERY',
  });
  const record = result.updatedState.clarifications.destination;
  assert.equal(result.shouldAsk, true);
  assert.equal(result.prompt, 'Which city are you visiting?');
  assert.equal(record.ask_count, 1);
  assert.equal(record.last_asked_turn, 4);
  assert.equal(record.operation, 'HOTEL_DISCOVERY');
  assert.ok(record.question_id);
});

test('same pending issue is not asked again after an unrelated response', () => {
  const first = recordClarificationQuestion(createEmptyCanonicalState('duplicate'), {
    field: 'destination',
    question: 'Which city are you visiting?',
    reason: 'Destination is required',
    operation: 'HOTEL_DISCOVERY',
  });
  const second = recordClarificationQuestion(first.updatedState, {
    field: 'destination',
    question: 'Which city are you visiting?',
    reason: 'Destination is required',
    operation: 'HOTEL_DISCOVERY',
  });
  assert.equal(second.shouldAsk, false);
  assert.equal(second.updatedState.clarifications.destination.ask_count, 1);
  assert.match(second.alternativeNextStep || '', /share a city/i);
});

test('stale question IDs cannot resolve a newer pending question', () => {
  const first = recordClarificationQuestion(createEmptyCanonicalState('stale-id'), {
    field: 'destination',
    question: 'Which city?',
    reason: 'Need destination',
  });
  const state = recordClarificationResponse(first.updatedState, {
    field: 'destination',
    response: 'Orlando',
    isResolved: true,
    questionId: 'clarification:destination:stale',
  });
  assert.equal(state.clarifications.destination.status, 'PENDING');
  assert.equal(state.clarifications.destination.previous_customer_response, null);
});

test('omitting a question ID cannot resolve a question that has an active ID', () => {
  const first = recordClarificationQuestion(createEmptyCanonicalState('missing-question-id'), {
    field: 'destination',
    question: 'Which city?',
    reason: 'Need destination',
  });
  const unchanged = recordClarificationResponse(first.updatedState, {
    field: 'destination',
    response: 'Orlando',
    isResolved: true,
  });
  assert.equal(unchanged.clarifications.destination.status, 'PENDING');
  assert.equal(unchanged.clarifications.destination.previous_customer_response, null);
});

test('explicit matching answer resolves only the active field clarification', () => {
  const state = recordClarificationQuestion(createEmptyCanonicalState('answer-match'), {
    field: 'destination',
    question: 'Which city?',
    reason: 'Need destination',
    operation: 'HOTEL_DISCOVERY',
  });
  const answered = recordClarificationResponse(state.updatedState, {
    field: 'destination',
    response: 'Orlando',
    isResolved: true,
    questionId: state.questionId,
  });
  assert.equal(answered.clarifications.destination.status, 'ANSWERED');
  assert.ok(answered.clarifications.destination.resolved_at);
});

test('skip and flexible responses abandon a question without looping', () => {
  const first = recordClarificationQuestion(createEmptyCanonicalState('skip'), {
    field: 'destination',
    question: 'Which city?',
    reason: 'Need destination',
    operation: 'HOTEL_DISCOVERY',
  });
  const skipped = recordClarificationResponse(first.updatedState, {
    field: 'destination',
    response: 'I am flexible',
    isResolved: false,
    questionId: first.questionId,
  });
  assert.equal(skipped.clarifications.destination.status, 'ABANDONED');
  const next = recordClarificationQuestion(skipped, {
    field: 'destination',
    question: 'Which city?',
    reason: 'Need destination',
    operation: 'HOTEL_DISCOVERY',
  });
  assert.equal(next.shouldAsk, false);
  assert.match(next.alternativeNextStep || '', /leave the destination open/i);
});

test('one uncertain response permits one rephrased retry, then abandons', () => {
  const first = recordClarificationQuestion(createEmptyCanonicalState('uncertain'), {
    field: 'destination',
    question: 'Which city are you visiting?',
    reason: 'Destination is required',
    operation: 'HOTEL_DISCOVERY',
  });
  const uncertain = recordClarificationResponse(first.updatedState, {
    field: 'destination',
    response: "I'm not sure",
    isResolved: false,
    questionId: first.questionId,
  });
  const retry = recordClarificationQuestion(uncertain, {
    field: 'destination',
    question: 'Which city are you visiting?',
    reason: 'Destination is required',
    operation: 'HOTEL_DISCOVERY',
  });
  assert.equal(retry.shouldAsk, true);
  assert.match(retry.prompt || '', /narrow things down/i);
  assert.equal(retry.updatedState.clarifications.destination.ask_count, 2);

  const secondUncertain = recordClarificationResponse(retry.updatedState, {
    field: 'destination',
    response: 'Still not sure',
    isResolved: false,
    questionId: retry.questionId,
  });
  assert.equal(secondUncertain.clarifications.destination.status, 'ABANDONED');
});

test('response classifier distinguishes answer, uncertainty, skip and flexibility', () => {
  assert.equal(classifyClarificationResponse('Orlando'), 'ANSWER');
  assert.equal(classifyClarificationResponse("I don't know"), 'UNCERTAIN');
  assert.equal(classifyClarificationResponse('skip'), 'SKIPPED');
  assert.equal(classifyClarificationResponse('I am flexible'), 'FLEXIBLE');
});

test('hotel discovery does not ask for optional adults when destination is present', () => {
  const state = withRequirement('destination', 'Orlando, FL');
  const readiness = evaluateOperationReadiness(state, 'HOTEL_DISCOVERY');
  assert.equal(readiness.status, 'READY');
  assert.deepEqual(readiness.missing_recommended_fields, ['adults_count']);
  assert.equal(readiness.clarification_needed, undefined);
});

test('pending low-confidence requirement gets a confirmation question, not a repeated blank question', () => {
  const state = withRequirement('destination', 'Orlando, FL', 0.6, 'INFERRED');
  const readiness = evaluateOperationReadiness(state, 'HOTEL_DISCOVERY');
  assert.equal(readiness.status, 'INSUFFICIENT_INPUT');
  assert.match(readiness.clarification_needed?.suggested_question || '', /Orlando, FL.*Is that correct/i);
});

test('conflict clarification shows both previously accepted and incoming values', () => {
  const initial = withRequirement('destination', 'Orlando, FL');
  const conflict = markRequirementConflict(initial, 'destination', 'Miami, FL', 'Conflicting destination');
  const readiness = evaluateOperationReadiness(conflict.updatedState, 'HOTEL_DISCOVERY');
  assert.equal(readiness.status, 'CONFLICTED');
  assert.match(readiness.clarification_needed?.suggested_question || '', /Orlando, FL.*Miami, FL/i);
});

test('canonical engine resolves destination answer against pending clarification', () => {
  const first = processCanonicalConversationTurn(createEmptyCanonicalState('turn-resolution'), {
    userMessage: 'Find family hotels',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  assert.equal(first.updatedState.clarifications.destination.status, 'PENDING');

  const second = processCanonicalConversationTurn(first.updatedState, {
    userMessage: 'We are going to Orlando.',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  assert.equal(second.readiness.status, 'READY');
  assert.equal(second.updatedState.clarifications.destination.status, 'ANSWERED');
});

test('unrelated budget update does not resolve or re-ask the pending destination question', () => {
  const first = processCanonicalConversationTurn(createEmptyCanonicalState('unrelated-answer'), {
    userMessage: 'Find family hotels',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const second = processCanonicalConversationTurn(first.updatedState, {
    userMessage: 'Our budget is $400 per night.',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  assert.equal(second.updatedState.clarifications.destination.status, 'PENDING');
  assert.equal(second.updatedState.clarifications.destination.ask_count, 1);
  assert.match(second.clarificationPrompt || '', /share a city/i);
});

test('clarification records survive Phase 2 context reconstruction and canonical adaptation', () => {
  const first = processCanonicalConversationTurn(createEmptyCanonicalState('adapter-roundtrip'), {
    userMessage: 'Find family hotels',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const context = ensureCanonicalContext(first.updatedState, 'adapter-roundtrip');
  assert.equal(context.clarifications?.destination?.status, 'PENDING');
  const adapted = adaptContextToCanonicalState(context);
  assert.equal(adapted.clarifications.destination.question_id, first.updatedState.clarifications.destination.question_id);
  assert.equal(adapted.clarifications.destination.ask_count, 1);
});

test('context reconstruction preserves conflicted canonical requirements', () => {
  const initial = withRequirement('kitchen', true);
  const conflicted = markRequirementConflict(initial, 'kitchen', false, 'Conflicting kitchen preference');
  const rawState = { ...conflicted.updatedState, raw_context: {} };
  const context = ensureCanonicalContext(rawState, 'conflict-roundtrip');
  const reconstructed = context.requirements.find((requirement) => requirement.field === 'kitchen');
  assert.equal(reconstructed?.status, 'CONTRADICTED');

  const adapted = adaptContextToCanonicalState(context);
  const canonical = Object.values(adapted.active_requirements).find((requirement) => requirement.field === 'kitchen');
  assert.equal(canonical?.status, 'CONFLICTED');
});

test('core travel requirement lifecycle survives Phase 2 context reconstruction and canonical adaptation', () => {
  const fixtures: Array<{ field: string; value: unknown; context: Record<string, any> }> = [
    { field: 'destination', value: 'Orlando, FL', context: { destination: { value: 'Orlando, FL', source_message_id: 'test', source_type: 'explicit', confidence: 1, confirmation_status: 'confirmed', updated_at: new Date(0).toISOString() } } },
    { field: 'dates', value: { checkIn: '2027-02-01', checkOut: '2027-02-05' }, context: { travel_dates: { value: { check_in: '2027-02-01', check_out: '2027-02-05' }, source_message_id: 'test', source_type: 'explicit', confidence: 1, confirmation_status: 'confirmed', updated_at: new Date(0).toISOString() } } },
    { field: 'adults_count', value: 2, context: { travelers: { value: { adults: 2, children_count: 0, children: [] }, source_message_id: 'test', source_type: 'explicit', confidence: 1, confirmation_status: 'confirmed', updated_at: new Date(0).toISOString() } } },
    { field: 'budget', value: { amount: 1200, currency: 'USD', scope: 'TOTAL_STAY' }, context: { budget: { value: { amount: 1200, currency: 'USD', scope: 'total_stay' }, source_message_id: 'test', source_type: 'explicit', confidence: 1, confirmation_status: 'confirmed', updated_at: new Date(0).toISOString() } } },
    { field: 'stay_duration', value: { nights: 4, days: 5 }, context: { stay_duration: { value: { nights: 4, days: 5, source: 'user_explicit', status: 'CONFIRMED' }, source_message_id: 'test', source_type: 'explicit', confidence: 1, confirmation_status: 'confirmed', updated_at: new Date(0).toISOString() } } },
  ];

  for (const fixture of fixtures) {
    for (const lifecycle of ['CONFLICTED', 'PENDING_CONFIRMATION'] as const) {
      const initial = withRequirement(fixture.field, fixture.value);
      const requirement = Object.values(initial.active_requirements).find((item) => item.field === fixture.field);
      assert.ok(requirement);
      const state = {
        ...initial,
        active_requirements: {
          ...initial.active_requirements,
          [requirement.requirement_id]: { ...requirement, status: lifecycle },
        },
        raw_context: fixture.context,
      };
      const context = ensureCanonicalContext(state, `core-roundtrip-${fixture.field}-${lifecycle}`);
      const reconstructedMetadata = fixture.field === 'destination' ? context.context.destination
        : fixture.field === 'dates' ? context.context.travel_dates
        : fixture.field === 'budget' ? context.context.budget
        : fixture.field === 'stay_duration' ? context.context.stay_duration
        : context.context.travelers;
      assert.equal(reconstructedMetadata?.confirmation_status, lifecycle === 'CONFLICTED' ? 'disputed' : 'pending_confirmation', `${fixture.field} metadata`);

      const adapted = adaptContextToCanonicalState(context);
      const adaptedRequirement = Object.values(adapted.active_requirements).find((item) => item.field === fixture.field);
      assert.equal(adaptedRequirement?.status, lifecycle, `${fixture.field} canonical status`);
    }
  }
});

test('API-path clarification manager resolves a pending answer without replaying requirement transitions', () => {
  const initial = withRequirement('destination', 'Orlando, FL');
  const question = recordClarificationQuestion(initial, {
    field: 'destination',
    question: 'Which city are you visiting?',
    reason: 'Destination is required',
    operation: 'HOTEL_DISCOVERY',
  });
  const readiness = evaluateOperationReadiness(question.updatedState, 'HOTEL_DISCOVERY');
  const classification = classifyContextChange('Orlando', question.updatedState);
  const managed = manageClarificationForReadiness(question.updatedState, {
    userMessage: 'Orlando',
    readiness,
    operation: 'HOTEL_DISCOVERY',
    signals: classification.signals,
  });
  assert.equal(managed.updatedState.clarifications.destination.status, 'ANSWERED');
});

test('new clarification gets a unique ID and rejects a stale response from an abandoned issue', () => {
  const initial = { ...createEmptyCanonicalState('stale-question-id'), turn_count: 7 };
  const first = recordClarificationQuestion(initial, {
    field: 'destination',
    question: 'Which city should I use?',
    reason: 'Initial destination request',
    operation: 'HOTEL_DISCOVERY',
  });
  const firstId = first.updatedState.clarifications.destination.question_id;
  const abandoned = recordClarificationResponse(first.updatedState, {
    field: 'destination',
    response: 'Skip for now',
    isResolved: false,
    questionId: firstId,
    responseType: 'SKIPPED',
  });
  const second = recordClarificationQuestion(abandoned, {
    field: 'destination',
    question: 'Which destination should I search?',
    reason: 'A different destination request',
    operation: 'HOTEL_DISCOVERY',
  });
  const secondId = second.updatedState.clarifications.destination.question_id;
  assert.notEqual(secondId, firstId);

  const stale = recordClarificationResponse(second.updatedState, {
    field: 'destination',
    response: 'Old answer',
    isResolved: true,
    questionId: firstId,
    responseType: 'ANSWER',
  });
  assert.equal(stale.clarifications.destination.status, 'PENDING');
  assert.equal(stale.clarifications.destination.question_id, secondId);
});

console.log(`\nClarification Manager: ${passed} tests passed.`);
