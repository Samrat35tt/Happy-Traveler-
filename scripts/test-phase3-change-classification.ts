import assert from 'node:assert/strict';
import { createEmptyCanonicalState, applyRequirementTransition } from '../lib/engine/canonical-state/lifecycle-engine';
import { processCanonicalConversationTurn, mapCanonicalStateToParsedIntent } from '../lib/engine/canonical-state/canonical-state-engine';
import { CanonicalConversationState, TravelRequirement } from '../lib/engine/canonical-state/types';
import { extractRequirementsFromMessage } from '../lib/conversation-intelligence/extraction/requirement-extractor';

function test(name: string, fn: () => void) {
  fn();
  console.log(`PASS ${name}`);
}

function requirement(field: string, value: unknown, confidence = 1): TravelRequirement {
  const now = new Date(0).toISOString();
  return {
    requirement_id: field,
    field,
    value,
    priority: 'MUST_HAVE',
    status: 'ACTIVE',
    provenance: 'EXPLICIT',
    confidence,
    source_message_id: 'wp2-fixture',
    created_at: now,
    updated_at: now,
    confirmed_at: now,
    removed_at: null,
    supersedes_requirement_id: null,
  };
}

function stateWith(...requirements: TravelRequirement[]): CanonicalConversationState {
  const state = createEmptyCanonicalState('wp2-test');
  state.active_requirements = Object.fromEntries(requirements.map((r) => [r.requirement_id, r]));
  return state;
}

test('different adults count without correction language becomes a contradiction and preserves both values', () => {
  const initial = stateWith(requirement('adults_count', 2), requirement('destination', 'Orlando, FL'));
  const result = processCanonicalConversationTurn(initial, {
    userMessage: '3 adults',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const adults = Object.values(result.updatedState.active_requirements).find((r) => r.field === 'adults_count');
  assert.equal(adults?.status, 'CONFLICTED');
  assert.equal(adults?.value, 2);
  assert.equal(adults?.conflicting_value, 3);
  assert.equal(result.readiness.status, 'CONFLICTED');
  assert.equal(result.shouldProceedWithSearch, false);
});

test('explicit stay-duration correction with not-old wording replaces the previous duration', () => {
  const initial = stateWith(requirement('stay_duration', { nights: 5, days: null, source: 'user_explicit', status: 'CONFIRMED' }), requirement('destination', 'Orlando, FL'));
  const result = processCanonicalConversationTurn(initial, {
    userMessage: 'We will stay for 7 nights, not 5.',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const duration = Object.values(result.updatedState.active_requirements).find((r) => r.field === 'stay_duration');
  assert.equal(duration?.status, 'ACTIVE');
  assert.equal(duration?.value?.nights, 7);
  assert.equal(duration?.conflicting_value, undefined);
});
test('explicit correction language replaces the prior value', () => {
  const initial = stateWith(requirement('adults_count', 2), requirement('destination', 'Orlando, FL'));
  const result = processCanonicalConversationTurn(initial, {
    userMessage: 'Actually, 3 adults',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const adults = Object.values(result.updatedState.active_requirements).find((r) => r.field === 'adults_count');
  assert.equal(adults?.status, 'ACTIVE');
  assert.equal(adults?.value, 3);
  assert.equal(result.shouldProceedWithSearch, true);
});

test('explicit correction resolves a prior conflict', () => {
  const conflicted = requirement('adults_count', 2);
  conflicted.status = 'CONFLICTED';
  conflicted.conflicting_value = 3;
  const initial = stateWith(conflicted, requirement('destination', 'Orlando, FL'));
  const result = processCanonicalConversationTurn(initial, {
    userMessage: 'Actually, 4 adults',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const adults = Object.values(result.updatedState.active_requirements).find((r) => r.field === 'adults_count');
  assert.equal(adults?.status, 'ACTIVE');
  assert.equal(adults?.value, 4);
  assert.equal(adults?.conflicting_value, undefined);
});

test('tentative kitchen language remains undecided and pending confirmation', () => {
  const initial = stateWith(requirement('destination', 'Orlando, FL'));
  const result = processCanonicalConversationTurn(initial, {
    userMessage: 'A kitchen could be useful',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const kitchen = Object.values(result.updatedState.active_requirements).find((r) => r.field === 'kitchen');
  assert.equal(kitchen?.priority, 'UNDECIDED');
  assert.equal(kitchen?.status, 'PENDING_CONFIRMATION');
  assert.equal(result.shouldProceedWithSearch, true);
});

test('explicit kitchen removal creates a tombstone and explicit re-addition restores it', () => {
  const initial = stateWith(requirement('kitchen', true), requirement('destination', 'Orlando, FL'));
  const removed = processCanonicalConversationTurn(initial, {
    userMessage: 'We no longer need a kitchen.',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  assert.equal(Object.values(removed.updatedState.active_requirements).some((r) => r.field === 'kitchen'), false);
  assert.equal(Object.values(removed.updatedState.removed_requirements).some((r) => r.field === 'kitchen' && r.status === 'REMOVED'), true);

  const readded = processCanonicalConversationTurn(removed.updatedState, {
    userMessage: 'Actually, we need a kitchen.',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const kitchen = Object.values(readded.updatedState.active_requirements).find((r) => r.field === 'kitchen');
  assert.equal(kitchen?.status, 'ACTIVE');
  assert.equal(kitchen?.value, true);
  assert.equal(Object.values(readded.updatedState.removed_requirements).some((r) => r.field === 'kitchen'), false);
});


test('Goa destination and INR total-stay budget are classified correctly', () => {
  const result = processCanonicalConversationTurn(createEmptyCanonicalState('goa-inr-test'), {
    userMessage: 'I am planning a trip to Goa, India with a total accommodation budget of ₹30,000 INR for the entire stay.',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const destination = Object.values(result.updatedState.active_requirements).find(r => r.field === 'destination');
  const budget = Object.values(result.updatedState.active_requirements).find(r => r.field === 'budget');
  assert.equal(destination?.value, 'Goa, India');
  assert.equal(budget?.value, 30000);
  assert.equal(budget?.budget_metadata?.currency, 'INR');
  assert.equal(budget?.budget_metadata?.scope, 'TOTAL_STAY');
});

test('labelled Kitchen/Laundry not-required values are not extracted as mandatory amenities', () => {
  const extracted = extractRequirementsFromMessage('Kitchen: Not required. Laundry: Not required.');
  assert.equal(extracted.some(item => item.field === 'kitchen'), false);
  assert.equal(extracted.some(item => item.field === 'laundry'), false);
});

test('combined negative kitchen and laundry wording removes both active requirements', () => {
  for (const message of [
    'Kitchen and laundry are not required.',
    'Do not add kitchen or laundry as requirements.',
  ]) {
    const initial = stateWith(requirement('destination', 'Goa, India'), requirement('kitchen', 'COOKING_FACILITIES'), requirement('laundry', 'UNKNOWN_LAUNDRY_TYPE'));
    const result = processCanonicalConversationTurn(initial, {
      userMessage: message,
      targetOperation: 'HOTEL_DISCOVERY',
    });
    assert.equal(Object.values(result.updatedState.active_requirements).some(r => r.field === 'kitchen'), false, message);
    assert.equal(Object.values(result.updatedState.active_requirements).some(r => r.field === 'laundry'), false, message);
    assert.equal(Object.values(result.updatedState.removed_requirements).some(r => r.field === 'kitchen' && r.status === 'REMOVED'), true, message);
    assert.equal(Object.values(result.updatedState.removed_requirements).some(r => r.field === 'laundry' && r.status === 'REMOVED'), true, message);
  }
});

test('low-confidence inferred requirements cannot become active', () => {
  const initial = createEmptyCanonicalState('wp2-low-confidence');
  const result = applyRequirementTransition(initial, {
    field: 'destination',
    value: 'Orlando, FL',
    provenance: 'INFERRED',
    confidence: 0.55,
    reason: 'Low-confidence extraction fixture',
  });
  const destination = Object.values(result.updatedState.active_requirements).find((r) => r.field === 'destination');
  assert.equal(destination?.status, 'PENDING_CONFIRMATION');
  assert.equal(destination?.confirmed_at, null);
});

test('party-composition conflicts block hotel discovery', () => {
  const party = requirement('party', 'Adults only');
  party.field = 'party_composition';
  party.status = 'CONFLICTED';
  party.conflicting_value = 'Family with children';
  const initial = stateWith(party, requirement('destination', 'Orlando, FL'));
  const result = processCanonicalConversationTurn(initial, {
    userMessage: 'Find hotels',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  assert.equal(result.readiness.status, 'CONFLICTED');
  assert.equal(result.shouldProceedWithSearch, false);
});


test('total-stay budget derives average nightly budget from confirmed date range without changing total', () => {
  const state = stateWith(
    requirement('budget', { amount: 1500, currency: 'USD', scope: 'TOTAL_STAY' }),
    requirement('dates', { checkIn: '2026-12-15', checkOut: '2026-12-22', formatted: '2026-12-15 to 2026-12-22' }),
  );
  const intent = mapCanonicalStateToParsedIntent(state);
  assert.equal(intent.stayDurationNights, 7);
  assert.equal(intent.totalStayBudget, 1500);
  assert.equal(intent.maxBudgetPerNight, null);
  assert.equal(intent.averageNightlyBudget, 214.29);
});

test('five-night INR total budget derives INR nightly average without overwriting total', () => {
  const state = stateWith(
    requirement('budget', { amount: 30000, currency: 'INR', scope: 'TOTAL_STAY' }),
    requirement('stay_duration', { nights: 5, days: null, source: 'user_explicit', status: 'CONFIRMED' }),
  );
  const intent = mapCanonicalStateToParsedIntent(state);
  assert.equal(intent.stayDurationNights, 5);
  assert.equal(intent.totalStayBudget, 30000);
  assert.equal(intent.maxBudgetPerNight, null);
  assert.equal(intent.averageNightlyBudget, 6000);
});

test('total-stay and per-night budget scopes are retained as separate compatible constraints', () => {
  const totalBudget = requirement('budget', 2000);
  totalBudget.budget_metadata = { amount: 2000, currency: 'USD', scope: 'TOTAL_STAY' };
  const initial = stateWith(totalBudget, requirement('destination', 'Orlando, FL'));
  const result = processCanonicalConversationTurn(initial, {
    userMessage: 'Maximum budget is $400 per night',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  const total = Object.values(result.updatedState.active_requirements).find((r) => r.field === 'budget');
  const nightly = Object.values(result.updatedState.active_requirements).find((r) => r.field === 'budget_per_night');
  assert.equal(total?.value, 2000);
  assert.equal(total?.budget_metadata?.scope, 'TOTAL_STAY');
  assert.equal(nightly?.value, 400);
  assert.equal(nightly?.budget_metadata?.scope, 'PER_NIGHT');
  assert.equal(result.readiness.status, 'READY');
});

test('a contradictory answer does not falsely resolve a pending clarification', () => {
  const initial = stateWith(requirement('adults_count', 2), requirement('destination', 'Orlando, FL'));
  const now = new Date(0).toISOString();
  initial.clarifications.adults_count = {
    field: 'adults_count',
    reason: 'Resolve the party count',
    ask_count: 1,
    previous_question: 'How many adults?',
    previous_customer_response: null,
    status: 'PENDING',
    created_at: now,
    updated_at: now,
  };
  const result = processCanonicalConversationTurn(initial, {
    userMessage: '3 adults',
    targetOperation: 'HOTEL_DISCOVERY',
  });
  assert.equal(result.updatedState.clarifications.adults_count.status, 'PENDING');
});


test('explicit but low-confidence new requirements remain unconfirmed', () => {
  const initial = createEmptyCanonicalState('wp2-explicit-low-confidence');
  const result = applyRequirementTransition(initial, {
    field: 'kitchen',
    value: true,
    provenance: 'EXPLICIT',
    confidence: 0.6,
    reason: 'Low-confidence explicit extraction fixture',
  });
  assert.equal(result.requirement.status, 'PENDING_CONFIRMATION');
  assert.equal(result.requirement.confirmed_at, null);
});

test('explicit but low-confidence corrections remain unconfirmed', () => {
  const initial = stateWith(requirement('adults_count', 2));
  const result = applyRequirementTransition(initial, {
    field: 'adults_count',
    value: 3,
    provenance: 'EXPLICIT',
    confidence: 0.6,
    isCorrection: true,
    reason: 'Low-confidence correction fixture',
  });
  assert.equal(result.requirement.status, 'PENDING_CONFIRMATION');
  assert.equal(result.requirement.value, 3);
  assert.equal(result.requirement.confirmed_at, null);
});

test('explicit but low-confidence re-additions remain unconfirmed', () => {
  const initial = createEmptyCanonicalState('wp2-low-confidence-readdition');
  const removed = requirement('kitchen', true);
  removed.status = 'REMOVED';
  removed.removed_at = new Date(0).toISOString();
  initial.removed_requirements[removed.requirement_id] = removed;
  const result = applyRequirementTransition(initial, {
    field: 'kitchen',
    value: true,
    provenance: 'EXPLICIT',
    confidence: 0.6,
    reason: 'Low-confidence re-addition fixture',
  });
  assert.equal(result.requirement.status, 'PENDING_CONFIRMATION');
  assert.equal(result.requirement.confirmed_at, null);
  assert.equal(Object.values(result.updatedState.active_requirements).find((r) => r.field === 'kitchen')?.status, 'PENDING_CONFIRMATION');
});
